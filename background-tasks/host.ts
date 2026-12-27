// Runs the tasks (one host per Pi, held for the plugin's life). A task is a kept terminal of its machine's pi-env
// daemon, so its program outlives this server: at its start the host follows every running task again, and tells the
// agent of those that ended meanwhile. A session archived or removed has its tasks killed and forgotten.
import {
	BACKGROUND_CONTEXT,
	ChordError,
	type Ctx,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type RegistryValue,
	reportError,
	type SessionId,
	until,
	untilAborted,
	type Writable,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import {
	callerKey,
	placedFolder,
	type RemoteTerminal,
	ServerRuntime,
	SessionAccess,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import {
	type KeptTerminals,
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { TaskId } from "./contract.ts";
import { lastLine, plainText, selectLines } from "./log-text.ts";
import { messages } from "./messages.ts";
import { noticeOf } from "./notice.ts";
import type { LogQuery, Logs, Notify, StoppedBy, TaskRef } from "./own.ts";
import { tasksPlugin } from "./plugin.ts";
import { type StoredTask, TasksStore } from "./store.ts";

/** The host as the plugin's objects reach it: live, or restarting (a reload). */
type HostNow = { readonly kind: "live"; readonly host: TaskHost } | { readonly kind: "restarting" };
const RESTARTING: HostNow = { kind: "restarting" };

export const TaskHostRegistry = tasksPlugin.registry<HostNow, HostNow>("host-now", { version: 1 });
const TaskHostObject = tasksPlugin.local("host", { version: 1, params: {}, members: {} });

export function serveHost(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(TaskHostRegistry, { compose: (table) => table[0]?.value ?? RESTARTING });
	host.serve(TaskHostObject, (_params, self) => {
		const published = self.writable<HostNow>(RESTARTING);
		const runtime = self.registry(ServerRuntime);
		const tasks = new TaskHost(
			self.get(TasksStore, {}),
			self.get(Things, {}),
			self.registry(MachineConnections),
			published,
			(session, input, ctx) =>
				runtime.value.host.root(
					async (root) => void (await (await root.get(SessionControl, { session })).send(input, root)),
					ctx,
				),
		);
		self.contribute(TaskHostRegistry, published);
		self.onLive(async (ctx) => {
			ctx.abortSignal?.addEventListener("abort", () => tasks.stopFollowing(), { once: true });
			await tasks.start(ctx);
			await untilAborted(ctx);
		});
		self.open(
			async () => tasks,
			(opened) => opened.stopFollowing(),
		);
		return {};
	});
	contribute(host, tasksPlugin.id("host-held"), (self) => void self.get(TaskHostObject, {}));
}

/** The host while live; else a refusal the caller may try again after. */
export function liveHost(now: HostNow): TaskHost {
	if (now.kind === "live") return now.host;
	throw new ChordError({
		code: "unavailable",
		message: "tasks: the background tasks restart; try again",
		details: { message: messages.message("restarting") },
	});
}

/** Places an input in front of a session's agent. */
type Tell = (
	session: SessionId,
	input: Parameters<Reference<typeof SessionControl>["send"]>[0],
	ctx: Ctx<PiRoamPrincipal>,
) => Promise<void>;

/** Retries wait this long at first, doubling up to the longest. */
const RETRY_FIRST_MS = 1000;
const RETRY_MAX_MS = 60_000;
/** Ended tasks kept per session: older ones are forgotten when another starts. */
const ENDED_KEPT = 20;
/** How long a stopped program gets to end by itself before it is killed. */
const STOP_GRACE_MS = 5000;
/** How much of the output's end is read for its last lines, and how long a read may take. */
const TAIL_BYTES = 256 * 1024;
const READ_MS = 15_000;
/** The lines saved when a task ends, which the agent's message shows. */
const TAIL_LINES = 20;
const TAIL_CHARS = 4000;

/** A task the host holds. */
type Held = {
	row: StoredTask;
	/** The connection it was last reached through: an archived session's machine can't be looked up any more. */
	through?: KeptTerminals;
	remote?: RemoteTerminal;
	/** The end of its output so far, raw: what its last line is read from while it runs. */
	recent: string;
	timer?: ReturnType<typeof setTimeout>;
	/** Let go: nothing of it is followed or stored any more. */
	gone: boolean;
	/** Called once it ended. */
	readonly onEnd: Set<() => void>;
};

export class TaskHost {
	readonly #store: Reference<typeof TasksStore>;
	readonly #things: Reference<typeof Things>;
	readonly #keep: RegistryValue<MachineKeep>;
	readonly #published: Writable<HostNow>;
	readonly #tell: Tell;
	readonly #sessions = new Map<SessionId, { readonly tasks: Map<TaskId, Held>; readonly watch: AbortController }>();
	#ctx: Ctx<PiRoamPrincipal> | undefined;
	#scope = "";
	#stopped = false;

	constructor(
		store: Reference<typeof TasksStore>,
		things: Reference<typeof Things>,
		keep: RegistryValue<MachineKeep>,
		published: Writable<HostNow>,
		tell: Tell,
	) {
		this.#store = store;
		this.#things = things;
		this.#keep = keep;
		this.#published = published;
		this.#tell = tell;
	}

	/** Follows the stored tasks again, and goes live. */
	async start(ctx: Ctx<PiRoamPrincipal>): Promise<void> {
		this.#ctx = ctx;
		this.#scope = `${tasksPlugin.id("kept")}:${await this.#things.pi({}, ctx)}`;
		const rows: StoredTask[] = [];
		let after: string | undefined;
		do {
			const page = await this.#store.stored.all.page({}, 100, ctx, after === undefined ? {} : { after });
			rows.push(...page.items);
			after = page.next;
		} while (after !== undefined);
		if (this.#stopped) return;
		for (const row of rows) {
			const held = this.#hold(row);
			if (row.run.kind === "running") this.#background("following a task", this.#attach(held));
			else if (row.owed === 1) this.#background("telling the agent", this.#notify(held));
		}
		this.#published.set({ kind: "live", host: this });
	}

	/** Lets every task go (the plugin's end or reload): their programs run on. */
	stopFollowing(): void {
		if (this.#stopped) return;
		this.#stopped = true;
		for (const { tasks, watch } of this.#sessions.values()) {
			watch.abort();
			for (const held of tasks.values()) this.#release(held);
		}
		this.#sessions.clear();
	}

	/** Session `session`'s tasks, oldest first. */
	list(session: SessionId): StoredTask[] {
		return [...(this.#sessions.get(session)?.tasks.values() ?? [])]
			.map(({ row }) => row)
			.sort((a, b) => a.number - b.number);
	}

	/** The task `ref` names: by number, or the newest of that name. */
	named(session: SessionId, ref: TaskRef): StoredTask {
		const found = this.list(session).findLast((row) => (typeof ref === "number" ? row.number : row.name) === ref);
		if (found === undefined) throw noTask(String(ref));
		return found;
	}

	/** The task with id `task`. */
	byId(session: SessionId, task: TaskId): StoredTask {
		return this.#held(session, task).row;
	}

	/** The last line a task printed. */
	lastLine(session: SessionId, task: TaskId): string {
		const { row, recent } = this.#held(session, task);
		return lastLine(row.run.kind === "running" ? recent : row.tail);
	}

	/** Starts a command where asked, under the host's own context: a caller giving up leaves nothing half started. */
	async startTask(asked: {
		readonly session: SessionId;
		readonly task: TaskId;
		readonly name: string;
		readonly command: string;
		readonly location: LocationInput;
		readonly notify: Notify;
	}): Promise<StoredTask> {
		const ctx = this.#own();
		const { session, task, name, command, notify } = asked;
		const there = this.#sessions.get(session)?.tasks.get(task);
		if (there !== undefined) return there.row;
		const at = await this.#reach(session, asked.location.machine, ctx);
		const placed = await placedFolder(at.env, asked.location.folder, ctx);
		if (!placed.ok) throw invalid("args", `tasks: can't start in ${asked.location.folder}: ${placed.error.message}`);
		const location = { machine: asked.location.machine, folder: placed.value };
		const { row, fresh } = await this.#store.insert({ session, task, name, command, location, notify }, ctx);
		if (fresh === 0) return this.#sessions.get(session)?.tasks.get(task)?.row ?? row;
		const held = this.#hold(row);
		let remote: RemoteTerminal;
		try {
			remote = await at.terminals.open({
				cwd: location.folder,
				argv: ["/bin/sh", "-c", RUN, "sh", command],
				// No one is there to page through output or to look at a drawn screen.
				env: { TERM: "dumb", PAGER: "cat", GIT_PAGER: "cat" },
				cols: 200,
				rows: 50,
				keep: { scope: this.#scope, tag: { session, task } },
				onData: recentInto(held),
			});
		} catch (error) {
			this.#let(held);
			await this.#store.remove({ session, task }, ctx);
			throw invalid("args", `tasks: the command could not be started: ${wordsOf(error)}`);
		}
		// A kept terminal always has its id.
		const kept = remote.kept as string;
		if (held.gone) {
			remote.detach();
			// Its session was archived meanwhile; on the host's own end the next one finds it by its tag.
			if (!this.#stopped) await at.terminals.close(this.#scope, kept);
			throw noTask(name);
		}
		held.through = at.terminals;
		held.row = { ...held.row, kept };
		this.#follow(held, remote);
		await this.#store.setKept({ session, task, kept }, ctx);
		this.#background("forgetting old tasks", this.#prune(session));
		return held.row;
	}

	/** Ends a running task: asked to end first, killed after a grace. Its output stays. */
	async stopTask(session: SessionId, task: TaskId, by: StoppedBy): Promise<StoredTask> {
		const ctx = this.#own();
		const held = this.#held(session, task);
		if (held.row.run.kind === "ended") return held.row;
		await this.#store.setStopped({ session, task, by }, ctx);
		held.row = { ...held.row, stopped: by };
		const at = await this.#reach(session, held.row.location.machine, ctx);
		const { kept } = held.row;
		const pid = (await at.terminals.list(this.#scope)).find((each) => each.id === kept)?.pid;
		if (pid !== undefined) {
			// The program leads its terminal's process group: the signal reaches what it started too.
			for (const signal of ["TERM", "KILL"]) {
				await at.env.exec(`kill -s ${signal} -- -${pid}`, undefined, ctx);
				if (await this.#endsWithin(held, STOP_GRACE_MS)) return held.row;
			}
		}
		await at.terminals.close(this.#scope, kept).catch((error: unknown) => {
			if (codeOf(error) !== "ENOENT") throw error;
		});
		await this.#ended(held, null);
		return held.row;
	}

	/** Forgets an ended task and its output. */
	async remove(session: SessionId, task: TaskId): Promise<void> {
		const held = this.#held(session, task);
		if (held.row.run.kind === "running") throw invalid("args", "tasks: this task still runs: stop it first");
		await this.#forget(held);
	}

	/** Part of a task's output. */
	async logs(session: SessionId, task: TaskId, query: LogQuery): Promise<Logs> {
		const { row } = this.#held(session, task);
		if (row.kept === "") return { output: "", end: 0, cut: false, expired: false };
		const { terminals } = await this.#reach(session, row.location.machine, this.#own());
		const all = query.since !== undefined || query.search !== undefined;
		try {
			const read = await this.#read(terminals, row.kept, all ? (query.since ?? 0) : "tail");
			const { output, cut } = selectLines(read.text, query);
			return { output, end: read.end, cut: cut || read.skipped, expired: false };
		} catch (error) {
			if (codeOf(error) !== "ENOENT") throw error;
			return { ...selectLines(row.tail, query), end: 0, expired: true };
		}
	}

	/** A kept terminal's output as it is now: from an offset, or its last `TAIL_BYTES`. */
	async #read(
		terminals: KeptTerminals,
		id: string,
		start: number | "tail",
	): Promise<{ text: string; end: number; skipped: boolean }> {
		let from = start === "tail" ? 0 : start;
		if (start === "tail") {
			const listed = (await terminals.list(this.#scope)).find((each) => each.id === id);
			from = Math.max(0, (listed?.end ?? 0) - TAIL_BYTES);
		}
		const chunks: { readonly bytes: Uint8Array; readonly offset: number }[] = [];
		let reached = from;
		let end = Number.POSITIVE_INFINITY;
		const whole = Promise.withResolvers<void>();
		const remote = await terminals.attach({
			scope: this.#scope,
			id,
			from,
			onData: (bytes, offset) => {
				if (offset >= end) return;
				chunks.push({ bytes, offset });
				reached = offset + bytes.length;
				if (reached >= end) whole.resolve();
			},
		});
		const timer = setTimeout(() => whole.reject(new Error("tasks: reading the output took too long")), READ_MS);
		try {
			// An attachment of `attach` says where it starts and what was printed until then.
			const attached = remote.attached as NonNullable<RemoteTerminal["attached"]>;
			end = attached.end;
			if (reached >= end || attached.from >= end) whole.resolve();
			// An ended program's attachment is over after its output.
			remote.exited.then(() => whole.resolve(), whole.reject);
			await whole.promise;
			const parts = chunks
				.filter(({ offset }) => offset < end)
				.map(({ bytes, offset }) => bytes.subarray(0, end - offset));
			const raw = new TextDecoder().decode(Buffer.concat(parts));
			// Read from the middle, the first line is only a part of one.
			const partial = start === "tail" ? attached.from > 0 : attached.skipped > 0;
			return { text: plainText(partial ? raw.slice(raw.indexOf("\n") + 1) : raw), end, skipped: partial };
		} finally {
			clearTimeout(timer);
			remote.detach();
		}
	}

	/** Follows `held`'s program again after a restart or a lost connection; one the machine no longer has ended. */
	async #attach(held: Held, delay = RETRY_FIRST_MS): Promise<void> {
		if (held.gone) return;
		const { session, task, location } = held.row;
		const ctx = this.#own();
		try {
			const { terminals } = await this.#reach(session, location.machine, ctx);
			const listed = (await terminals.list(this.#scope)).find((each) =>
				held.row.kept === "" ? isTagOf(each.tag, session, task) : each.id === held.row.kept,
			);
			if (held.gone) return;
			if (listed === undefined) return await this.#ended(held, null);
			held.through = terminals;
			if (held.row.kept === "") {
				held.row = { ...held.row, kept: listed.id };
				await this.#store.setKept({ session, task, kept: listed.id }, ctx);
			}
			const at = {
				scope: this.#scope,
				id: listed.id,
				from: Math.max(0, listed.end - RECENT_CHARS),
				onData: recentInto(held),
			};
			const remote = await terminals.attach(at);
			if (held.gone) remote.detach();
			else this.#follow(held, remote);
		} catch (error) {
			if (held.gone) return;
			if (codeOf(error) === "ENOENT") return this.#ended(held, null);
			this.#later(held, delay, () => this.#attach(held, delay * 2));
		}
	}

	/** Follows an attachment to its program's end; a lost one is made again. */
	#follow(held: Held, remote: RemoteTerminal): void {
		held.remote = remote;
		remote.exited.then(
			(exitCode) => {
				if (held.remote === remote) this.#background("recording an end", this.#ended(held, exitCode));
			},
			(error: unknown) => {
				if (held.gone || held.remote !== remote) return;
				held.remote = undefined;
				this.#background(
					"following a task",
					codeOf(error) === "ECONNRESET" ? this.#ended(held, null) : this.#attach(held),
				);
			},
		);
	}

	/** Records `held`'s end with its last lines, and tells the agent if it is owed. */
	async #ended(held: Held, exitCode: number | null): Promise<void> {
		if (held.gone || held.row.run.kind === "ended") return;
		const { session, task, kept } = held.row;
		let tail = held.row.tail;
		if (held.through !== undefined && kept !== "") {
			// Its end counts also when its last lines can't be read.
			const read = await this.#read(held.through, kept, "tail").catch(() => undefined);
			tail = selectLines(read?.text ?? "", { lines: TAIL_LINES }).output.slice(-TAIL_CHARS);
		}
		if (held.gone) return;
		const row = await this.#store.setEnded({ session, task, exitCode, tail }, this.#own());
		if (row === null || held.gone) return;
		held.row = row;
		for (const ended of [...held.onEnd]) ended();
		if (row.owed === 1) await this.#notify(held);
	}

	/** Tells the session's main agent that `held` ended, once (by its id), trying again while it can't be reached. */
	async #notify(held: Held, delay = RETRY_FIRST_MS): Promise<void> {
		if (held.gone) return;
		const { session, task } = held.row;
		const ctx = this.#own();
		try {
			await this.#tell(
				session,
				{
					text: noticeOf(held.row),
					author: { kind: "plugin", plugin: tasksPlugin.name, name: "Background tasks" },
					requestId: `ended:${task}`,
					whenBusy: "steer",
				},
				ctx,
			);
		} catch (error) {
			if (held.gone) return;
			if (delay === RETRY_FIRST_MS) reportError("tasks: telling the agent", error, BACKGROUND_CONTEXT);
			this.#later(held, delay, () => this.#notify(held, delay * 2));
			return;
		}
		await this.#store.setTold({ session, task }, ctx);
		held.row = { ...held.row, owed: 0 };
	}

	#later(held: Held, delay: number, work: () => Promise<void>): void {
		clearTimeout(held.timer);
		held.timer = setTimeout(() => this.#background("trying again", work()), Math.min(delay, RETRY_MAX_MS));
	}

	/** Whether `held` ends within `ms`. */
	#endsWithin(held: Held, ms: number): Promise<boolean> {
		if (held.row.run.kind === "ended") return Promise.resolve(true);
		return new Promise((resolve) => {
			const settle = (ended: boolean) => {
				clearTimeout(timer);
				held.onEnd.delete(onEnd);
				resolve(ended);
			};
			const onEnd = () => settle(true);
			const timer = setTimeout(() => settle(false), ms);
			held.onEnd.add(onEnd);
		});
	}

	/** Forgets the oldest ended tasks of `session` past `ENDED_KEPT`. */
	async #prune(session: SessionId): Promise<void> {
		const ended = this.list(session).filter((row) => row.run.kind === "ended" && row.owed === 0);
		for (const { task } of ended.slice(0, -ENDED_KEPT)) await this.#forget(this.#held(session, task));
	}

	/** Forgets an ended task; its output goes now, or a day after its end when its machine can't be reached. */
	async #forget(held: Held): Promise<void> {
		const ctx = this.#own();
		const { session, task, kept, location } = held.row;
		try {
			if (kept !== "") await (await this.#reach(session, location.machine, ctx)).terminals.close(this.#scope, kept);
		} catch {
			// The machine drops an ended program's output by itself.
		}
		this.#let(held);
		await this.#store.remove({ session, task }, ctx);
	}

	#hold(row: StoredTask): Held {
		const held: Held = { row, recent: "", gone: false, onEnd: new Set() };
		let followed = this.#sessions.get(row.session);
		if (followed === undefined) {
			followed = { tasks: new Map(), watch: new AbortController() };
			this.#sessions.set(row.session, followed);
			this.#background("following a session", this.#watchSession(row.session, followed.watch.signal));
		}
		followed.tasks.set(row.task, held);
		return held;
	}

	#release(held: Held): void {
		held.gone = true;
		clearTimeout(held.timer);
		held.remote?.detach();
	}

	#let(held: Held): void {
		this.#release(held);
		const followed = this.#sessions.get(held.row.session);
		followed?.tasks.delete(held.row.task);
		if (followed?.tasks.size === 0) {
			followed.watch.abort();
			this.#sessions.delete(held.row.session);
		}
	}

	#held(session: SessionId, task: TaskId): Held {
		const held = this.#sessions.get(session)?.tasks.get(task);
		if (held === undefined) throw noTask(task);
		return held;
	}

	/** Waits until `session` is archived or removed (a live answer the store confirms), then ends its tasks. */
	async #watchSession(session: SessionId, signal: AbortSignal): Promise<void> {
		const ctx = this.#own();
		const scope = withAbortSignal(signal, ctx);
		const access = await ctx.get(SessionAccess, { session, callerKey: callerKey({ kind: "server" }) });
		if (signal.aborted) return access.release();
		signal.addEventListener("abort", () => access.release(), { once: true });
		try {
			for (;;) {
				await until(access.answer, (answer) => answer === null, scope);
				await until(access.state, (state) => state.kind === "live", scope);
				if (access.answer.value === null) {
					const [line] = await this.#things.archivedOf({ workspaces: [session] }, ctx);
					if (line === undefined || line.archived) break;
				}
				await until(access.answer, (answer) => answer !== null, scope);
			}
		} catch (error) {
			if (signal.aborted) return;
			throw error;
		}
		const pi = await this.#things.pi({}, ctx);
		for (const held of [...(this.#sessions.get(session)?.tasks.values() ?? [])]) {
			const { through, row } = held;
			this.#let(held);
			try {
				if (row.kept !== "") {
					// Not reached since a restart: the session no longer leads to its machine, Pi itself may.
					const { machine } = row.location;
					const at = through ?? (await reachMachine(this.#things, this.#keep.value, pi, machine, ctx))?.terminals;
					await at?.close(this.#scope, row.kept);
				}
			} catch (error) {
				if (codeOf(error) !== "ENOENT") reportError(`tasks: ending ${row.name}`, error, ctx);
			}
		}
		// Cut off by the host's end: the next one finds the rows and ends the rest.
		if (this.#stopped) return;
		await this.#store.clear({ session }, ctx);
	}

	/** A machine as the server reaches it from `session` now, able to run tasks; else refused. */
	async #reach(
		session: SessionId,
		machine: MachineId,
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<MachineHost & { readonly terminals: KeptTerminals }> {
		let at: MachineHost | undefined;
		let why = "";
		try {
			at = await reachMachine(this.#things, this.#keep.value, session, machine, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			why = `: ${wordsOf(error)}`;
		}
		if (at === undefined) {
			throw invalid("args", `tasks: the machine can't be reached${why}`, {
				message: messages.message("unreachable"),
			});
		}
		if (at.terminals === undefined || at.platform !== "posix") {
			throw invalid("args", "tasks: this machine can't run background tasks (it needs pi-env, and no Windows)", {
				message: messages.message("unsupported"),
			});
		}
		return { ...at, terminals: at.terminals };
	}

	/** Runs `work` without a caller: its failure is reported, unless the host ended. */
	#background(what: string, work: Promise<void>): void {
		work.catch((error: unknown) => {
			if (!this.#stopped) reportError(`tasks: ${what}`, error, BACKGROUND_CONTEXT);
		});
	}

	/** The host's own context, for work its caller can't cut: there before anything reaches the host. */
	#own(): Ctx<PiRoamPrincipal> {
		return this.#ctx as Ctx<PiRoamPrincipal>;
	}
}

/** Runs a command in Bash where there is one, as the agents' bash tool does. */
const RUN = 'if command -v bash >/dev/null 2>&1; then exec bash -c "$1"; else exec sh -c "$1"; fi';

/** How much of a running task's output end is kept here: its last line. Logs are read from the machine. */
const RECENT_CHARS = 4096;

/** Keeps the end of what an attachment of `held` delivers. */
function recentInto(held: Held): (bytes: Uint8Array) => void {
	const decoder = new TextDecoder();
	held.recent = "";
	return (bytes) => {
		held.recent = (held.recent + decoder.decode(bytes, { stream: true })).slice(-RECENT_CHARS);
	};
}

/** Whether a kept terminal's tag (the machine's data) names this task. */
function isTagOf(tag: unknown, session: SessionId, task: TaskId): boolean {
	if (typeof tag !== "object" || tag === null) return false;
	return "session" in tag && tag.session === session && "task" in tag && tag.task === task;
}

function codeOf(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
	return typeof error.code === "string" ? error.code : undefined;
}

function wordsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function noTask(name: string) {
	return invalid("args", `tasks: this session has no task ${name}`, { message: messages.message("noTask") });
}
