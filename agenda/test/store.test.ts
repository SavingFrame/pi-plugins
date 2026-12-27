// A store version 0.1.0 wrote, opened by the code now: the accounts stay, closed to agents, and are read in full again.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochOf,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { BriefingRowsV1, BriefingStore, RunRowsV1, SettingRowsV1, serveBriefingStore } from "../briefing-store.ts";
import { BoxesV1, MailStore, serveMailStore, ThreadsV1 } from "../mail-store.ts";
import { agendaPlugin } from "../plugin.ts";
import { AccountsV1, AgendaStore, CalendarsV1, EventsV1, serveStore } from "../store.ts";

const OldStore = agendaPlugin.local("store", { version: 1, params: {}, members: { fill: method(obj({})) } });
const old = defineFacet((host: Parameters<typeof serveStore>[0]) => {
	host.serve(OldStore, (_params, self) => {
		const accounts = self.table(AccountsV1);
		const calendars = self.table(CalendarsV1);
		const events = self.table(EventsV1);
		return {
			fill: (_args, ctx) =>
				self.tx(async (tx) => {
					const of = { account: "ann", calendar: "main" };
					const ann = { account: "ann", email: "ann@example.com", token: "t", color: 3, addedAt: epochOf(1) };
					tx.put(accounts, { ...ann, syncedAt: epochOf(5), problem: null });
					const range = { from: 0, to: 1000, fullAt: 5, syncToken: "s" };
					tx.put(calendars, { ...of, name: "Main", primary: true, shown: true, ...range });
					const texts = { title: "Lunch", location: "", description: "", link: "", call: "" };
					const flags = { allDay: false, tentative: false, repeats: false, answer: "none" as const };
					tx.put(events, {
						...of,
						event: "1",
						start: epochOf(10),
						end: epochOf(20),
						...texts,
						...flags,
						guests: [],
					});
					return null;
				}, ctx),
		};
	});
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: agendaPlugin.name, facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("reads what version 0.1.0 wrote", async () => {
	const folder = await mkdtemp(join(tmpdir(), "archie-agenda-store-"));
	const path = join(folder, "store.db");
	try {
		await on(path, old, async (host) => void (await (await host.get(OldStore, {}, context)).fill({}, context)));
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await host.get(AgendaStore, {}, context);
			const [account] = await store.accounts({}, context);
			assert.deepEqual([account?.email, account?.color, account?.agents], ["ann@example.com", 3, false]);
			assert.equal(await store.signIn({ account: "ann" }, context), "t");
			const [calendar] = await store.calendars({}, context);
			assert.deepEqual([calendar?.syncToken, calendar?.fullAt], ["s", 0]);
			const events = await store.events({ account: "ann", calendar: "main", from: 0, to: 100 }, context);
			assert.deepEqual(
				events.map(({ title, busy }) => [title, busy]),
				[["Lunch", true]],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

const OldMail = agendaPlugin.local("mail-store", { version: 1, params: {}, members: { fill: method(obj({})) } });
const oldMail = defineFacet((host: Parameters<typeof serveMailStore>[0]) => {
	host.serve(OldMail, (_params, self) => {
		const boxes = self.table(BoxesV1);
		const threads = self.table(ThreadsV1);
		return {
			fill: (_args, ctx) =>
				self.tx(async (tx) => {
					const times = { openedAt: epochOf(1), syncedAt: epochOf(5) };
					tx.put(boxes, { account: "ann", position: "10", problem: null, ...times });
					const texts = { subject: "Offer", snippet: "Here it is", people: ["Eva"] };
					const place = { account: "ann", thread: "offer", at: epochOf(9), count: 1 };
					tx.put(threads, { ...place, ...texts, box: "unread", reply: "reply" });
					return null;
				}, ctx),
		};
	});
});

it("reads the mail version 0.3.0 first wrote, closed to agents", async () => {
	const folder = await mkdtemp(join(tmpdir(), "archie-agenda-store-"));
	const path = join(folder, "store.db");
	try {
		await on(path, oldMail, async (host) => void (await (await host.get(OldMail, {}, context)).fill({}, context)));
		await on(path, defineFacet(serveMailStore), async (host) => {
			const store = await host.get(MailStore, {}, context);
			const [box] = await store.boxes({}, context);
			// `tagged`: its mail is read once more, for the Gmail labels.
			assert.deepEqual([box?.position, box?.agents, box?.unread, box?.tagged], ["10", false, 1, false]);
			const asked = { accounts: ["ann"], unread: false, since: epochOf(0), limit: 5 };
			const { threads } = await store.threads(asked, context);
			assert.deepEqual(
				threads.map(({ subject, unread, tags }) => [subject, unread, tags]),
				[["Offer", true, []]],
			);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

const OldBriefings = agendaPlugin.local("briefing-store", {
	version: 1,
	params: {},
	members: { fill: method(obj({})) },
});
const oldBriefings = defineFacet((host: Parameters<typeof serveBriefingStore>[0]) => {
	host.serve(OldBriefings, (_params, self) => {
		const runs = self.table(RunRowsV1);
		const briefings = self.table(BriefingRowsV1);
		const settings = self.table(SettingRowsV1);
		return {
			fill: (_args, ctx) =>
				self.tx(async (tx) => {
					const run = { at: epochOf(9), since: epochOf(5), tries: 2, sessions: ["one"] };
					tx.put(runs, { name: "daily", ...run });
					const line = {
						line: "a",
						section: "new" as const,
						text: "Old news.",
						mail: null,
						event: null,
						until: null,
					};
					const times = { at: epochOf(9), since: epochOf(5), upTo: epochOf(9) };
					tx.put(briefings, { name: "daily", ...times, headline: "Quiet.", lines: [line], others: [] });
					tx.put(settings, { name: "daily", ready: "09:00", rules: "Be kind." });
					return null;
				}, ctx),
		};
	});
});

it("reads the briefing's runs and rules from when the plugin had a time of its own", async () => {
	const folder = await mkdtemp(join(tmpdir(), "archie-agenda-store-"));
	const path = join(folder, "store.db");
	try {
		await on(
			path,
			oldBriefings,
			async (host) => void (await (await host.get(OldBriefings, {}, context)).fill({}, context)),
		);
		await on(path, defineFacet(serveBriefingStore), async (host) => {
			const store = await host.get(BriefingStore, {}, context);
			assert.deepEqual(await store.run({}, context), { at: 9, since: 5, sessions: ["one"] });
			const lines = (await store.briefing({}, context))?.lines.map(({ title, text, when }) => [title, text, when]);
			assert.deepEqual(lines, [["", "Old news.", null]]);
			assert.deepEqual(await store.settings({}, context), { rules: "Be kind." });
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
