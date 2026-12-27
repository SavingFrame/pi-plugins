// Runs one command in a kept terminal of its machine's pi-env daemon, so it runs on while Pi restarts, and waits for
// its end. Called again for the same run after a restart, it follows the command that is already there.
import type { Ctx, PiRoamPrincipal, Reference, RegistryValue, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { placedFolder, type RemoteTerminal, type Things } from "@earendil-works/pi-roam/v1/server";
import {
	type KeptTerminals,
	type MachineHost,
	type MachineKeep,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { plainText } from "./log-text.ts";

/** Runs a command in Bash where there is one, as the agents' bash tool does. */
const RUN = 'if command -v bash >/dev/null 2>&1; then exec bash -c "$1"; else exec sh -c "$1"; fi';
const STOP_GRACE_MS = 5000;
const READ_MS = 15_000;
const TAIL_BYTES = 256 * 1024;
const TAIL_LINES = 60;
const TAIL_CHARS = 8000;
/** A machine that can't be reached is tried again this often while its command may still run. */
const AGAIN_MS = 5000;

export type Machines = {
	readonly things: Reference<typeof Things>;
	readonly keep: RegistryValue<MachineKeep>;
	/** Names this Pi's scheduler to a machine: its terminals only. */
	readonly scope: string;
};

export type Command = {
	readonly place: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: string;
	readonly command: string;
	/** Which run it is. */
	readonly tag: string;
	/** It was started before; `kept` is its terminal, `""` when that was never written down. */
	readonly resume: boolean;
	readonly kept: string;
	/** When it is ended by force. */
	readonly deadline: number;
};

/** How a command ended: `null` when the machine lost it. */
export type Ended = { readonly exitCode: number | null; readonly timedOut: boolean; readonly output: string };

type Reached = MachineHost & { readonly terminals: KeptTerminals };

/** A machine that can run commands, as the server reaches it from `place`; throws in words for a person. */
export async function reach(
	{ things, keep }: Machines,
	place: WorkspaceId,
	machine: MachineId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Reached> {
	const at = await reachMachine(things, keep.value, place, machine, ctx);
	if (at === undefined) throw new Error("The machine can't be reached.");
	if (at.terminals === undefined || at.platform !== "posix") {
		throw new Error("This machine can't run scheduled commands (it needs pi-env, and no Windows).");
	}
	return { ...at, terminals: at.terminals };
}

/** Runs `asked` to its end. Rejects when it can't start, and once `ctx` ends: the command then runs on. */
export async function runBash(
	machines: Machines,
	asked: Command,
	onKept: (kept: string) => Promise<void>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Ended> {
	const { scope } = machines;
	let at: Reached;
	let remote: RemoteTerminal | undefined;
	let kept = asked.kept;
	if (!asked.resume) {
		at = await reach(machines, asked.place, asked.machine, ctx);
		const placed = await placedFolder(at.env, asked.folder, ctx);
		if (!placed.ok) throw new Error(`It can't run in ${asked.folder}: ${placed.error.message}`);
		remote = await at.terminals.open({
			cwd: placed.value,
			argv: ["/bin/sh", "-c", RUN, "sh", asked.command],
			env: { TERM: "dumb", PAGER: "cat", GIT_PAGER: "cat" },
			cols: 200,
			rows: 50,
			keep: { scope, tag: { run: asked.tag } },
			onData: () => {},
		});
		kept = remote.kept as string;
		await onKept(kept);
	}
	for (;;) {
		ctx.abortSignal?.throwIfAborted();
		try {
			at = await reach(machines, asked.place, asked.machine, ctx);
			if (remote === undefined) {
				const listed = (await at.terminals.list(scope)).find((each) =>
					kept === "" ? isTagOf(each.tag, asked.tag) : each.id === kept,
				);
				if (listed === undefined) return { exitCode: null, timedOut: false, output: "" };
				kept = listed.id;
				remote = await at.terminals.attach({ scope, id: kept, from: listed.end, onData: () => {} });
			}
			return await follow(at, scope, kept, remote, asked.deadline, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			if (["ENOENT", "ECONNRESET"].includes(codeOf(error) ?? ""))
				return { exitCode: null, timedOut: false, output: "" };
			if (Date.now() > asked.deadline + AGAIN_MS) throw error;
			remote = undefined;
			await pause(AGAIN_MS, ctx);
		}
	}
}

/** Waits for the end of an attached command, ending it at `deadline`; its last lines, then nothing of it is kept. */
async function follow(
	at: Reached,
	scope: string,
	kept: string,
	remote: RemoteTerminal,
	deadline: number,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Ended> {
	const cut = Promise.withResolvers<never>();
	const onAbort = () => cut.reject(ctx.abortSignal?.reason);
	ctx.abortSignal?.addEventListener("abort", onAbort, { once: true });
	let timer: ReturnType<typeof setTimeout> | undefined;
	const within = (ms: number) =>
		new Promise<"late">((resolve) => {
			timer = setTimeout(() => resolve("late"), Math.max(0, ms));
		});
	try {
		let ended = await Promise.race([remote.exited, cut.promise, within(deadline - Date.now())]);
		clearTimeout(timer);
		const timedOut = ended === "late";
		if (ended === "late") {
			const pid = (await at.terminals.list(scope)).find((each) => each.id === kept)?.pid;
			for (const signal of ["TERM", "KILL"]) {
				// The command leads its terminal's process group: the signal reaches what it started too.
				if (pid !== undefined) await at.env.exec(`kill -s ${signal} -- -${pid}`, undefined, ctx);
				ended = await Promise.race([remote.exited, cut.promise, within(STOP_GRACE_MS)]);
				clearTimeout(timer);
				if (ended !== "late") break;
			}
		}
		const output = await readTail(at.terminals, scope, kept).catch(() => "");
		await at.terminals.close(scope, kept).catch(() => {});
		return { exitCode: ended === "late" ? null : ended, timedOut, output };
	} finally {
		clearTimeout(timer);
		ctx.abortSignal?.removeEventListener("abort", onAbort);
		remote.detach();
	}
}

/** The last lines a kept terminal printed, as plain text. */
async function readTail(terminals: KeptTerminals, scope: string, id: string): Promise<string> {
	const listed = (await terminals.list(scope)).find((each) => each.id === id);
	const from = Math.max(0, (listed?.end ?? 0) - TAIL_BYTES);
	const chunks: Uint8Array[] = [];
	let reached = from;
	let end = Number.POSITIVE_INFINITY;
	const whole = Promise.withResolvers<void>();
	const remote = await terminals.attach({
		scope,
		id,
		from,
		onData: (bytes, offset) => {
			chunks.push(bytes);
			reached = offset + bytes.length;
			if (reached >= end) whole.resolve();
		},
	});
	const timer = setTimeout(() => whole.reject(new Error("reading the output took too long")), READ_MS);
	try {
		end = remote.attached?.end ?? 0;
		if (reached >= end) whole.resolve();
		remote.exited.then(() => whole.resolve(), whole.reject);
		await whole.promise;
		const raw = new TextDecoder().decode(Buffer.concat(chunks));
		const text = plainText(from > 0 ? raw.slice(raw.indexOf("\n") + 1) : raw);
		return text.split("\n").slice(-TAIL_LINES).join("\n").slice(-TAIL_CHARS);
	} finally {
		clearTimeout(timer);
		remote.detach();
	}
}

/** Waits `ms`, or rejects once `ctx` ends. */
export function pause(ms: number, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	return new Promise((resolve, reject) => {
		const signal = ctx.abortSignal;
		if (signal?.aborted) return reject(signal.reason);
		const onAbort = () => {
			clearTimeout(timer);
			reject(signal?.reason);
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener("abort", onAbort);
			resolve();
		}, ms);
		signal?.addEventListener("abort", onAbort, { once: true });
	});
}

function isTagOf(tag: unknown, run: string): boolean {
	return typeof tag === "object" && tag !== null && "run" in tag && tag.run === run;
}

function codeOf(error: unknown): string | undefined {
	if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
	return typeof error.code === "string" ? error.code : undefined;
}
