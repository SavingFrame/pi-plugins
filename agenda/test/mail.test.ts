// The mail on a test server with a stand-in Gmail: what is listed and why, syncing by changes, conversations in full,
// the frame and download routes, and that nothing but reading is asked of Google.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochOf, type Reference } from "@earendil-works/pi-roam/v1";
import { owner, person, refused, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Mail } from "../mail-contract.ts";
import { framePage } from "../mail-frame.ts";
import { headOf, peopleOf } from "../mail-parse.ts";
import { MailStore } from "../mail-store.ts";
import { MailSync } from "../mail-sync.ts";
import { FakeGoogle, type FakeMail } from "./google.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { eventually, signIn, vaultReady, withSync } from "./signing-in.ts";

const copy = pluginCopy();
const realFetch = globalThis.fetch;
let google: FakeGoogle;
let t: TestServer;
beforeEach(async () => {
	google = new FakeGoogle();
	globalThis.fetch = google.around(realFetch);
	t = await testServer({ plugins: [copy.root] }, context);
	await vaultReady(t);
});
afterEach(async () => {
	await t.close(context);
	globalThis.fetch = realFetch;
});

const withMail = <T>(use: (mail: Reference<typeof MailSync>) => Promise<T>): Promise<T> =>
	t.host.root(async (ctx) => use(await ctx.get(MailSync, {})), context);
const threadsOf = (account = "") =>
	withMail(async (mail) => (await mail.threads({ account, limit: 50 }, context)).threads);
const listed = async (account = "") => (await threadsOf(account)).map(({ thread }) => thread);
const withStore = <T>(use: (store: Reference<typeof MailStore>) => Promise<T>): Promise<T> =>
	t.host.root(async (ctx) => use(await ctx.get(MailStore, {})), context);
const syncNow = () => withMail((mail) => mail.sync(context));
const synced = (count: number) =>
	eventually("the mail synced", () =>
		withMail(async ({ boxes }) => boxes.value.filter(({ syncedAt }) => syncedAt !== null).length === count),
	);

const EVA = '"Eva, from work" <eva@example.org>';
const ANN = "ann@example.com";
const now = Date.now();
const MAIL: FakeMail[] = [
	{ id: "question", from: EVA, to: ANN, text: "Can't you come?", labels: ["INBOX", "UNREAD"], at: now - 1000 },
	{ id: "asked", thread: "answered", from: EVA, to: ANN, at: now - 5000 },
	{ id: "answer", thread: "answered", from: ANN, to: EVA, labels: ["SENT"], at: now - 4000 },
	{ id: "copied", from: EVA, to: "team@example.org", at: now - 6000 },
	{ id: "news", from: "News <news@example.org>", to: ANN, headers: { "List-Unsubscribe": "<x>" }, at: now - 7000 },
	{ id: "robot", from: "no-reply@example.org", to: ANN, at: now - 8000 },
	{ id: "archived", from: EVA, to: ANN, labels: [], at: now - 9000 },
	{ id: "junk", from: EVA, to: ANN, labels: ["SPAM"], at: now - 9000 },
];

it("lists the inboxes together, the newest first", async () => {
	google.mail.set("ann", MAIL);
	google.mail.set("bob", [{ id: "hello", from: EVA, to: "bob@example.com", at: now }]);
	google.busy = 1;
	await signIn(t, "ann", realFetch);
	await signIn(t, "bob", realFetch);
	await synced(2);
	assert.deepEqual(await listed(), ["hello", "question", "answered", "copied", "news", "robot"]);
	assert.deepEqual(await listed("bob"), ["hello"]);
	const one = { account: "ann", limit: 1 };
	const { threads, more } = await withMail((mail) => mail.threads(one, context));
	assert.equal(more, true);
	assert.deepEqual([threads[0]?.people, threads[0]?.snippet], [["Eva, from work"], "Can't you come?"]);
	assert.deepEqual(await withMail(async ({ boxes }) => boxes.value.map(({ unread }) => unread)), [1, 0]);
});

