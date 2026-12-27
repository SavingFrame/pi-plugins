// The Personal project and the agents' tools: made once for the owner, given only where the tools item is, and reading
// only the accounts turned on for agents.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	type Reference,
	type SessionId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { BriefingStore } from "../briefing-store.ts";
import { Agenda, CalendarToolsKind, Personal } from "../contract.ts";
import { MailPageKind, MailToolsKind } from "../mail-contract.ts";
import { MailStore } from "../mail-store.ts";
import { MailSync } from "../mail-sync.ts";
import { addPages } from "../personal.ts";
import type { AgendaStore } from "../store.ts";
import { FakeGoogle } from "./google.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { eventually, signIn, vaultReady, withSync } from "./signing-in.ts";

const copy = pluginCopy();
const realFetch = globalThis.fetch;
let google: FakeGoogle;
let t: TestServer;
let h: TestHarness | undefined;
beforeEach(async () => {
	google = new FakeGoogle();
	globalThis.fetch = google.around(realFetch);
	t = await testServer({ plugins: [copy.root, TEST_MODEL_PROVIDER] }, context);
	await vaultReady(t);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		h = undefined;
		await t.close(context);
		globalThis.fetch = realFetch;
	}
});

const HOUR = 3_600_000;
const tomorrow = new Date();
tomorrow.setDate(tomorrow.getDate() + 1);
const at = (hour: number) => new Date(new Date(tomorrow).setHours(hour, 0, 0, 0));
const day = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
const raw = (id: string, hour: number, more = {}) => ({
	id,
	summary: id,
	start: { dateTime: at(hour).toISOString() },
	end: { dateTime: new Date(at(hour).getTime() + HOUR).toISOString() },
	...more,
});

/** Runs `code` as the session's agent; the last tool result's text. */
async function script(code: string): Promise<string> {
	assert.ok(h !== undefined);
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Look.", context)).status, "done");
	return h.results().at(-1)?.text ?? "";
}
const answerOf = (text: string) => JSON.parse(text.slice(text.indexOf("{")));
const T = "tools.archie__agenda__tools__";

it("gives agents the calendar only beside the tools item, and only the accounts turned on", async () => {
	google.events.set("ann ann@example.com", [
		raw("standup", 10, { description: "Bring notes", location: "Room 4" }),
		raw("focus", 13, { transparency: "transparent" }),
	]);
	google.events.set("bob bob@example.com", [raw("secret", 15)]);
	await signIn(t, "ann", realFetch);
	await signIn(t, "bob", realFetch);
	await withSync(t, (sync) => sync.sync(context));
	h = await testHarness(t, { plugins: [copy.root] }, context);
	const { workspace } = h;
	assert.match(await script(`return typeof ${T}list`), /does not exist/, "no tools without the item");

	const thing = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "plugin", plugin: CalendarToolsKind.name.split(".").slice(0, 2).join(".") } as never;
		return (await makeThing(things, CalendarToolsKind, { workspace, name: "Tools", input: {}, by }, ctx)).thing;
	}, context);
	await h.held(thing, ({ ref }) => ref.granted.has("use"), context);
	const list = `return await ${T}list({ from: "${day}", to: "${day}" })`;
	const none = answerOf(await script(list));
	assert.deepEqual([none.events, none.accounts, none.accountsOff], [[], [], 2]);

	await withSync(t, (sync) => sync.setAgents({ account: "ann", on: true }, context));
	const some = answerOf(await script(list));
	assert.deepEqual(
		some.events.map(({ title }: { title: string }) => title),
		["standup", "focus"],
	);
	assert.deepEqual([some.accounts, some.accountsOff], [["ann@example.com"], 1]);
	assert.equal(some.events[0].start.slice(0, 16), `${day}T10:00`);
	assert.equal(some.events[0].description, undefined, "a list is short");

	const found = answerOf(
		await script(
			`const { events } = await ${T}search({ text: "notes room" }); return await ${T}event({ event: events[0].event })`,
		),
	);
	assert.deepEqual([found.title, found.description], ["standup", "Bring notes"]);
	const free = answerOf(await script(`return await ${T}free({ from: "${day}", to: "${day}" })`));
	assert.deepEqual(
		free.free.map(({ start, end }: { start: string; end: string }) => [start.slice(11, 16), end.slice(11, 16)]),
		[
			["09:00", "10:00"],
			["11:00", "18:00"],
		],
	);
});

