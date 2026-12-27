// The schedules and their runs as stored, and every step a run takes through them, each in one transaction. It checks
// no caller: the objects over it do.
import {
	and,
	arr,
	type EpochMs,
	EpochMs as EpochMsColumn,
	epochNow,
	epochOf,
	eq,
	evolveTable,
	type FacetHost,
	int,
	invalid,
	json,
	lte,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ScheduleId } from "./contract.ts";
import { Action, Last, Notify, Run, RunBy, RunStatus, Schedule, SessionState, type State, When } from "./own.ts";
import { schedulerPlugin } from "./plugin.ts";
import { nextRun } from "./when.ts";

/** Schedules kept in all, and waiting for approval from one session. */
const MAX_SCHEDULES = 200;
const MAX_PROPOSED = 20;
/** One-off messages an agent may send itself in a day without anyone's approval. */
const MAX_REMINDERS = 20;
/** Runs kept per schedule. */
export const RUNS_KEPT = 30;
/** A run this much after its time is a late one. */
const LATE_MS = 2 * 60_000;
const DAY_MS = 86_400_000;

const One = obj({ schedule: ScheduleId });
const OneRun = obj({ schedule: ScheduleId, run: int() });
const Started = obj({ schedule: Schedule, run: Run });

export const SchedulesStore = schedulerPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		schedules: queries(Schedule, { all: obj({}) }),
		get: method(One, union([Schedule, nul()])),
		runs: method(One, arr(Run)),
		getRun: method(OneRun, union([Run, nul()])),
		/** Runs that were under way: what a restart finds. */
		running: method(obj({}), arr(Run)),
		/** Adds a schedule, or answers the one there. */
		add: method(Schedule, Schedule),
		approve: method(obj({ schedule: ScheduleId, person: PersonId }), Schedule),
		pause: method(obj({ schedule: ScheduleId, reason: str() }), Schedule),
		resume: method(One, Schedule),
		seen: method(One),
		setNotify: method(obj({ schedule: ScheduleId, notify: Notify })),
		remove: method(One),
		/** Starts a run now and sets the next time; `null`: not due any more, or still running (counted as skipped). */
		begin: method(obj({ schedule: ScheduleId, by: RunBy }), union([Started, nul()])),
		note: method(obj({ schedule: ScheduleId, run: int(), session: opt(SessionId), kept: opt(str()) })),
		setSession: method(obj({ schedule: ScheduleId, run: int(), state: SessionState })),
		finish: method(
			obj({ schedule: ScheduleId, run: int(), status: RunStatus, summary: str(), output: str() }),
			union([Schedule, nul()]),
		),
		/** Forgets finished one-offs a week after their last run. */
		tidy: method(obj({})),
		/** The Scheduled project's id; `null`: none made yet. */
		project: method(obj({}), union([WorkspaceId, nul()])),
		setProject: method(obj({ workspace: WorkspaceId })),
	},
});

/** Before notifications: stores and backups may hold it, so it stays as it was. */
export const SchedulesV1 = schedulerPlugin.table("schedules", {
	version: 1,
	columns: {
		schedule: str<ScheduleId>(),
		title: str(),
		explanation: str(),
		when: json(When, { version: 1 }),
		action: json(Action, { version: 1 }),
		until: opt(EpochMsColumn),
		maxRuns: opt(int()),
		retryMinutes: opt(int()),
		replaces: opt(str<ScheduleId>()),
		state: str<State>(),
		reason: str(),
		from: SessionId,
		approvedBy: opt(PersonId),
		createdAt: EpochMsColumn,
		anchor: EpochMsColumn,
		nextAt: json(union([EpochMsColumn, nul()]), { version: 1 }),
		count: int(),
		last: json(Last, { version: 1 }),
		unseen: int(),
	},
	key: ["schedule"],
	indexes: { by_created: ["createdAt"] },
});

const Schedules = evolveTable(SchedulesV1, (t) => t.add("notify", opt(str<Notify>())));

const Runs = schedulerPlugin.table("runs", {
	version: 1,
	columns: {
		schedule: str<ScheduleId>(),
		run: int(),
		status: str<RunStatus>(),
		by: str<RunBy>(),
		late: int(),
		skipped: int(),
		startedAt: EpochMsColumn,
		endedAt: json(union([EpochMsColumn, nul()]), { version: 1 }),
		summary: str(),
		output: str(),
		session: opt(SessionId),
		sessionState: opt(str<SessionState>()),
		kept: str(),
	},
	key: ["schedule", "run"],
	indexes: { by_status: ["status"] },
});