it("syncs only what changed, and all again once Google forgot the position", async () => {
	google.mail.set("ann", MAIL);
	await signIn(t, "ann", realFetch);
	await synced(1);
	google.asked.length = 0;
	// Read and answered elsewhere, another deleted, and a new one.
	google.mail.set("ann", [
		{ id: "question", from: EVA, to: ANN, labels: ["INBOX"], at: now - 1000 },
		{ id: "new", from: EVA, to: ANN, labels: ["INBOX", "UNREAD"], at: now },
	]);
	google.history = [
		{ labelsRemoved: [{ message: { id: "question" } }] },
		{ messagesAdded: [{ message: { id: "new" } }] },
		{ messagesDeleted: [{ message: { id: "robot" } }] },
	];
	await syncNow();
	assert.ok(!google.asked.includes("ann mail full"));
	assert.deepEqual(await listed(), ["new", "question", "answered", "copied", "news"]);
	assert.deepEqual(
		(await threadsOf()).map(({ unread }) => unread),
		[true, false, false, false, false],
	);
	google.history = null;
	await syncNow();
	assert.ok(google.asked.includes("ann mail full"));
	assert.deepEqual(await listed(), ["new", "question"]);
});

it("says of a conversation whether the owner answered since, and what came in a stretch of time", async () => {
	google.mail.set("ann", MAIL);
	await signIn(t, "ann", realFetch);
	await synced(1);
	const recent = await withStore((store) =>
		store.recent({ accounts: ["ann"], after: epochOf(now - 6000), upTo: epochOf(now - 1000) }, context),
	);
	assert.deepEqual(
		recent.map(({ thread, last }) => [thread.thread, last.mine]),
		[
			["question", false],
			["answered", true],
		],
	);
	const ask = (thread: string, at: number) => ({ account: "ann", thread, at: epochOf(at) });
	const threads = [ask("answered", now - 5000), ask("answered", now - 4000), ask("archived", now), ask("no", now)];
	const states = await withStore((store) => store.states({ threads }, context));
	assert.deepEqual(
		states.map((state) => state && [state.answered, state.thread.inbox]),
		[[true, true], [false, true], [false, false], null],
	);
});

it("shows the owner's Gmail labels by name, a renamed one too", async () => {
	google.labels = { Label_1: "Bills" };
	const bill = { id: "bill", from: EVA, to: ANN, labels: ["INBOX", "YELLOW_STAR", "Label_1", "Label_9"], at: now };
	google.mail.set("ann", [bill]);
	await signIn(t, "ann", realFetch);
	await synced(1);
	const tags = async () => (await threadsOf())[0]?.tags;
	assert.deepEqual(await tags(), ["Bills"]);
	google.labels = { Label_1: "Invoices" };
	await syncNow();
	assert.deepEqual(await tags(), ["Invoices"]);
});

it("keeps the calendar of an account whose mail permission was not given, and forgets a removed one's mail", async () => {
	google.mail.set("ann", MAIL);
	google.scope = "openid email https://www.googleapis.com/auth/calendar.readonly";
	await signIn(t, "ann", realFetch);
	assert.equal(await withSync(t, async (sync) => sync.connecting.value?.state), "no-mail");
	assert.deepEqual(await withMail(async ({ boxes }) => boxes.value), []);
	google.scope += " https://www.googleapis.com/auth/gmail.readonly";
	await signIn(t, "ann", realFetch);
	await synced(1);
	await withSync(t, (sync) => sync.remove({ account: "ann" }, context));
	await eventually("no mailbox", () => withMail(async ({ boxes }) => boxes.value.length === 0));
	assert.deepEqual(await listed(), []);
});

it("marks as read and unread in Gmail, only for an account that lets it, and changes nothing else", async () => {
	google.mail.set("ann", MAIL);
	await signIn(t, "ann", realFetch);
	await synced(1);
	const set = (unread: boolean) =>
		withMail((mail) => mail.setUnread({ account: "ann", messages: ["question"], unread }, context));
	await assert.rejects(set(false));
	assert.deepEqual(google.changed, []);
	google.scope += " https://www.googleapis.com/auth/gmail.modify";
	await signIn(t, "ann", realFetch);
	await eventually("it may", () => withMail(async ({ boxes }) => boxes.value[0]?.write === true));
	const { unread } = await withMail((mail) => mail.thread({ account: "ann", thread: "question" }, context));
	assert.deepEqual(unread, ["question"]);
	const first = async () => (await threadsOf())[0];
	await set(false);
	assert.equal((await first())?.unread, false);
	await set(true);
	assert.equal((await first())?.unread, true);
	assert.deepEqual(google.changed, [
		{ ids: ["question"], addLabelIds: [], removeLabelIds: ["UNREAD"] },
		{ ids: ["question"], addLabelIds: ["UNREAD"], removeLabelIds: [] },
	]);
	// Signing in again without the mail permission keeps the mail for the next time.
	google.scope = "openid email https://www.googleapis.com/auth/calendar.readonly";
	await signIn(t, "ann", realFetch);
	assert.equal((await first())?.thread, "question");
});

