// The plugin on a test server with a stand-in Google: signing in through Pi's own callback, syncing in full and by
// changes, hiding and removing, and who may hold the agenda.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochOf } from "@earendil-works/pi-roam/v1";
import { owner, person, refused, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Agenda } from "../contract.ts";
import { FakeGoogle } from "./google.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { eventually, signIn as signInAt, withSync as syncOf, vaultReady } from "./signing-in.ts";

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

const withSync = <T>(use: Parameters<typeof syncOf<T>>[1]) => syncOf(t, use);
const signIn = (who: string) => signInAt(t, who, realFetch);

const HOUR = 3_600_000;
const soon = Date.now() + HOUR;
const raw = (id: string, start = soon) => ({
	id,
	summary: id,
	start: { dateTime: new Date(start).toISOString() },
	end: { dateTime: new Date(start + HOUR).toISOString() },
});
const titles = (from = soon - HOUR, to = soon + 48 * HOUR) =>
	withSync(async (sync) => {
		const { events } = await sync.events({ from: epochOf(from), to: epochOf(to) }, context);
		return events.map(({ title }) => title).sort();
	});
const syncNow = () => withSync((sync) => sync.sync(context));

const setClient = (secret = "secret") => withSync((sync) => sync.setClient({ id: "client", secret }, context));

it("syncs several accounts, then only what changed, and all again once Google forgot the sync token", async () => {
	google.events.set("ann ann@example.com", [raw("standup"), raw("lunch")]);
	google.events.set("bob bob@example.com", [raw("review")]);
	await setClient();
	assert.equal(await signIn("ann"), 200);
	assert.equal(await signIn("bob"), 200);
	await eventually("both synced", async () => (await titles()).length === 3);
	assert.deepEqual(await titles(), ["lunch", "review", "standup"]);
	await syncNow();
	google.asked.length = 0;
	google.changes = [{ id: "lunch", status: "cancelled" }];
	await syncNow();
	assert.deepEqual(google.asked.sort(), ["ann ann@example.com changes", "bob bob@example.com changes"]);
	assert.deepEqual(await titles(), ["review", "standup"]);
	google.changes = [];
	google.expired = true;
	await syncNow();
	assert.deepEqual(await titles(), ["lunch", "review", "standup"]);
});

it("asks Google itself for months it doesn't keep, and syncs a calendar once it is shown", async () => {
	const far = Date.now() + 3 * 365 * 24 * HOUR;
	google.events.set("ann ann@example.com", [raw("far", far)]);
	google.events.set("ann holidays", [raw("new year")]);
	await setClient();
	await signIn("ann");
	await syncNow();
	assert.deepEqual(await titles(), []);
	assert.deepEqual(await titles(far - HOUR, far + HOUR), ["far"]);
	const holidays = { account: "ann", calendar: "holidays" };
	await withSync((sync) => sync.setShown({ ...holidays, shown: true }, context));
	await eventually("holidays synced", async () => (await titles()).includes("new year"));
	await withSync((sync) => sync.setShown({ ...holidays, shown: false }, context));
	assert.deepEqual(await titles(), []);
});

it("says why a sign-in or a sync failed, and keeps the events meanwhile", async () => {
	const connecting = () => withSync(async (sync) => sync.connecting.value?.state);
	await setClient("wrong");
	await signIn("ann");
	assert.equal(await connecting(), "client");
	await setClient();
	google.scope = "openid email";
	await signIn("ann");
	assert.equal(await connecting(), "no-calendar");
	google.scope += " https://www.googleapis.com/auth/calendar.readonly";
	google.events.set("ann ann@example.com", [raw("standup")]);
	await signIn("ann");
	await eventually("synced", async () => (await titles()).length === 1);
	google.signedOut = true;
	// A new client drops the access tokens held in memory, so the next sync has to ask for one.
	await setClient();
	const problem = () => withSync(async (sync) => sync.now.value.accounts[0]?.problem);
	await eventually("the problem shows", async () => (await problem()) === "sign-in");
	assert.deepEqual(await titles(), ["standup"]);
	google.signedOut = false;
	await signIn("ann");
	await eventually("it is well again", async () => (await problem()) === null);
	assert.equal(await withSync(async (sync) => sync.now.value.accounts.length), 1);
});

it("forgets a removed account and takes back Google's grant", async () => {
	google.events.set("ann ann@example.com", [raw("standup")]);
	await setClient();
	await signIn("ann");
	await syncNow();
	await withSync((sync) => sync.remove({ account: "ann" }, context));
	assert.deepEqual(google.revoked, ["refresh-ann"]);
	assert.deepEqual(await titles(), []);
	assert.deepEqual(await withSync(async (sync) => sync.now.value.accounts), []);
});

it("lets in owners only", async () => {
	await t.host.root(async (ctx) => void (await ctx.get(Agenda, {})), context, { principal: await owner(t, context) });
	const ann = await person(t, { name: "Ann" }, context);
	await refused(t.host.root((ctx) => ctx.get(Agenda, {}), context, { principal: ann }));
});
