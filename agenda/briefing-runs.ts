// Writing the daily briefing: a session in the project for it, started by a schedule (the Scheduler plugin's) or by hand. That project is quiet, so little comes down to it, and its tools item refuses every tool but the briefing's
// (worker.ts): its agents read strangers' mail with nobody watching.
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Ctx,
	contribute,
	type EpochMs,
	epochNow,
	epochOf,
	type FacetHost,
	invalid,
	isChordError,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	ThingsList,
	union,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionControl, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type Briefing, Checked, Runs, RunToolsKind, WriterKind } from "./briefing-contract.ts";
import { promptOf } from "./briefing-rules.ts";
import { BriefingStore } from "./briefing-store.ts";
import { dayAt } from "./days.ts";
import { MailSync } from "./mail-sync.ts";
import { agendaPlugin } from "./plugin.ts";
import { AgendaStore } from "./store.ts";
import { AgendaSync } from "./sync.ts";

const DAY_MS = 86_400_000;
const POLL_MS = 1000;
/** A run may take this long to begin: until then an idle session isn't one that ended. */
const BEGIN_MS = 5000;
/** An agent still working after this long is not waited for. */
const STUCK_MS = 60 * 60_000;
/** The first briefing tells of the mail of so many days, one after a long pause of no more than these. */
const FIRST_DAYS = 2;
const MOST_DAYS = 7;
const SESSIONS_OPEN = 5;
const LIST_MS = 10_000;
const CODE_MODE = "pi.harness.codemode";
const AUTHOR = { kind: "plugin", plugin: agendaPlugin.name, name: "Daily briefing" } as const;

type ServerCtx = Ctx<PiRoamPrincipal>;

export const BriefingRunner = agendaPlugin.local("briefing-runner", {
	version: 2,
	params: {},
	members: {
		last: union([Checked, nul()]),
		/** Starts an agent, one at a time; answers once it started. */
		write: method(obj({}), Checked),
		/** How the run going on ends, or how the last one did. */
		ended: method(obj({}), union([Checked, nul()])),
	},
});

/** Since when mail is new to a briefing written at `now`: since the last one of an earlier day. */
export function sinceOf(last: Pick<Briefing, "at" | "since" | "upTo"> | null, now: number): EpochMs {
	if (last === null) return epochOf(now - FIRST_DAYS * DAY_MS);
	const since = dayAt(last.at) === dayAt(now) ? last.since : last.upTo;
	return epochOf(Math.max(since, now - MOST_DAYS * DAY_MS));
}

