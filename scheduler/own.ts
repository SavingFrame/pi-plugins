// What the plugin's facets share: a schedule, its runs, and the objects people and agents reach them through.
import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Location, LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ScheduleId } from "./contract.ts";
import { schedulerPlugin } from "./plugin.ts";

/** When it runs: once, every so many minutes, or by a cron expression in a time zone. */
export const When = union([
	obj({ kind: lit("once"), at: EpochMs }),
	obj({ kind: lit("every"), minutes: int({ min: 1, max: 525_600 }) }),
	obj({ kind: lit("cron"), cron: str({ min: 9, max: 200 }), zone: str({ min: 1, max: 100 }) }),
]);
export type When = Static<typeof When>;

const Label = str({ min: 1, max: 100 });
const Member = str({ min: 1, max: 100 });
const RULE = {
	path: arr(str({ min: 1, max: 200 }), { min: 1, max: 12 }),
	op: oneOf("is", "not", "above", "below"),
	value: union([str({ max: 500 }), num(), bool(), nul()]),
};

/** Holds for each value at `path` that compares so. */
export const Rule = obj(RULE);
export type Rule = Static<typeof Rule>;

/** A rule with what its count is called: "machines unreachable". */
export const Counted = obj({ label: Label, ...RULE });
export type Counted = Static<typeof Counted>;

/** A step as an agent asks for it: on the item `thing` where it lives. */
const AT = { workspace: WorkspaceId, thing: ThingId };
/** `args`: the method's input as JSON text; none for a method without one. */
const CALL = { kind: lit("call"), method: Member, args: opt(str({ min: 1, max: 20_000 })) };
const WAIT = { kind: lit("wait"), until: Rule, seconds: int({ min: 1, max: 3600 }) };
const READ = { kind: lit("read"), state: Member, as: opt(Member) };
export const StepInput = union([obj({ ...AT, ...CALL }), obj({ ...AT, ...WAIT }), obj({ ...AT, ...READ })]);
export type StepInput = Static<typeof StepInput>;

/** The item as the server found it: its name, its kind, and the shape of its kind when it was set up. */
const ITEM = { ...AT, name: str(), item: str(), fingerprint: str() };
export const Step = union([obj({ ...ITEM, ...CALL }), obj({ ...ITEM, ...WAIT }), obj({ ...ITEM, ...READ })]);
export type Step = Static<typeof Step>;

const Prompt = str({ min: 1, max: 20_000 });
const BASH = { kind: lit("bash"), command: str({ min: 1, max: 64 * 1024 }), minutes: int({ min: 1, max: 1440 }) };
const RESULT = { failIf: arr(Counted, { max: 10 }), summary: arr(Counted, { max: 10 }) };
const NEW_SESSION = { kind: lit("session"), prompt: Prompt, model: opt(ModelChoice) };

/** What a schedule does, as an agent asks for it. */
export const ActionInput = union([
	obj({ ...BASH, location: LocationInput }),
	obj({ kind: lit("plugin"), steps: arr(StepInput, { min: 1, max: 20 }), ...RESULT }),
	obj({ kind: lit("message"), session: SessionId, prompt: Prompt }),
	obj({ ...NEW_SESSION, project: opt(WorkspaceId), location: opt(LocationInput) }),
]);
export type ActionInput = Static<typeof ActionInput>;

/**
 * What a schedule does, as stored: names filled in by the server, so the page shows what it really touches. `place` is
 * where the machine is reached from; a new session without a project goes into the Scheduled one.
 */
export const Action = union([
	obj({ ...BASH, location: Location, place: WorkspaceId, machineName: str() }),
	obj({ kind: lit("plugin"), steps: arr(Step), ...RESULT }),
	obj({ kind: lit("message"), session: SessionId, prompt: Prompt, name: str() }),
	obj({
		...NEW_SESSION,
		project: opt(obj({ workspace: WorkspaceId, name: str() })),
		location: opt(LocationInput),
	}),
]);
export type Action = Static<typeof Action>;

export const Title = str({ min: 1, max: 80, pattern: "^[^\\n\\r]+$" });
const LIMITS = {
	until: opt(EpochMs),
	maxRuns: opt(int({ min: 1, max: 10_000 })),
	/** After a failed run, try again this soon. */
	retryMinutes: opt(int({ min: 5, max: 10_080 })),
};

/** When a run's end is told to whoever approved the schedule, by the Push notifications plugin. */
export const Notify = oneOf("never", "failure", "always");
export type Notify = Static<typeof Notify>;

