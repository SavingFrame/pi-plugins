// The last briefing, the runs that write it, and what the owner said about it, as stored. It checks no caller: the
// owners' object does.
import {
	arr,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	lt,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Briefing, EventRef, Line, MailRef, Section, Settings } from "./briefing-contract.ts";
import { RULES } from "./briefing-rules.ts";
import { agendaPlugin } from "./plugin.ts";

const DAY_MS = 86_400_000;
/** A wish to hear no more of something is kept as long as the mail is. */
const QUIET_MS = 90 * DAY_MS;

/** The last run: when, about the mail since when, and the runs' open sessions, the newest first. */
const Run = obj({ at: EpochMs, since: EpochMs, sessions: arr(str()) });
export type Run = Static<typeof Run>;
/** What to tell no more of: a conversation up to its message at `upTo`, or an event (`account` `""`, its id). */
const Quiet = obj({ account: str(), about: str(), upTo: EpochMs });
export type Quiet = Static<typeof Quiet>;

export const BriefingStore = agendaPlugin.local("briefing-store", {
	version: 3,
	params: {},
	members: {
		briefing: method(obj({}), union([Briefing, nul()])),
		setBriefing: method(Briefing),
		/** Takes the line away and notes what it was about. */
		dismiss: method(obj({ line: str() })),
		quiet: method(obj({}), arr(Quiet)),
		run: method(obj({}), union([Run, nul()])),
		setRun: method(Run),
		settings: method(obj({}), Settings),
		setSettings: method(Settings),
		/** An account is removed: the briefing may tell of it, so it goes. */
		drop: method(obj({ account: str() })),
	},
});

const LineV1 = obj({
	line: str(),
	section: Section,
	text: str(),
	mail: union([MailRef, nul()]),
	event: union([EventRef, nul()]),
	until: union([EpochMs, nul()]),
});
export const BriefingRowsV1 = agendaPlugin.table("briefing", {
	version: 1,
	columns: {
		name: str(),
		at: EpochMs,
		since: EpochMs,
		upTo: EpochMs,
		headline: str(),
		lines: json(arr(LineV1), { version: 1 }),
		others: json(arr(MailRef), { version: 1 }),
	},
	key: ["name"],
});
export const RunRowsV1 = agendaPlugin.table("briefing-runs", {
	version: 1,
	columns: { name: str(), at: EpochMs, since: EpochMs, tries: int(), sessions: json(arr(str()), { version: 1 }) },
	key: ["name"],
});
const QuietRows = agendaPlugin.table("briefing-quiet", {
	version: 1,
	columns: { account: str(), about: str(), upTo: EpochMs, notedAt: EpochMs },
	key: ["account", "about"],
});
/** `rules` `""`: the first ones. */
export const SettingRowsV1 = agendaPlugin.table("briefing-settings", {
	version: 1,
	columns: { name: str(), ready: str(), rules: str() },
	key: ["name"],
});

// Version 2: the Scheduler says when to write and tries again.
const RunRows = evolveTable(RunRowsV1, (t) => t.drop("tries"));
const SettingRows = evolveTable(SettingRowsV1, (t) => t.drop("ready"));

// Version 2: a line has a title and the day it is about.
const BriefingRows = evolveTable(BriefingRowsV1, (t) =>
	t.json(
		"lines",
		json(arr(Line), {
			version: 2,
			migrate: (old) => (old as Static<typeof LineV1>[]).map((line) => ({ ...line, title: "", when: null })),
		}),
	),
);

const ONE = { name: "daily" };

export function serveBriefingStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BriefingStore, (_params, self) => {
		const briefings = self.table(BriefingRows);
		const runs = self.table(RunRows);
		const quiets = self.table(QuietRows);
		const settings = self.table(SettingRows);
		return {
			briefing: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(briefings, ONE);
					if (row === undefined) return null;
					const { name: _name, ...briefing } = row;
					return briefing;
				}, ctx),
			setBriefing: (briefing, ctx) =>
				self.tx(async (tx) => {
					tx.put(briefings, { ...ONE, ...briefing });
					return null;
				}, ctx),
			dismiss: ({ line }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(briefings, ONE);
					const gone = row?.lines.find((one) => one.line === line);
					if (row === undefined || gone === undefined) return null;
					tx.update(briefings, ONE, { lines: row.lines.filter((one) => one !== gone) });
					const { mail, event } = gone;
					const notedAt = epochNow();
					if (mail !== null) tx.put(quiets, { account: mail.account, about: mail.thread, upTo: mail.at, notedAt });
					if (event !== null) tx.put(quiets, { account: "", about: event.id, upTo: event.end, notedAt });
					return null;
				}, ctx),
			quiet: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: Quiet[] = [];
					for await (const { account, about, upTo } of tx.rows(quiets, query(QuietRows))) {
						found.push({ account, about, upTo });
					}
					return found;
				}, ctx),
			run: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(runs, ONE);
					if (row === undefined) return null;
					const { name: _name, ...run } = row;
					return run;
				}, ctx),
			setRun: (run, ctx) =>
				self.tx(async (tx) => {
					tx.put(runs, { ...ONE, ...run });
					const old = Date.now() - QUIET_MS;
					tx.deleteWhere(quiets, (t) => lt(t.notedAt, old as EpochMs));
					return null;
				}, ctx),
			settings: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(settings, ONE);
					return { rules: row?.rules || RULES };
				}, ctx),
			setSettings: ({ rules }, ctx) =>
				self.tx(async (tx) => {
					tx.put(settings, { ...ONE, rules: rules.trim() });
					return null;
				}, ctx),
			drop: ({ account }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(briefings, ONE);
					tx.deleteWhere(quiets, (t) => eq(t.account, account));
					return null;
				}, ctx),
		};
	});
}