export function serveRuns(host: FacetHost<PiRoamPrincipal>): void {
	workspaceServer(host, Runs, {
		making: async ({ parent }, ctx) => {
			const { model, shared, opensWith } = await nearestDefaults(parent, ctx);
			const defaults = { model, location: null, shared, opensWith };
			return {
				private: true,
				showsThings: false,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{ kind: RunToolsKind, name: "Briefing tools", input: {}, fixed: true },
				],
			};
		},
	});
	thingServer(host, WriterKind, {
		implement: ({ self }) => {
			const runner = self.get(BriefingRunner, {});
			return {
				last: () => runner.last,
				write: async (_args, ctx) => {
					const started = await runner.write({}, ctx);
					return (await runner.ended({}, ctx)) ?? started;
				},
			};
		},
	});
	host.serve(BriefingRunner, (_params, self) => {
		const store = self.get(BriefingStore, {});
		const mail = self.get(MailSync, {});
		const agenda = self.get(AgendaSync, {});
		const last = self.writable<Checked | null>(null);
		const live = Promise.withResolvers<ServerCtx>();
		const ended = new AbortController();
		let starting: Promise<Checked> | undefined;
		let following: Promise<void> | undefined;

		const tellOf = (result: Checked["result"]): Checked => {
			const checked = { at: epochNow(), result, problem: result === "left" || result === "off" };
			last.set(checked);
			return checked;
		};
		/** Waits for the end of the run begun at `at`, and says whether it left a briefing. */
		const follow = async (session: SessionId, at: number, ctx: ServerCtx): Promise<void> => {
			const written = async () => ((await store.briefing({}, ctx))?.at ?? 0) >= at;
			let seen = false;
			while (Date.now() < at + STUCK_MS && !(await written())) {
				const doing = await doingOf(session, ctx);
				if (doing === "working") seen = true;
				else if (seen || doing === "gone" || Date.now() > at + BEGIN_MS) break;
				await sleep(POLL_MS, undefined, { signal: ended.signal });
			}
			tellOf((await written()) ? "written" : "left");
		};
		const followed = (session: SessionId, at: number, ctx: ServerCtx): void => {
			following ??= follow(session, at, ctx)
				.catch((error: unknown) => {
					if (ended.signal.aborted) return;
					tellOf("left");
					reportError("agenda: a briefing's run couldn't be followed", error, ctx);
				})
				.finally(() => {
					following = undefined;
				});
		};
		const begin = async (ctx: ServerCtx): Promise<Checked> => {
			if (![...mail.boxes.value, ...agenda.now.value.accounts].some(({ agents }) => agents)) return tellOf("off");
			const before = await store.run({}, ctx);
			const session = before?.sessions[0] as SessionId | undefined;
			if (before !== null && session !== undefined && Date.now() - before.at < STUCK_MS) {
				if ((await doingOf(session, ctx)) === "working") {
					const checked = tellOf("working");
					followed(session, before.at, ctx);
					return checked;
				}
			}
			await Promise.all([mail.sync(ctx), agenda.sync(ctx)]);
			const { rules } = await store.settings({}, ctx);
			const made = await start(ctx);
			const at = epochNow();
			const since = sinceOf(await store.briefing({}, ctx), at);
			await store.setRun({ at, since, sessions: [made, ...(before?.sessions ?? [])] }, ctx);
			await tell(made, promptOf(rules), ctx);
			const checked = tellOf("started");
			followed(made, at, ctx);
			await tidy(ctx).catch((error: unknown) => reportError("agenda: old briefing runs stay open", error, ctx));
			return checked;
		};
		/** Archives the older sessions, but for those a person wrote in. */
		const tidy = async (ctx: ServerCtx): Promise<void> => {
			const run = await store.run({}, ctx);
			const place = await placeOf(ctx);
			if (run === null || place === null) return;
			const kept = run.sessions.slice(0, SESSIONS_OPEN);
			const at = await ctx.get(Workspace, { workspace: place });
			for (const session of run.sessions.slice(SESSIONS_OPEN) as SessionId[]) {
				const use = await doingOf(session, ctx);
				if (use === "working") kept.push(session);
				if (use === "done")
					await withTicks(at, "move")?.archiveWorkspace({ workspace: session, archived: true }, ctx);
			}
			at.release();
			await store.setRun({ ...run, sessions: kept }, ctx);
		};
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				await untilAborted(ctx);
			} finally {
				ended.abort();
			}
		});
		return {
			last: self.derive([last], ([value]) => value),
			write: async () => {
				// As the server, whoever asked: they were let in on the item.
				const ctx = await live.promise;
				starting ??= begin(ctx).finally(() => {
					starting = undefined;
				});
				return starting;
			},
			ended: async () => {
				await following;
				return last.value;
			},
		};
	});
	// Held for the plugin's life, so a run is followed with no page open.
	contribute(host, agendaPlugin.id("briefing-held"), (self) => void self.get(BriefingRunner, {}));
	// The project is there from the start, for its rules and its model.
	contribute(host, agendaPlugin.id("first-mail-runs"), (self) => {
		self.onLive(async (ctx) => {
			const store = await ctx.get(AgendaStore, {});
			const personal = await store.made({ name: "personal" }, ctx);
			if (personal !== null && (await store.made({ name: RUNS }, ctx)) === null) await makeRuns(personal, ctx);
		});
		return {};
	});
}

/** What the project is noted under. */
const RUNS = "mail-runs";

