// Every session's tasks as stored. It checks no caller: the objects over it do.
import {
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	FolderColumn,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Location } from "@earendil-works/pi-roam/v1/harness";
import { TaskId } from "./contract.ts";
import { Command, Notify, StoppedBy, TaskName, TaskRow, TaskRun } from "./own.ts";
import { tasksPlugin } from "./plugin.ts";

/** A task as the host reads it: its row, its session, and what only the server needs. */
export const StoredTask = obj({
	session: SessionId,
	task: TaskId,
	number: int(),
	name: str(),
	command: str(),
	location: Location,
	notify: Notify,
	startedAt: EpochMs,
	run: TaskRun,
	stopped: opt(StoppedBy),
	/** The machine's id of its kept terminal; `""` until its program started. */
	kept: str(),
	/** The last lines, saved when it ended: the machine forgets the rest a day later. */
	tail: str(),
	/** Whether the agent is still to be told that it ended. */
	owed: int(),
});
export type StoredTask = Static<typeof StoredTask>;

/** Tasks a session may have running at once. */
export const MAX_RUNNING = 10;

export const TasksStore = tasksPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: queries(TaskRow, { ofSession: obj({ session: SessionId }) }),
		stored: queries(StoredTask, { all: obj({}) }),
		/** Adds a running task, or answers the one there (`fresh: 0`). Refused past `MAX_RUNNING`. */
		insert: method(
			obj({
				session: SessionId,
				task: TaskId,
				name: TaskName,
				command: Command,
				location: Location,
				notify: Notify,
			}),
			obj({ row: StoredTask, fresh: int() }),
		),
		setKept: method(obj({ session: SessionId, task: TaskId, kept: str() })),
		setStopped: method(obj({ session: SessionId, task: TaskId, by: StoppedBy })),
		/** Records the end of a running task; answers it as stored (`null`: no such task). */
		setEnded: method(
			obj({ session: SessionId, task: TaskId, exitCode: union([int(), nul()]), tail: str() }),
			union([StoredTask, nul()]),
		),
		/** The agent was told. */
		setTold: method(obj({ session: SessionId, task: TaskId })),
		remove: method(obj({ session: SessionId, task: TaskId })),
		clear: method(obj({ session: SessionId })),
	},
});

const Rows = tasksPlugin.table("tasks", {
	version: 1,
	columns: {
		session: SessionId,
		task: str<TaskId>(),
		number: int(),
		name: str(),
		command: str(),
		location: json(obj({ machine: str<MachineId>(), folder: FolderColumn }), { version: 1 }),
		notify: str<Notify>(),
		startedAt: EpochMs,
		run: json(TaskRun, { version: 1 }),
		stopped: opt(str<StoppedBy>()),
		kept: str(),
		tail: str(),
		owed: int(),
	},
	key: ["session", "task"],
	indexes: { by_number: ["session", "number"] },
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TasksStore, (_params, self) => {
		const rows = self.table(Rows);
		const ofSession = ({ session }: { session: SessionId }) =>
			query(Rows)
				.where((t) => eq(t.session, session))
				.orderBy((t) => t.number, "asc");
		return {
			rows: self.queries(
				rows,
				{
					map: ({ task, number, name, command, location, notify, startedAt, run, stopped }) => ({
						task,
						number,
						name,
						command,
						location,
						notify,
						startedAt,
						run,
						...(stopped === undefined ? {} : { stopped }),
					}),
					reads: ["task", "number", "name", "command", "location", "notify", "startedAt", "run", "stopped"],
				},
				{ ofSession },
			),
			stored: self.queries(rows, { map: (row) => row }, { all: (_args: Record<never, never>) => query(Rows) }),
			insert: ({ session, task, name, command, location, notify }, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(rows, { session, task });
					if (there !== undefined) return { row: there, fresh: 0 };
					let number = 1;
					let running = 0;
					for await (const row of tx.rows(rows, ofSession({ session }))) {
						number = row.number + 1;
						if (row.run.kind === "running") running++;
					}
					if (running >= MAX_RUNNING) {
						throw invalid("args", `tasks: ${MAX_RUNNING} tasks run in this session already: stop one first`);
					}
					const row: StoredTask = {
						session,
						task,
						number,
						name,
						command,
						location,
						notify,
						startedAt: epochNow(),
						run: { kind: "running" },
						kept: "",
						tail: "",
						owed: 0,
					};
					tx.put(rows, row);
					return { row, fresh: 1 };
				}, ctx),
			setKept: ({ session, task, kept }, ctx) =>
				self.tx(async (tx) => {
					tx.update(rows, { session, task }, { kept });
					return null;
				}, ctx),
			setStopped: ({ session, task, by }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session, task });
					if (row?.run.kind === "running") tx.update(rows, { session, task }, { stopped: by });
					return null;
				}, ctx),
			setEnded: ({ session, task, exitCode, tail }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session, task });
					if (row === undefined) return null;
					if (row.run.kind === "ended") return row;
					const ended: StoredTask = {
						...row,
						run: { kind: "ended", at: epochNow(), exitCode },
						tail,
						owed: owes(row, exitCode) ? 1 : 0,
					};
					tx.put(rows, ended);
					return ended;
				}, ctx),
			setTold: ({ session, task }, ctx) =>
				self.tx(async (tx) => {
					tx.update(rows, { session, task }, { owed: 0 });
					return null;
				}, ctx),
			remove: ({ session, task }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { session, task });
					return null;
				}, ctx),
			clear: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(rows, (t) => eq(t.session, session));
					return null;
				}, ctx),
		};
	});
}

/** Whether the agent is told that `row` ended with `exitCode`: never of an end someone asked for. */
export function owes(row: Pick<StoredTask, "notify" | "stopped">, exitCode: number | null): boolean {
	if (row.stopped !== undefined || row.notify === "never") return false;
	return row.notify === "exit" || exitCode !== 0;
}