it("asks Google for more than reading only when told to, and again for an account that had it", async () => {
	const asks = (write?: boolean) =>
		withSync(t, async (sync) => {
			const origin = `http://127.0.0.1:${t.port}`;
			const more = write === undefined ? {} : { write };
			const page = await sync.connect({ email: "ann@example.com", origin, ...more }, context);
			await sync.cancelConnect(context);
			return new URL(page).searchParams.get("scope")?.includes("gmail.modify");
		});
	google.scope += " https://www.googleapis.com/auth/gmail.modify";
	await withSync(t, (sync) => sync.setClient({ id: "client", secret: "secret" }, context));
	assert.equal(await asks(), false);
	assert.equal(await asks(true), true);
	await signIn(t, "ann", realFetch);
	assert.equal(await asks(), true);
	assert.equal(await asks(false), false);
});

it("opens a conversation, its frame and its attachment for an owner only, and only ever reads", async () => {
	const html = '<meta http-equiv="refresh" content="0;url=https://evil.example"><img src="https://x.example/p.png">Hi';
	google.mail.set("ann", [
		{ id: "first", thread: "talk", from: EVA, to: ANN, text: "Plain words", at: now - 1000 },
		{
			id: "second",
			thread: "talk",
			from: EVA,
			to: ANN,
			html,
			file: { name: "plan.pdf", data: "the bytes" },
			at: now,
		},
	]);
	await signIn(t, "ann", realFetch);
	await synced(1);
	const talk = await withMail((mail) => mail.thread({ account: "ann", thread: "talk" }, context));
	const [first, second] = talk.messages;
	assert.deepEqual([first?.text, first?.html], ["Plain words", false]);
	assert.deepEqual([second?.html, second?.remote, second?.attachments[0]?.name], [true, true, "plan.pdf"]);
	const found = await withMail((mail) => mail.search({ text: "Plain", account: "" }, context));
	assert.deepEqual(
		found.threads.map(({ thread, count }) => [thread, count]),
		[["talk", 2]],
	);
	const file = await withMail((mail) => mail.attachment({ account: "ann", message: "second", part: "2" }, context));
	assert.equal(Buffer.from(file.data, "base64url").toString(), "the bytes");
	assert.deepEqual([...google.methods], ["GET"]);
	for (const path of ["mail/ann/second/plain", "attachment/ann/second/2"]) {
		const { status } = await realFetch(`http://127.0.0.1:${t.port}/x/archie.agenda/${path}`, { redirect: "manual" });
		assert.notEqual(status, 200, "nothing without a sign-in");
	}
	await t.host.root(async (ctx) => void (await ctx.get(Mail, {})), context, { principal: await owner(t, context) });
	const bob = await person(t, { name: "Bob" }, context);
	await refused(t.host.root((ctx) => ctx.get(Mail, {}), context, { principal: bob }));
});

it("frames HTML with no way out: no web pictures unless asked, and no tag that acts by itself", () => {
	const { body, headers } = framePage(
		'<MeTa http-equiv=refresh><me<meta>ta><link rel=x><base href="/">',
		false,
		undefined,
	);
	const mail = body.slice(body.indexOf("<body>"));
	assert.doesNotMatch(mail, /<(?:meta|link|base)\b/i);
	assert.match(headers["Content-Security-Policy"], /default-src 'none'.*img-src data:;.*sandbox allow-scripts/);
	assert.doesNotMatch(headers["Content-Security-Policy"], /https:|unsafe-inline'[^;]*script|allow-same-origin/);
	assert.match(framePage("", true, undefined).headers["Content-Security-Policy"], /img-src data: https:;/);
});

it("reads address lists with names in quotes", () => {
	assert.deepEqual(peopleOf(`${EVA}, ann@example.com, Bob <bob@example.com>`), [
		{ name: "Eva, from work", email: "eva@example.org" },
		{ name: "", email: "ann@example.com" },
		{ name: "Bob", email: "bob@example.com" },
	]);
	assert.equal(headOf({ id: "x", labelIds: ["DRAFT"] }, { account: "ann", email: ANN }), null);
});
