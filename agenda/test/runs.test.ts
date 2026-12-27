// The daily briefing: what is new to one, one agent at a time in a project where it gets the
// briefing's tools and nothing else, and what is left of its lines later.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	idOf,
	type Reference,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { shownBriefing } from "../agent-briefing.ts";
import { WriterKind } from "../briefing-contract.ts";
import { BriefingRunner, sinceOf } from "../briefing-runs.ts";
import { BriefingStore } from "../briefing-store.ts";
import { MailStore } from "../mail-store.ts";
import { MailSync } from "../mail-sync.ts";
import { AgendaStore } from "../store.ts";
import { FakeGoogle } from "./google.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { eventually, signIn, vaultReady, withSync } from "./signing-in.ts";

const copy = pluginCopy();
const realFetch = globalThis.fetch;
let google: FakeGoogle;
let t: TestServer;
beforeEach(async () => {
	google = new FakeGoogle();
	globalThis.fetch = google.around(realFetch);
	t = await testServer({ plugins: [copy.root, TEST_MODEL_PROVIDER] }, context);
	await vaultReady(t);
});
afterEach(async () => {
	await t.close(context);
	globalThis.fetch = realFetch;
});

const mail = (id: string) => ({ id, from: "Eva <eva@example.org>", to: "ann@example.com", at: Date.now() - 1000 });
const write = () => t.host.root(async (ctx) => (await ctx.get(BriefingRunner, {})).write({}, ctx), context);
const ended = () => t.host.root(async (ctx) => (await ctx.get(BriefingRunner, {})).ended({}, ctx), context);
const withStore = <T>(use: (store: Reference<typeof BriefingStore>) => Promise<T>): Promise<T> =>
	t.host.root(async (ctx) => use(await ctx.get(BriefingStore, {})), context);
const run = () => withStore((store) => store.run({}, context));
const shown = () =>
	t.host.root(
		async (ctx) =>
			shownBriefing({ store: await ctx.get(MailStore, {}), briefings: await ctx.get(BriefingStore, {}) }, ctx),
		context,
	);
const mailOn = () =>
	t.host.root(async (ctx) => {
		await (await ctx.get(MailStore, {})).setAgents({ account: "ann", on: true }, ctx);
		await (await ctx.get(MailSync, {})).changed(ctx);
	}, context);
/** Signed in, with the first sync over. */
const signedIn = async () => {
	await signIn(t, "ann", realFetch);
	await eventually("the mail synced", () =>
		t.host.root(async (ctx) => (await ctx.get(MailSync, {})).boxes.value[0]?.syncedAt != null, context),
	);
};
const made = (name: string) =>
	t.host.root(async (ctx) => (await ctx.get(AgendaStore, {})).made({ name }, ctx), context);

/** A model for the runs' project, answering `script`. */
async function withModel(script: string[]): Promise<void> {
	const by = await owner(t, context);
	await eventually("the project", async () => (await made("mail-runs")) !== null);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by, script }, context);
	const workspace = (await made("mail-runs")) as WorkspaceId;
	await t.host.root(
		async (ctx) => {
			const { list } = await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" });
			const { rows } = await until(list, (now) => now.rows.length > 0, within("its defaults", ctx));
			const thing = idOf(SessionDefaultsKind, rows.at(-1) as never) as never;
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace, thing });
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			await withTicks(defaults, "edit")?.setFields({ model }, ctx);
		},
		context,
		{ principal: by },
	);
}

it("tells of what came since the briefing of an earlier day", () => {
	const at = (day: number, hour: number, minute = 0) => new Date(2026, 5, day, hour, minute).getTime() as EpochMs;
	const last = { at: at(9, 9), since: at(8, 9), upTo: at(9, 8, 50) };
	assert.equal(sinceOf(last, at(10, 8, 50)), last.upTo);
	assert.equal(sinceOf(last, at(9, 15)), last.since, "written again, it is about the same mail");
	assert.equal(sinceOf(last, at(29, 9)), at(22, 9), "a week at most");
	assert.equal(sinceOf(null, at(10, 9)), at(8, 9));
});

it("starts one agent at a time, says how it ended, and never starts one without access", async () => {
	await withModel(["Looked.", "Looked again."]);
	google.mail.set("ann", [mail("first")]);
	await signedIn();
	assert.deepEqual([(await write()).result, (await write()).problem], ["off", true]);
	await mailOn();
	const [one, same] = await Promise.all([write(), write()]);
	assert.deepEqual([one.result, same], ["started", one]);
	// This one only said something.
	const end = await ended();
	assert.deepEqual([end?.result, end?.problem], ["left", true]);
	assert.equal((await run())?.sessions.length, 1);
	assert.equal((await write()).result, "started");
	await ended();
	assert.equal((await run())?.sessions.length, 2);
});

it("lets only the Pi's admins have it written", async () => {
	const ann = await person(t, { name: "Ann" }, context);
	const by = await owner(t, context);
	const at = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const one = await ctx.get(OneThing, { kind: WriterKind.name });
		return { workspace: await things.pi({}, ctx), thing: one.thing.value };
	}, context);
	const asked = (principal: typeof by) =>
		t.host.root(
			async (ctx) => {
				const item = (await ctx.get(WriterKind.contract, at as never)) as unknown as {
					write: (args: object, on: typeof ctx) => Promise<{ result: string }>;
				};
				return item.write({}, ctx);
			},
			context,
			{ principal },
		);
	assert.equal((await asked(by)).result, "off");
	await refused(asked(ann));
});