const Places = schedulerPlugin.table("places", {
	version: 1,
	columns: { name: str(), workspace: WorkspaceId },
	key: ["name"],
});

/** The next time of `row` after `now` within its limits; `null`: none. */
function upcoming(row: Schedule, now: number): EpochMs | null {
	if (row.maxRuns !== undefined && row.count >= row.maxRuns) return null;
	const next = nextRun(row.when, row.anchor, now);
	return next === null || (row.until !== undefined && next > row.until) ? null : epochOf(next);
}

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SchedulesStore, (_params, self) => {
		const schedules = self.table(Schedules);
		const runs = self.table(Runs);
		const places = self.table(Places);
		const all = (_args: Record<never, never>) => query(Schedules).orderBy((t) => t.createdAt, "asc");
		const runsOf = (schedule: ScheduleId) =>
			query(Runs)
				.where((t) => eq(t.schedule, schedule))
				.orderBy((t) => t.run, "desc");
		const read = async (tx: Tx, schedule: ScheduleId): Promise<Schedule> => {
			const row = await tx.get(schedules, { schedule });
			if (row === undefined) throw invalid("args", "scheduler: this schedule is no longer there");
			return row;
		};
		const forget = (tx: Tx, schedule: ScheduleId) => {
			tx.delete(schedules, { schedule });
			tx.deleteWhere(runs, (t) => eq(t.schedule, schedule));
		};
		return {
			schedules: self.queries(schedules, { map: (row) => row }, { all }),
			get: ({ schedule }, ctx) => self.tx(async (tx) => (await tx.get(schedules, { schedule })) ?? null, ctx),
			runs: ({ schedule }, ctx) =>
				self.tx(async (tx) => {
					const found: Run[] = [];
					for await (const row of tx.rows(runs, runsOf(schedule))) found.push(row);
					return found;
				}, ctx),
			getRun: ({ schedule, run }, ctx) =>
				self.tx(async (tx) => (await tx.get(runs, { schedule, run })) ?? null, ctx),
			running: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: Run[] = [];
					const open = query(Runs).where((t) => eq(t.status, "running" as RunStatus));
					for await (const row of tx.rows(runs, open)) found.push(row);
					return found;
				}, ctx),
			add: (row, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(schedules, { schedule: row.schedule });
					if (there !== undefined) return there;
					let total = 0;
					let proposed = 0;
					let reminders = 0;
					for await (const each of tx.rows(schedules, all({}))) {
						total++;
						if (each.from !== row.from) continue;
						if (each.state === "proposed") proposed++;
						else if (each.approvedBy === undefined && each.createdAt > row.createdAt - DAY_MS) reminders++;
					}
					if (total >= MAX_SCHEDULES)
						throw invalid("args", `scheduler: there are ${MAX_SCHEDULES} schedules already`);
					if (row.state === "proposed" && proposed >= MAX_PROPOSED) {
						throw invalid(
							"args",
							`scheduler: ${MAX_PROPOSED} schedules from this session wait for approval already`,
						);
					}
					if (row.state === "active" && reminders >= MAX_REMINDERS) {
						throw invalid("args", `scheduler: this session set ${MAX_REMINDERS} reminders within a day already`);
					}
					tx.put(schedules, row);
					return row;
				}, ctx),
			approve: ({ schedule, person }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, schedule);
					if (row.state !== "proposed") return row;
					const now = epochNow();
					const nextAt = upcoming({ ...row, anchor: now }, now);
					if (nextAt === null)
						throw invalid("args", "scheduler: its time has passed: ask the agent for a new one");
					const active: Schedule = { ...row, state: "active", approvedBy: person, anchor: now, nextAt };
					tx.put(schedules, active);
					if (row.replaces !== undefined) forget(tx, row.replaces);
					return active;
				}, ctx),
			pause: ({ schedule, reason }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, schedule);
					if (row.state !== "active") return row;
					const paused: Schedule = { ...row, state: "paused", reason, nextAt: null };
					tx.put(schedules, paused);
					return paused;
				}, ctx),
			resume: ({ schedule }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, schedule);
					if (row.state !== "paused") return row;
					const nextAt = upcoming(row, epochNow());
					if (nextAt === null) throw invalid("args", "scheduler: none of its times are left");
					const active: Schedule = { ...row, state: "active", reason: "", nextAt };
					tx.put(schedules, active);
					return active;
				}, ctx),
			seen: ({ schedule }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(schedules, { schedule })) !== undefined)
						tx.update(schedules, { schedule }, { unseen: 0 });
					return null;
				}, ctx),
			setNotify: ({ schedule, notify }, ctx) =>
				self.tx(async (tx) => {
					await read(tx, schedule);
					tx.update(schedules, { schedule }, { notify });
					return null;
				}, ctx),
			remove: ({ schedule }, ctx) =>
				self.tx(async (tx) => {
					forget(tx, schedule);
					return null;
				}, ctx),
			begin: ({ schedule, by }, ctx) =>
				self.tx(async (tx) => {
					const row = await read(tx, schedule);
					const now = epochNow();
					const due = row.nextAt;
					if (by === "time" && (row.state !== "active" || due === null || due > now)) return null;
					if (row.state === "proposed") throw invalid("args", "scheduler: approve it first");
					if (row.last.run > 0 && row.last.status === "running") {
						if (by === "person") throw invalid("args", "scheduler: it runs already");
						const under = await tx.get(runs, { schedule, run: row.last.run });
						if (under !== undefined) {
							tx.update(runs, { schedule, run: under.run }, { skipped: under.skipped + 1 });
						}
						tx.put(schedules, { ...row, nextAt: upcoming(row, now) });
						return null;
					}
					const run: Run = {
						schedule,
						run: row.last.run + 1,
						status: "running",
						by,
						late: by === "time" && due !== null && now - due > LATE_MS ? 1 : 0,
						skipped: 0,
						startedAt: now,
						endedAt: null,
						summary: "",
						output: "",
						kept: "",
					};
					const counted = { ...row, count: row.count + (by === "time" ? 1 : 0) };
					const started: Schedule = {
						...counted,
						nextAt: by === "time" ? upcoming(counted, now) : row.nextAt,
						last: { run: run.run, status: "running", at: now, summary: "" },
					};
					tx.put(runs, run);
					tx.put(schedules, started);
					return { schedule: started, run };
				}, ctx),
			note: ({ schedule, run, session, kept }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(runs, { schedule, run })) === undefined) return null;
					tx.update(
						runs,
						{ schedule, run },
						{
							...(session === undefined ? {} : { session, sessionState: "open" as const }),
							...(kept === undefined ? {} : { kept }),
						},
					);
					return null;
				}, ctx),
			setSession: ({ schedule, run, state }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(runs, { schedule, run })) === undefined) return null;
					tx.update(runs, { schedule, run }, { sessionState: state });
					return null;
				}, ctx),
			finish: ({ schedule, run, status, summary, output }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(schedules, { schedule });
					const under = await tx.get(runs, { schedule, run });
					if (row === undefined || under === undefined || under.status !== "running") return null;
					const now = epochNow();
					tx.put(runs, { ...under, status, summary, output, endedAt: now });
					tx.deleteWhere(runs, (t) => and(eq(t.schedule, schedule), lte(t.run, run - RUNS_KEPT)));
					let { nextAt } = row;
					if (status === "failed" && row.retryMinutes !== undefined && nextAt !== null) {
						nextAt = epochOf(Math.min(nextAt, now + row.retryMinutes * 60_000));
					}
					const ended: Schedule = {
						...row,
						nextAt,
						state: row.state === "active" && nextAt === null ? "done" : row.state,
						last: { run, status, at: now, summary },
						unseen: status === "failed" ? 1 : 0,
					};
					tx.put(schedules, ended);
					return ended;
				}, ctx),
			tidy: (_args, ctx) =>
				self.tx(async (tx) => {
					const old: ScheduleId[] = [];
					for await (const row of tx.rows(schedules, all({}))) {
						const over = row.state === "done" && row.unseen === 0 && row.last.at < epochNow() - 7 * DAY_MS;
						if (over) old.push(row.schedule);
					}
					for (const schedule of old) forget(tx, schedule);
					return null;
				}, ctx),
			project: (_args, ctx) =>
				self.tx(async (tx) => (await tx.get(places, { name: "scheduled" }))?.workspace ?? null, ctx),
			setProject: ({ workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(places, { name: "scheduled", workspace });
					return null;
				}, ctx),
		};
	});
}