/** What an agent asks for. */
export const Proposal = obj({
	title: Title,
	/** What it does and why, in plain words, for the person who approves it. */
	explanation: str({ min: 1, max: 1000 }),
	when: When,
	action: ActionInput,
	...LIMITS,
	/** The schedule it takes the place of once approved. */
	replaces: opt(ScheduleId),
	/** Left out: as the schedule it replaces, else on failure for what no agent does. */
	notify: opt(Notify),
});
export type Proposal = Static<typeof Proposal>;

/** `proposed`: waits for an owner. `done`: nothing comes any more. */
export const State = oneOf("proposed", "active", "paused", "done");
export type State = Static<typeof State>;

export const RunStatus = oneOf("running", "ok", "failed");
export type RunStatus = Static<typeof RunStatus>;

/** The newest run, by its number; 0: none yet. */
export const Last = obj({ run: int(), status: RunStatus, at: EpochMs, summary: str() });

/** What started a run. */
export const RunBy = oneOf("time", "person");
export type RunBy = Static<typeof RunBy>;

/** Whether a run's session is one of the last few (`kept`: a person wrote there, so it is never archived). */
export const SessionState = oneOf("open", "kept", "archived");
export type SessionState = Static<typeof SessionState>;

/** A schedule. */
export const Schedule = obj({
	schedule: ScheduleId,
	title: str(),
	explanation: str(),
	when: When,
	action: Action,
	...LIMITS,
	replaces: opt(ScheduleId),
	/** None: set up before there were notifications, so never. */
	notify: opt(Notify),
	state: State,
	/** Why it was paused, when the scheduler did it. */
	reason: str(),
	/** The session whose agent set it up. */
	from: SessionId,
	/** Who approved it, and whose rights it runs with; none: a one-off message to `from` itself. */
	approvedBy: opt(PersonId),
	createdAt: EpochMs,
	/** What "every" counts from. */
	anchor: EpochMs,
	nextAt: union([EpochMs, nul()]),
	/** Runs that came by time. */
	count: int(),
	last: Last,
	/** Whether the newest run failed and nobody has looked. */
	unseen: int(),
});
export type Schedule = Static<typeof Schedule>;

/** One run of a schedule. */
export const Run = obj({
	schedule: ScheduleId,
	run: int({ min: 1 }),
	status: RunStatus,
	by: RunBy,
	/** It was due while Pi was off or asleep. */
	late: int(),
	/** Times that came while it still ran, left out. */
	skipped: int(),
	startedAt: EpochMs,
	endedAt: union([EpochMs, nul()]),
	summary: str(),
	/** A command's last lines, what a plugin action read, or an agent's answer. */
	output: str(),
	/** The session it started. */
	session: opt(SessionId),
	sessionState: opt(SessionState),
	/** The machine's id of a command's terminal; `""`: none. */
	kept: str(),
});
export type Run = Static<typeof Run>;

/** Every schedule, for owners (the Scheduler page). */
export const Scheduler = schedulerPlugin.remote("scheduler", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { schedules: listOf(Schedule) },
	methods: {
		/** A schedule's runs, the newest first. */
		runs: method(obj({ schedule: ScheduleId }), arr(Run)),
		/** Lets a proposed one run, with the caller's rights. */
		approve: method(obj({ schedule: ScheduleId })),
		pause: method(obj({ schedule: ScheduleId })),
		resume: method(obj({ schedule: ScheduleId })),
		runNow: method(obj({ schedule: ScheduleId })),
		setNotify: method(obj({ schedule: ScheduleId, notify: Notify })),
		/** Forgets it with its runs; a proposed one is turned down. */
		remove: method(obj({ schedule: ScheduleId })),
		/** The person looked at its failed run. */
		seen: method(obj({ schedule: ScheduleId })),
		/** Starts a session whose agent looks into a run. */
		askAgent: method(obj({ schedule: ScheduleId, run: int() }), obj({ session: SessionId })),
	},
});

/** An item an agent may use in a plugin action: what it can call, and its state now. */
export const ItemInfo = obj({
	name: str(),
	kind: str(),
	methods: arr(str()),
	state: arr(str()),
	/** The state as JSON, cut when long. */
	values: obj({ json: str(), cut: bool() }),
});
export type ItemInfo = Static<typeof ItemInfo>;

/** The schedules for a session's own agents. */
export const AgentScheduler = schedulerPlugin.remote("agent-scheduler", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Safe to repeat: `schedule` is the calling tool task's own id. */
		propose: method(obj({ schedule: ScheduleId, proposal: Proposal }), Schedule),
		list: method(obj({}), arr(Schedule)),
		runs: method(obj({ schedule: ScheduleId }), arr(Run)),
		item: method(obj(AT), ItemInfo),
		pause: method(obj({ schedule: ScheduleId }), Schedule),
		/** Only one set up in this session. */
		remove: method(obj({ schedule: ScheduleId })),
	},
});
