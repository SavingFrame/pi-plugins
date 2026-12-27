// Turns what an agent asked for into a schedule: checks that it can run at all, that the agent may use what it names,
// and writes down the names the server finds, so what an owner approves is what runs.
import {
	type Caller,
	type Contract,
	type Ctx,
	epochNow,
	epochOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, placedFolder, type Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { type Machines, reach } from "./bash-run.ts";
import type { ScheduleId } from "./contract.ts";
import type { Engine } from "./engine.ts";
import type { Action, ActionInput, ItemInfo, Proposal, Schedule, Step } from "./own.ts";
import { contractOf, type Kinds, membersOf, stateOf, withItem } from "./plugin-run.ts";
import { isLive } from "./session-run.ts";
import { nextRun, problemOf, usesAgent } from "./when.ts";

const refuse = (why: string) => invalid("args", `scheduler: ${why}`);

/** Whether a proposal runs without anyone's approval: an agent's one-off message to itself. */
function isReminder({ when, action }: Pick<Proposal, "when" | "action">, session: SessionId): boolean {
	return when.kind === "once" && action.kind === "message" && action.session === session;
}

/** The schedule session `session`'s agent asks for. */
export async function scheduleOf(
	schedule: ScheduleId,
	proposal: Proposal,
	session: SessionId,
	engine: Engine,
	machines: Machines,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Schedule> {
	const now = epochNow();
	const problem = problemOf(proposal.when, proposal.action, proposal, now);
	if (problem !== undefined) throw refuse(problem);
	const { action, ...asked } = proposal;
	const active = isReminder(proposal, session);
	const next = active ? nextRun(proposal.when, now, now) : null;
	return {
		...asked,
		schedule,
		// An agent's answer has a notification of its own.
		notify: proposal.notify ?? (usesAgent(action) ? "never" : "failure"),
		action: await actionOf(action, session, engine.kinds, machines, ctx),
		state: active ? "active" : "proposed",
		reason: "",
		from: session,
		createdAt: now,
		anchor: now,
		nextAt: next === null ? null : epochOf(next),
		count: 0,
		last: { run: 0, status: "ok", at: now, summary: "" },
		unseen: 0,
	};
}

async function actionOf(
	action: ActionInput,
	session: SessionId,
	kinds: Kinds,
	machines: Machines,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Action> {
	switch (action.kind) {
		case "bash": {
			const { machine, folder } = action.location;
			const agents: Caller = { kind: "agent", session };
			checkMachine(machine, agents, await machineAnswer(machines.things, session, machine, agents, ctx));
			// Reached from the session's project: the session itself may be archived by then.
			const place = (await infoOf(session, ctx)).parent ?? session;
			const at = await reach(machines, place, machine, ctx);
			const placed = await placedFolder(at.env, folder, ctx);
			if (!placed.ok) throw refuse(`it can't run in ${folder}: ${placed.error.message}`);
			const machineName = (await machines.things.nameOf({ thing: machine }, ctx)) ?? "";
			return { ...action, location: { machine, folder: placed.value }, place, machineName };
		}
		case "plugin":
			return pluginAction(action, session, kinds, machines.things, ctx);
		case "message": {
			if (!(await isLive(action.session, ctx))) throw refuse("there is no such session, or it is archived");
			return { ...action, name: (await infoOf(action.session, ctx)).name };
		}
		case "session": {
			const { project, ...rest } = action;
			if (project === undefined) return rest;
			if (!(await isLive(project, ctx))) throw refuse("there is no such project, or it is archived");
			return { ...rest, project: { workspace: project, name: (await infoOf(project, ctx)).name } };
		}
	}
}

async function pluginAction(
	action: Extract<ActionInput, { kind: "plugin" }>,
	session: SessionId,
	kinds: Kinds,
	things: Reference<typeof Things>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Action> {
	const steps: Step[] = [];
	const reads = new Set<string>();
	for (const step of action.steps) {
		const { name, kind, contract, fingerprint } = await itemOf(step, session, kinds, things, ctx);
		const { methods, state } = membersOf(contract);
		const known = (what: string, names: readonly string[], asked: string) => {
			if (!names.includes(asked)) throw refuse(`"${name}" has no ${what} "${asked}": it has ${names.join(", ")}`);
		};
		if (step.kind === "call") {
			known("method", methods, step.method);
			if (step.args !== undefined) {
				try {
					JSON.parse(step.args);
				} catch {
					throw refuse(`the args of "${step.method}" are no JSON`);
				}
			}
		} else if (step.kind === "wait") known("state", state, step.until.path[0] ?? "");
		else {
			known("state", state, step.state);
			reads.add(step.as ?? step.state);
		}
		steps.push({ ...step, name, item: kind, fingerprint });
	}
	for (const { path, label } of [...action.failIf, ...action.summary]) {
		if (!reads.has(path[0] ?? "")) {
			throw refuse(
				`the rule "${label}" starts at "${path[0]}", which no read step gives (${[...reads].join(", ")})`,
			);
		}
	}
	return { ...action, steps };
}

/**
 * Item `thing`, living at `workspace`, as session `session`'s agents may see it: through their session, where what
 * comes down from its project shows (`via`), else at `workspace` itself. Refused alike when unseen or absent.
 */
async function itemOf(
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	session: SessionId,
	kinds: Kinds,
	things: Reference<typeof Things>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ name: string; kind: string; contract: Contract; fingerprint: string; via: WorkspaceId }> {
	const agents = callerKey({ kind: "worker", session });
	const seenAt = async (at: WorkspaceId, by: typeof agents) =>
		(await things.answerOf({ workspace: at, thing, callerKey: by }, ctx)) !== null;
	const via = (await seenAt(session, agents)) ? session : workspace;
	const seen = via === session || (await seenAt(workspace, agents));
	// A run opens it at `workspace`: it must be there, too.
	const there = seen && (await seenAt(workspace, callerKey({ kind: "server" })));
	const kind = there ? await things.kindOf({ thing }, ctx) : null;
	if (kind === null) {
		throw refuse("you can't see that item there: give its id and `home` from pi__things__workspace__things");
	}
	const served = contractOf(kinds, kind);
	if (served === undefined) throw refuse(`the plugin of ${kind} isn't running`);
	return {
		name: (await things.nameOf({ thing }, ctx)) ?? kind,
		kind,
		via,
		contract: served.contract,
		fingerprint: served.fingerprint,
	};
}

const VALUES_CHARS = 20_000;

/** What an agent can call and read on an item, with its state now as far as the agents may read it. */
export async function describeItem(
	at: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	session: SessionId,
	engine: Engine,
	things: Reference<typeof Things>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<ItemInfo> {
	const { name, kind, contract, via } = await itemOf(at, session, engine.kinds, things, ctx);
	const { methods, state } = membersOf(contract);
	const values: Record<string, unknown> = {};
	const agents: PiRoamPrincipal = { kind: "worker", session };
	await withItem(
		engine.host,
		contract,
		{ workspace: via, thing: at.thing },
		agents,
		async (item, as) => {
			for (const member of state) {
				// One the agents may not read is left out.
				await stateOf(item, member, as).then(
					(value) => {
						values[member] = value;
					},
					() => {},
				);
			}
		},
		ctx,
	);
	const json = JSON.stringify(values);
	return {
		name,
		kind,
		methods: [...methods],
		state: [...state],
		values: { json: json.slice(0, VALUES_CHARS), cut: json.length > VALUES_CHARS },
	};
}

async function infoOf(
	workspace: WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly name: string; readonly parent: WorkspaceId | null }> {
	const held = await ctx.get(Workspace, { workspace });
	try {
		const { name, parent } = held.info.value;
		return { name, parent };
	} finally {
		held.release();
	}
}