async function live(workspace: WorkspaceId, ctx: ServerCtx): Promise<boolean> {
	const things = await ctx.get(Things, {});
	return (await things.archivedOf({ workspaces: [workspace] }, ctx))[0]?.archived === false;
}

/** The project of the runs, `null` when it is archived, gone or not made yet. */
async function placeOf(ctx: ServerCtx): Promise<WorkspaceId | null> {
	const there = await (await ctx.get(AgendaStore, {})).made({ name: RUNS }, ctx);
	return there !== null && (await live(there, ctx)) ? there : null;
}

let making: Promise<WorkspaceId> | undefined;
/** Makes it in the Personal project `personal`; two that ask at once get one. */
export function makeRuns(personal: WorkspaceId, ctx: ServerCtx): Promise<WorkspaceId> {
	making ??= (async () => {
		const there = await placeOf(ctx);
		if (there !== null) return there;
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: await things.owner({}, ctx) } as const;
		const args = { workspace: personal, name: "Briefings", input: {}, by };
		const { workspace } = await makeWorkspace(things, Runs, args, ctx);
		await (await ctx.get(AgendaStore, {})).setMade({ name: RUNS, workspace }, ctx);
		// So a model can be chosen there; a run does it again.
		await allow(workspace, personal, ctx).catch(() => {});
		return workspace;
	})().finally(() => {
		making = undefined;
	});
	return making;
}

/** A new session in the project. */
async function start(ctx: ServerCtx): Promise<SessionId> {
	const personal = await (await ctx.get(AgendaStore, {})).made({ name: "personal" }, ctx);
	if (personal === null || !(await live(personal, ctx))) {
		throw invalid("args", "agenda: the Personal project is archived or gone");
	}
	const place = await makeRuns(personal, ctx);
	await allow(place, personal, ctx);
	const { model } = await nearestDefaults(place, ctx);
	const chosen = model ?? (await nearestDefaults(personal, ctx)).model;
	if (chosen === null)
		throw invalid("args", "agenda: choose a model in the session defaults of the briefings' project first");
	const by = { kind: "plugin", plugin: agendaPlugin.name } as const;
	const input = { location: null, model: chosen };
	const things = await ctx.get(Things, {});
	const made = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace: place, name: "Daily briefing", input, by },
		ctx,
	);
	return sessionOf(made.workspace);
}

/** Shows the quiet project what its agents need from above to work at all; again each time, for a provider added since. */
async function allow(place: WorkspaceId, personal: WorkspaceId, ctx: ServerCtx): Promise<void> {
	const at = await ctx.get(Workspace, { workspace: place });
	try {
		for (const kind of [CODE_MODE, ModelProvider.name]) {
			const list = await ctx.get(ThingsList, { workspace: personal, kind: kind as never, from: "" });
			try {
				const timed = withAbortSignal(AbortSignal.timeout(LIST_MS), ctx);
				const { rows } = await until(list.list, ({ rows }) => rows.length > 0, timed);
				for (const { thing } of rows) await withTicks(at, "hide")?.hideThing({ thing, shown: true }, ctx);
			} finally {
				list.release();
			}
		}
	} finally {
		at.release();
	}
}

async function tell(session: SessionId, text: string, ctx: ServerCtx): Promise<void> {
	const control = await ctx.get(SessionControl, { session });
	try {
		await control.send({ text, author: AUTHOR, requestId: `briefing:${session}` }, ctx);
	} finally {
		control.release();
	}
}

/** Whether a session's agent works, or a person wrote in it; `gone`: archived or removed. */
async function doingOf(session: SessionId, ctx: ServerCtx): Promise<"working" | "talked" | "done" | "gone"> {
	if (!(await live(session, ctx))) return "gone";
	try {
		const control = await ctx.get(SessionControl, { session });
		try {
			const { state, answers } = await control.answer({ entries: 100 }, ctx);
			if (state === "working") return "working";
			return answers.some(({ author }) => author?.kind === "person") ? "talked" : "done";
		} finally {
			control.release();
		}
	} catch (error) {
		if (!isChordError(error)) throw error;
		return "gone";
	}
}