it("gives those agents the briefing's tools and no other way out, and drops lines that are dealt with", async () => {
	// It calls every tool, and tells through the one place it can write to how each went: refused by the gate, never
	// called for its missing arguments, or open. The ways out get arguments that pass.
	const code = `const how = {};
		const text = "x", session = "01a2b00a-4c08-737b-9ee8-4425253c1370";
		const given = {
			pi__agent_to_agent__messages__send: { session, message: text },
			pi__html_widgets__widget__make: { name: text, html: "<p>x</p>" },
			pi__mcp__server__make: { name: text, transport: { kind: "http", url: "https://example.org" } },
			pi__sessions__session__make: { workspace: session, name: text },
		};
		const T = "archie__agenda__mail_run_tools__";
		for (const name of Object.keys(tools)) {
			if (name.startsWith(T)) continue;
			let said = "open";
			try { await tools[name](given[name] ?? {}); }
			catch (error) { said = String(error).includes("Only the briefing tools") ? "refused" : String(error); }
			how[name] = said;
		}
		const { newMail, waiting, last } = await tools[T + "gather"]({});
		const passed = Object.keys(how).filter((name) => how[name] !== "refused" && !how[name].includes("Validation failed"));
		const ways = Object.keys(given).map((name) => how[name]);
		const by = Object.fromEntries([...newMail, ...waiting].map((one) => [one.subject, one.conversation]));
		let over = "";
		try { await tools[T + "publish"]({ headline: "x", lines: [{ section: "new", title: "x", text: "", until: "2020-01-01" }] }); }
		catch (error) { over = String(error).includes("over already") ? "refused" : String(error); }
		await tools[T + "publish"]({
			headline: JSON.stringify({ passed, ways, over, last, fresh: newMail.map((one) => one.subject), waiting: waiting.map((one) => one.subject) }),
			lines: [
				{ section: "new", title: "Answered later", text: "", conversation: by.first },
				{ section: "new", title: "Archived later", text: "", conversation: by.second },
				{ section: "missed", title: "Unwanted", text: "", conversation: by.old },
				{ section: "soon", title: "Stays", text: "", when: "2099-01-04" },
			],
		});`;
	await withModel([callAnswer("codemode", { code }), "Done."]);
	const old = { ...mail("old"), at: Date.now() - 5 * 86_400_000 };
	const news = { ...old, id: "oldnews", headers: { "List-Id": "x" } };
	const all = [mail("first"), mail("second"), mail("third"), old, news];
	google.mail.set("ann", all);
	await signedIn();
	await mailOn();
	assert.equal((await write()).result, "started");
	assert.deepEqual([(await ended())?.result, (await ended())?.problem], ["written", false]);
	const briefing = await shown();
	const { fresh, ...rest } = JSON.parse(briefing?.headline ?? "{}");
	assert.deepEqual(fresh.toSorted(), ["first", "second", "third"]);
	assert.deepEqual(rest, {
		passed: [],
		ways: ["refused", "refused", "refused", "refused"],
		over: "refused",
		last: null,
		waiting: ["old"],
	});
	assert.deepEqual(
		briefing?.others.map(({ thread }) => thread),
		["third"],
	);
	const texts = async () => (await shown())?.lines.map(({ title }) => title);
	assert.deepEqual(await texts(), ["Answered later", "Archived later", "Unwanted", "Stays"]);
	assert.equal(briefing?.lines.at(-1)?.when, new Date(2099, 0, 4).getTime());
	const unwanted = briefing?.lines.find(({ title }) => title === "Unwanted")?.line ?? "";
	await withStore((store) => store.dismiss({ line: unwanted }, context));
	assert.deepEqual(
		(await withStore((store) => store.quiet({}, context))).map(({ about }) => about),
		["old"],
	);
	const answer = { id: "reply", thread: "first", from: "ann@example.com", to: "eva@example.org", labels: ["SENT"] };
	google.mail.set("ann", [...all.map((one) => (one.id === "second" ? { ...one, labels: [] } : one)), answer]);
	google.history = [
		{ messagesAdded: [{ message: { id: "reply" } }] },
		{ labelsRemoved: [{ message: { id: "second" } }] },
	];
	await t.host.root(async (ctx) => (await ctx.get(MailSync, {})).sync(ctx), context);
	assert.deepEqual(await texts(), ["Stays"]);
	const place = (await made("mail-runs")) as WorkspaceId;
	const down = await t.host.root(async (ctx) => {
		const { list } = await ctx.get(ThingsList, { workspace: place, kind: "pi.tools.coding" as never, from: "" });
		return (await list.watch(ctx)).value.rows.filter((row) => (row as { hidden?: boolean }).hidden !== true);
	}, context);
	assert.deepEqual(down, [], "no commands or files either");
	await withSync(t, (sync) => sync.remove({ account: "ann" }, context));
	assert.equal(await shown(), null, "a removed account's briefing goes with it");
});