it("lets agents read only the mail turned on for them, and the briefing without the rest", async () => {
	const eva = "Eva <eva@example.org>";
	const html = "<style>p{}</style><p>Can you <b>come</b>?</p>";
	google.mail.set("ann", [
		{ id: "question", from: eva, to: "ann@example.com", html, at: Date.now() - 2000 },
		{
			id: "news",
			from: "news@example.org",
			to: "ann@example.com",
			headers: { "List-Id": "x" },
			at: Date.now() - 3000,
		},
	]);
	google.mail.set("bob", [{ id: "secret", from: eva, to: "bob@example.com" }]);
	await signIn(t, "ann", realFetch);
	await signIn(t, "bob", realFetch);
	const withMail = <R>(use: (mail: Reference<typeof MailSync>) => Promise<R>) =>
		t.host.root(async (ctx) => use(await ctx.get(MailSync, {})), context);
	await eventually("the mail synced", () =>
		withMail(async ({ boxes }) => boxes.value.filter(({ syncedAt }) => syncedAt !== null).length === 2),
	);
	h = await testHarness(t, { plugins: [copy.root] }, context);
	const { workspace } = h;
	const thing = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "plugin", plugin: "archie.agenda" } as never;
		return (await makeThing(things, MailToolsKind, { workspace, name: "Tools", input: {}, by }, ctx)).thing;
	}, context);
	await h.held(thing, ({ ref }) => ref.granted.has("use"), context);
	const M = "tools.archie__agenda__mail-tools__".replace("-", "_");
	const list = `return await ${M}list({})`;
	const none = answerOf(await script(list));
	assert.deepEqual([none.conversations, none.accountsOff], [[], 2]);
	await t.host.root(async (ctx) => {
		await (await ctx.get(MailStore, {})).setAgents({ account: "ann", on: true }, ctx);
		await (await ctx.get(MailSync, {})).changed(ctx);
	}, context);
	const some = answerOf(await script(list));
	assert.deepEqual(
		some.conversations.map((one: Record<string, unknown>) => [one.subject, one.direct, one.bulk]),
		[
			["question", true, false],
			["news", true, true],
		],
	);
	const [question, news] = some.conversations.map((one: { conversation: string }) => one.conversation);
	const read = answerOf(await script(`return await ${M}open({ conversation: "${question}" })`));
	assert.equal(read.messages[0].text, "Can you come?");
	assert.match(await script(`return await ${M}open({ conversation: "bob.1.secret" })`), /off for agents/);
	assert.equal(answerOf(await script(`return await ${M}briefing({})`)).briefing, null);
	const line = (text: string, account: string, thread: string) => ({
		line: text,
		section: "new" as const,
		title: text,
		text: "",
		when: null,
		mail: { account, thread, at: epochOf(Date.now()) },
		event: null,
		until: null,
	});
	const times = { at: epochOf(Date.now()), since: epochOf(0), upTo: epochOf(Date.now()) };
	const lines = [line("Eva asks", "ann", "question"), line("A secret", "bob", "secret")];
	const others = [{ account: "ann", thread: "news", at: times.at }];
	await t.host.root(
		async (ctx) => (await ctx.get(BriefingStore, {})).setBriefing({ ...times, headline: "Both", lines, others }, ctx),
		context,
	);
	const { briefing } = answerOf(await script(`return await ${M}briefing({})`));
	// The headline tells of bob's mail too, which is off.
	assert.equal(briefing.headline, "");
	assert.deepEqual(
		briefing.lines.map((one: { title: string }) => one.title),
		["Eva asks"],
	);
	assert.equal(briefing.notMentioned[0].conversation, news);
	assert.match(briefing.lines[0].conversation, /^ann\.\d+\.question$/);
	assert.deepEqual([...google.methods], ["GET"], "nothing changed at Google");
});

it("makes one Personal project for the owner, with its things, and lets nobody else make one", async () => {
	const store = await thingsStore(t.host, context);
	const by = await owner(t, context);
	const personal = async () =>
		t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			return things.hasWorkspaceOfKind({ kind: Personal.name } as never, ctx);
		}, context);
	const end = Date.now() + 20_000;
	while (!(await personal())) {
		if (Date.now() > end) assert.fail("no Personal project in time");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	const make = (who: typeof by) =>
		t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const maker = { kind: "person", person: who.person } as const;
			return makeWorkspace(things, Personal, { workspace: store.pi, name: "Mine", input: {}, by: maker }, ctx);
		}, context);
	const { workspace } = await make(by);
	const kinds = await Promise.all(
		(await store.placesIn(workspace as WorkspaceId, context)).map(
			async ({ thing }: { thing: ThingId }) => (await store.thing(thing, context))?.kind,
		),
	);
	assert.deepEqual(kinds.sort(), [
		"archie.agenda.chat-page",
		"archie.agenda.mail-page",
		"archie.agenda.mail-tools",
		"archie.agenda.page",
		"archie.agenda.tools",
		"pi.sessions.defaults",
	]);
	await refused(make(await person(t, { name: "Ann" }, context)));
});

it("gives a project made before there was mail its Mail page", async () => {
	const store = await thingsStore(t.host, context);
	const by = await owner(t, context);
	const pages = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const maker = { kind: "person", person: by.person } as const;
		const args = { workspace: store.pi, name: "Old", input: {}, by: maker };
		const { workspace } = await makeWorkspace(things, Personal, args, ctx);
		const made = new Map<string, WorkspaceId>();
		// The store as version 0.2.0 left it: the project is noted, its Mail page is not.
		const old = {
			made: async ({ name }: { name: string }) => made.get(name) ?? null,
			setMade: async ({ name, workspace: at }: { name: string; workspace: WorkspaceId }) => {
				made.set(name, at);
				return null;
			},
		} as unknown as Reference<typeof AgendaStore>;
		await addPages(old, things, workspace, ctx);
		await addPages(old, things, workspace, ctx);
		return store.placesIn(workspace, context);
	}, context);
	const kinds = await Promise.all(pages.map(async ({ thing }) => (await store.thing(thing, context))?.kind));
	// Its own from the make, and the added one.
	assert.equal(kinds.filter((kind) => kind === MailPageKind.name).length, 2);
});

it("keeps the owners' object from a session's own worker", async () => {
	h = await testHarness(t, { plugins: [copy.root] }, context);
	const principal = { kind: "worker", session: h.session as SessionId } as const;
	await refused(t.host.root((ctx): Promise<Reference<typeof Agenda>> => ctx.get(Agenda, {}), context, { principal }));
});
