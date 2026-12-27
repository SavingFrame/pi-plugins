// What the plugin's facets share: a task's row, and the objects people and agents reach the tasks through.
import {
	arr,
	bool,
	EpochMs,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { TaskId } from "./contract.ts";
import { tasksPlugin } from "./plugin.ts";

/** When the agent gets a message: at any end nobody asked for, only at a failed one, or never. */
export const Notify = oneOf("exit", "failure", "never");
export type Notify = Static<typeof Notify>;

/** Running, or ended: its exit code (`null`: not known, the machine lost it). */
export const TaskRun = union([
	obj({ kind: lit("running") }),
	obj({ kind: lit("ended"), at: EpochMs, exitCode: union([int(), nul()]) }),
]);
export type TaskRun = Static<typeof TaskRun>;

/** Who stopped a task. */
export const StoppedBy = oneOf("agent", "person");
export type StoppedBy = Static<typeof StoppedBy>;

/** A task as its session lists it. */
export const TaskRow = obj({
	task: TaskId,
	number: int(),
	name: str(),
	command: str(),
	location: Location,
	notify: Notify,
	startedAt: EpochMs,
	run: TaskRun,
	stopped: opt(StoppedBy),
});
export type TaskRow = Static<typeof TaskRow>;

export const TaskName = str({ min: 1, max: 60, pattern: "^[^\\n\\r]+$" });
export const Command = str({ min: 1, max: 64 * 1024 });

/** What part of a task's output to read: its last `lines`, of those after `since` that hold one of `search`. */
export const LOG_QUERY = {
	lines: int({ min: 1, max: 2000 }),
	since: opt(int({ min: 0 })),
	search: opt(arr(str({ min: 1, max: 200 }), { min: 1, max: 20 })),
};
export type LogQuery = { readonly lines: number; readonly since?: number; readonly search?: readonly string[] };

/**
 * A task's output as plain text. `end` is where it stopped (the next read's `since`); `cut`: there was more than
 * was answered; `expired`: the machine no longer keeps the output, these are the last lines saved when it ended.
 */
export const Logs = obj({ output: str(), end: int({ min: 0 }), cut: bool(), expired: bool() });
export type Logs = Static<typeof Logs>;

/** A session's tasks for the people present in it (the pane). Reading logs needs Read on the machine, the rest Use. */
export const Tasks = tasksPlugin.remote("tasks", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { tasks: listOf(TaskRow) },
	methods: {
		logs: method(obj({ task: TaskId, ...LOG_QUERY }), Logs),
		/** The last line each task printed, of those whose machine the caller may read. */
		lastLines: method(obj({}), arr(obj({ task: TaskId, line: str() }))),
		stop: method(obj({ task: TaskId })),
		/** Forgets an ended task and its output. */
		remove: method(obj({ task: TaskId })),
	},
});

/** A task as the agent names it: its number, or its name (the newest so named). */
export const TaskRef = union([int({ min: 1 }), TaskName]);
export type TaskRef = Static<typeof TaskRef>;

/** A session's tasks for its own agents: each call checks that the agents may work on the machine. */
export const AgentTasks = tasksPlugin.remote("agent-tasks", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list: method(obj({}), arr(TaskRow)),
		/** Starts a command. Safe to repeat: `task` is the calling tool task's own id. */
		start: method(
			obj({ task: TaskId, name: TaskName, command: Command, location: LocationInput, notify: Notify }),
			TaskRow,
		),
		logs: method(obj({ task: TaskRef, ...LOG_QUERY }), obj({ row: TaskRow, logs: Logs })),
		stop: method(obj({ task: TaskRef }), TaskRow),
	},
});
