// The dashboard in a real browser, run only when asked: PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<path>. Screenshots go to
// PI_ROAM_SHOTS (/tmp/pi-roam-shots).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	epochOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { BriefingStore } from "../briefing-store.ts";
import { dayAt } from "../days.ts";
import { MailStore } from "../mail-store.ts";
import { MailSync } from "../mail-sync.ts";
import { AgendaStore } from "../store.ts";
import { FakeGoogle } from "./google.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { eventually, signIn, vaultReady, withSync } from "./signing-in.ts";

const copy = pluginCopy();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("tells the day, and starts a chat about a line that can read the briefing", { skip: BROWSER_SKIP }, async () => {
	const google = new FakeGoogle();
	const realFetch = globalThis.fetch;
	globalThis.fetch = google.around(realFetch);
	const p = await openPage(
		{
			plugins: [copy.root, TEST_MODEL_PROVIDER],
			as: (server) => owner(server, context),
			viewport: DESKTOP,
			colorScheme: "dark",
			allowWarnings: "only the dashboard is looked at here",
		},
		context,
	);
	const { server, browser } = p;
	const shot = (name: string) => browser.screenshot(join(SHOTS, `agenda-${name}.png`));
	const now = Date.now();
	const from = (id: string, name: string, hours: number) => ({
		id,
		from: `${name} <${id}@example.org>`,
		to: "ann@example.com",
		subject: `About ${id}`,
		text: "Hello, here is what we talked about.",
		at: now - hours * 3_600_000,
	});
	const mails = [
		from("contract", "Anna Lee", 3),
		from("friday", "Marek", 70),
		...["News", "Shop", "Jobs"].map((name, at) => from(name.toLowerCase(), name, 5 + at)),
	];
	const code = "return await tools.archie__agenda__mail_tools__briefing({})";
	try {
		await mkdir(SHOTS, { recursive: true });
		await vaultReady(server);
		google.mail.set("ann", mails);
		google.events.set("ann ann@example.com", [
			{
				id: "call",
				summary: "Call with Anna",
				start: { dateTime: new Date(now + 5_400_000).toISOString() },
				end: { dateTime: new Date(now + 9_000_000).toISOString() },
			},
		]);
		await signIn(server, "ann", realFetch);
		await withSync(server, (sync) => sync.sync(context));
		await withSync(server, (sync) => sync.setAgents({ account: "ann", on: true }, context));
		const things = await thingsStore(server.host, context);
		const script = [callAnswer("codemode", { code }), "She changed two clauses."];
		await testModelProvider(server, { workspace: things.pi, by: p.as, script }, context);
		let personal: WorkspaceId | null = null;
		await server.host.root(async (ctx) => {
			await (await ctx.get(MailStore, {})).setAgents({ account: "ann", on: true }, ctx);
			const sync = await ctx.get(MailSync, {});
			await eventually("the mail", async () => sync.boxes.value[0]?.syncedAt != null);
			const store = await ctx.get(AgendaStore, {});
			await eventually("the project", async () => {
				personal = await store.made({ name: "personal" }, ctx);
				return personal !== null;
			});
		}, context);
		const place = personal as WorkspaceId | null;
		assert.ok(place !== null);
		await p.open(`/w/${things.pi}/${place}`);
		await browser.wait("document.querySelector('[data-agenda-cards], [data-agenda-today]') !== null");
		await pause(700);
		await shot("before");
		const day = (days: number) => epochOf(dayAt(now, days));
		type Section = "new" | "missed" | "soon";
		const line = (section: Section, title: string, text: string, thread: string, when: EpochMs | null = null) => ({
			line: title,
			section,
			title,
			text,
			when,
			mail: thread === "" ? null : { account: "ann", thread, at: epochNow() },
			event: null,
			until: null,
		});
		await server.host.root(async (ctx) => {
			await (await ctx.get(BriefingStore, {})).setBriefing(
				{
					at: epochNow(),
					since: epochOf(0),
					upTo: epochNow(),
					headline: "A quiet day with one call. Anna sent the contract back just in time for it.",
					lines: [
						line(
							"new",
							"Anna sent the contract back",
							"She changed the notice period in two places.",
							"contract",
						),
						line("new", "ChatGPT Plus ends tomorrow", "The bank reported insufficient funds.", "", day(1)),
						line("missed", "Marek asks whether Friday works", "He wrote three days ago.", "friday"),
						line("soon", "Expenses sheet is due", "", "", day(6)),
						line("soon", "Register the business", "The contract moves to it after.", "", day(9)),
					],
					others: ["news", "shop", "jobs"].map((thread) => ({ account: "ann", thread, at: epochNow() })),
				},
				ctx,
			);
			await (await ctx.get(MailSync, {})).changed(ctx);
		}, context);
		await browser.wait("document.querySelectorAll('[data-agenda-card]').length === 3");
		assert.equal(await browser.evaluate("document.querySelectorAll('[data-agenda-soon] li').length"), 2);
		await pause(700);
		await shot("dashboard");
		await browser.colorScheme("light");
		await pause(500);
		await shot("dashboard-light");
		await browser.colorScheme("dark");
		await browser.size(PHONE);
		await pause(700);
		await shot("phone");
		await browser.size(DESKTOP);
		await browser.click("[data-agenda-card=new] button");
		await browser.wait("document.querySelector('[data-agenda-thread=contract]') !== null");
		await pause(1000);
		await shot("opened");
		const ask = "[...document.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Ask about this')";
		await browser.evaluate(`${ask}.click()`);
		await browser.wait("document.querySelector('[data-agenda-chat] [contenteditable]') !== null");
		await pause(700);
		const words = "document.querySelector('[data-agenda-chat] [data-composer]').textContent";
		assert.match(String(await browser.evaluate(words)), /About "Anna sent the contract back"/);
		await shot("ask");
		await browser.evaluate("document.querySelector('[data-agenda-chat] [contenteditable]').focus()");
		await browser.call("Input.insertText", { text: "what did she change?" });
		await browser.enter();
		await browser.wait("document.body.textContent.includes('She changed two clauses.')");
		await p.open(`/w/${things.pi}/${place}`);
		const chat =
			"[...document.querySelectorAll('[data-agenda-dashboard] nav a')].find((one) => one.textContent === 'Chat')";
		const both = async (name: string) => {
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await pause(500);
				await shot(`${name}-${scheme}`);
			}
			await browser.size(PHONE);
			await pause(500);
			await shot(`${name}-phone`);
			await browser.size(DESKTOP);
		};
		for (const [name, ready] of [
			["Mail", "[data-agenda-inbox] button"],
			["Calendar", "[data-agenda-event]"],
		] as const) {
			const link = chat.replace("'Chat'", `'${name}'`);
			await browser.wait(`${link} !== undefined`);
			await browser.evaluate(`${link}.click()`);
			await browser.wait(`document.querySelector('${ready}') !== null`);
			await both(name.toLowerCase());
			if (name === "Calendar") {
				await browser.click("[data-agenda-accounts]");
				await browser.wait("document.querySelector('[data-agenda-account]') !== null");
				await pause(500);
				await both("accounts");
			}
			await p.open(`/w/${things.pi}/${place}`);
		}
		await browser.wait(`${chat} !== undefined`);
		await browser.evaluate(`${chat}.click()`);
		await browser.wait("document.querySelector('[data-agenda-chat] li') !== null");
		await pause(700);
		assert.doesNotMatch(String(await browser.evaluate(words)), /About/, "asked once only");
		await shot("chat");
	} finally {
		await p.close(context);
		globalThis.fetch = realFetch;
	}
});
