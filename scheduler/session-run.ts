// The actions that start an agent: a message to a session, and a session of its own per run, made in the project the
// schedule names or in the Scheduled one. A session's run is over once its agent answered.
import {
	type Ctx,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { pause } from "./bash-run.ts";
import type { Action } from "./own.ts";
import { schedulerPlugin } from "./plugin.ts";

/** The author agents and people see. */
const AUTHOR = { kind: "plugin", plugin: schedulerPlugin.name, name: "Scheduler" } as const;
/** Who a session made here is made by. */
const MAKER = { kind: "plugin", plugin: schedulerPlugin.name } as const;

const POLL_MS = 2000;
/** An agent that waits for a person's answer is waited for this long. */
const ANSWER_MS = 6 * 60 * 60_000;

/** Whether `workspace` is there and not archived. */
export async function isLive(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const things = await ctx.get(Things, {});
	return (await things.archivedOf({ workspaces: [workspace] }, ctx))[0]?.archived === false;
}

/** Puts `text` in front of a session's agent, once per `requestId`. A busy one reads it when its run is over. */
export async function tell(
	session: SessionId,
	text: string,
	requestId: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const control = await ctx.get(SessionControl, { session });
	try {
		await control.send({ text, author: AUTHOR, requestId, whenBusy: "followUp" }, ctx);
	} finally {
		control.release();
	}
}

/** Makes a session named `name` for `action` in `project`. */
export async function makeSession(
	project: WorkspaceId,
	name: string,
	{
		model,
		location,
		scratch,
	}: Pick<Extract<Action, { kind: "session" }>, "model" | "location"> & { readonly scratch: boolean },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<SessionId> {
	const input = {
		...(model === undefined ? {} : { model }),
		// The Scheduled project's own folder is only a formality: a run without a folder gets an empty one.
		...(location !== undefined
			? { location: { kind: "folder" as const, location } }
			: scratch
				? { location: null }
				: {}),
	};
	const things: Reference<typeof Things> = await ctx.get(Things, {});
	const made = await makeWorkspace(things, SessionWorkspace, { workspace: project, name, input, by: MAKER }, ctx);
	return sessionOf(made.workspace);
}

/** Makes the Scheduled project below Pi for `owner`. */
export async function makeProject(owner: PersonId, folder: string, ctx: Ctx<PiRoamPrincipal>): Promise<WorkspaceId> {
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const by = { kind: "person", person: owner } as const;
	return (await makeWorkspace(things, Project, { workspace: pi, name: "Scheduled", input: { folder }, by }, ctx))
		.workspace;
}

/** Waits until the session's agent answered what the scheduler sent; its answer, `undefined` when it gave none. */
export async function answerOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<string | undefined> {
	const end = Date.now() + ANSWER_MS;
	let idle = 0;
	while (Date.now() < end) {
		const control = await ctx.get(SessionControl, { session });
		try {
			const { state, answers } = await control.answer({ entries: 20 }, ctx);
			if (state === "idle") {
				const answer = answers.findLast(({ author }) => isOurs(author));
				if (answer !== undefined) return answer.text;
				// Its run may be just starting.
				if (++idle >= 3) return undefined;
			} else idle = 0;
		} finally {
			control.release();
		}
		await pause(POLL_MS, ctx);
	}
	throw new Error("The agent was still working after 6 hours.");
}

/** Whether a person wrote in a session, or its agent still works: such a session is left alone. */
export async function inUse(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<"working" | "talked" | "no"> {
	const control = await ctx.get(SessionControl, { session });
	try {
		const { state, answers } = await control.answer({ entries: 100 }, ctx);
		if (answers.some(({ author }) => author?.kind === "person")) return "talked";
		return state === "working" ? "working" : "no";
	} finally {
		control.release();
	}
}

/** Archives a session: it goes out of the lists, and Restore brings it back. */
export async function archive(session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const own = await ctx.get(Workspace, { workspace: session });
	const { parent } = own.info.value;
	own.release();
	if (parent === null) return;
	const above = await ctx.get(Workspace, { workspace: parent });
	try {
		await withTicks(above, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
	} finally {
		above.release();
	}
}

function isOurs(author: { readonly kind: string; readonly plugin?: string } | null): boolean {
	return author?.kind === "plugin" && author.plugin === schedulerPlugin.name;
}
