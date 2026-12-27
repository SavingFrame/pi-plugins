// A session's tasks for the people present in it (`Tasks`) and for its own agents (`AgentTasks`). Every call checks
// the caller's access to the task's machine as it is now: reading logs needs Read of a person; the rest Use (an agent
// needs Work for all of it).
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Caller,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	machineAccess,
	machineAnswer,
	machineDenial,
} from "@earendil-works/pi-roam/v1/server/environments";
import { liveHost, TaskHostRegistry } from "./host.ts";
import { AgentTasks, type TaskRow, Tasks } from "./own.ts";
import { type StoredTask, TasksStore } from "./store.ts";

export function serveTasks(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Tasks,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const things = self.get(Things, {});
			const store = self.get(TasksStore, {});
			const now = self.registry(TaskHostRegistry);
			return {
				tasks: self.list("tasks", [[store.rows.ofSession, { session }]]).value,
				logs: async ({ task, ...query }, ctx) => {
					const tasks = liveHost(now.value);
					await checkRead(things, session, tasks.byId(session, task).location.machine, caller, ctx);
					return tasks.logs(session, task, query);
				},
				lastLines: async (_args, ctx) => {
					const tasks = liveHost(now.value);
					const rows = tasks.list(session);
					const readable = new Set<MachineId>();
					for (const machine of new Set(rows.map(({ location }) => location.machine))) {
						const answer = await machineAnswer(things, session, machine, caller, ctx);
						if (machineAccess(caller, answer) !== "none") readable.add(machine);
					}
					return rows
						.filter(({ location }) => readable.has(location.machine))
						.map(({ task }) => ({ task, line: tasks.lastLine(session, task) }));
				},
				stop: async ({ task }, ctx) => {
					const tasks = liveHost(now.value);
					await checkUse(things, session, tasks.byId(session, task).location.machine, caller, ctx);
					await tasks.stopTask(session, task, "person");
					return null;
				},
				remove: async ({ task }, ctx) => {
					const tasks = liveHost(now.value);
					await checkUse(things, session, tasks.byId(session, task).location.machine, caller, ctx);
					await tasks.remove(session, task);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
	host.serve(
		AgentTasks,
		({ session }, _principal, _admitted, self) => {
			const agents: Caller = { kind: "agent", session };
			const things = self.get(Things, {});
			const now = self.registry(TaskHostRegistry);
			return {
				list: async () => liveHost(now.value).list(session).map(rowOf),
				start: async ({ task, name, command, location, notify }, ctx) => {
					await checkUse(things, session, location.machine, agents, ctx);
					return rowOf(await liveHost(now.value).startTask({ session, task, name, command, location, notify }));
				},
				logs: async ({ task: ref, ...query }, ctx) => {
					const tasks = liveHost(now.value);
					const row = tasks.named(session, ref);
					await checkUse(things, session, row.location.machine, agents, ctx);
					const logs = await tasks.logs(session, row.task, query);
					return { row: rowOf(tasks.byId(session, row.task)), logs };
				},
				stop: async ({ task: ref }, ctx) => {
					const tasks = liveHost(now.value);
					const row = tasks.named(session, ref);
					await checkUse(things, session, row.location.machine, agents, ctx);
					return rowOf(await tasks.stopTask(session, row.task, "agent"));
				},
			};
		},
		{ admit: admitOwnWorker },
	);
}

/** A stored task as its session sees it. */
function rowOf({ session: _session, kept: _kept, tail: _tail, owed: _owed, ...row }: StoredTask): TaskRow {
	return row;
}

async function checkUse(
	things: Reference<typeof Things>,
	session: SessionId,
	machine: MachineId,
	caller: Caller,
	ctx: Ctx,
): Promise<void> {
	checkMachine(machine, caller, await machineAnswer(things, session, machine, caller, ctx));
}

async function checkRead(
	things: Reference<typeof Things>,
	session: SessionId,
	machine: MachineId,
	caller: Caller,
	ctx: Ctx,
): Promise<void> {
	const answer = await machineAnswer(things, session, machine, caller, ctx);
	if (machineAccess(caller, answer) !== "none") return;
	const denial = machineDenial(machine, caller, answer);
	throw forbidden(denial?.text ?? "tasks: no access to the machine", denial && { message: denial.message });
}

// One value each, so an unchanged admission re-admits nobody.
const PRESENT: Admission<Record<string, never>> = allow({});
const NOT_HERE: Admission<never> = deny("tasks: not present in this session");

/** Lets in whoever is present in the session. */
function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}

/** Lets in the session's own worker while the session is live. */
function admitOwnWorker(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_HERE);
	const answers = givesTo(self, session, { kind: "agent", session });
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
