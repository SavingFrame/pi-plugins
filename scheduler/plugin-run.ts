// Plugin actions: calls the methods other plugins' items declare in their contracts, as the person who approved the
// schedule, and reads the items' state. Nothing here knows any plugin: the kinds come from the server's registry.
import {
	type Contract,
	type Ctx,
	type Host,
	memberNames,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { Action, Step } from "./own.ts";
import { countOf, judge, ruleWords } from "./rules.ts";

/** The kinds the server has, as `ThingKinds` holds them. */
export type Kinds = ReadonlyMap<
	string,
	{ readonly value: { readonly served: readonly { readonly contract: Contract; readonly fingerprint: string }[] } }
>;

/** The contract of kind `kind` now, with what tells whether it changed; `undefined`: no plugin serves it. */
export function contractOf(kinds: Kinds, kind: string): { contract: Contract; fingerprint: string } | undefined {
	return kinds.get(kind)?.value.served.at(-1);
}

/** What can be called and read on items of a contract. */
export function membersOf(contract: Contract): {
	readonly methods: readonly string[];
	readonly state: readonly string[];
} {
	const { methods, state } = memberNames(contract);
	return { methods, state };
}

/** An item as held here: every kind's members by name. */
type AnyItem = Record<string, unknown> & { release(): void };

/** The schedule's item is not what it was when it was approved: it must be looked at again. */
export class ItemChanged extends Error {}

/** A method may take this long. */
const CALL_MS = 10 * 60_000;
const POLL_MS = 1000;
const OUTPUT_CHARS = 8000;

/** Uses item `thing` as `principal`: through its kind's own contract, so its plugin admits or refuses. */
export function withItem<T>(
	host: Host<PiRoamPrincipal>,
	contract: Contract,
	{ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId },
	principal: PiRoamPrincipal,
	use: (item: AnyItem, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<T> {
	return host.root(
		async (as) => {
			// Every kind's params are `workspace` and `thing`; the types only know that of a kind named here.
			const item = (await as.get(contract, { workspace, thing } as never)) as unknown as AnyItem;
			try {
				return await use(item, as);
			} finally {
				item.release();
			}
		},
		ctx,
		{ principal },
	);
}

/** State `name` of `item` now. */
export async function stateOf(item: AnyItem, name: string, ctx: Ctx<PiRoamPrincipal>): Promise<unknown> {
	const member = item[name] as { watch(ctx: Ctx): Promise<{ value: unknown; stop(): unknown }> } | undefined;
	if (member === undefined) throw new Error(`"${name}" can't be read here.`);
	// A list has its value only while followed: one look, then let go.
	const look = await member.watch(ctx);
	const { value } = look;
	await look.stop();
	return value;
}

/** Runs `steps` in order, then judges what they read. Rejects at the first step that fails. */
export async function runSteps(
	host: Host<PiRoamPrincipal>,
	kinds: () => Kinds,
	{ steps, failIf, summary }: Extract<Action, { kind: "plugin" }>,
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly failed: boolean; readonly summary: string; readonly output: string }> {
	for (const step of steps) {
		const now = contractOf(kinds(), step.item);
		if (now === undefined) throw new Error(`The plugin of "${step.name}" isn't running.`);
		if (now.fingerprint !== step.fingerprint) {
			throw new ItemChanged(`The plugin of "${step.name}" changed. Ask an agent to check this schedule again.`);
		}
	}
	const reads: Record<string, unknown> = {};
	for (const step of steps) {
		const { contract } = contractOf(kinds(), step.item) as { contract: Contract };
		await withItem(host, contract, step, principal, (item, as) => oneStep(item, step, reads, as), ctx);
	}
	const said = judge(reads, failIf, summary);
	const output = Object.keys(reads).length === 0 ? "" : JSON.stringify(reads, null, 1);
	return { ...said, output: output.length > OUTPUT_CHARS ? `${output.slice(0, OUTPUT_CHARS)}\n…` : output };
}

async function oneStep(
	item: AnyItem,
	step: Step,
	reads: Record<string, unknown>,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (step.kind === "read") {
		reads[step.as ?? step.state] = await stateOf(item, step.state, ctx);
		return;
	}
	if (step.kind === "call") {
		const call = item[step.method];
		if (typeof call !== "function") throw new Error(`"${step.method}" may not be called on "${step.name}".`);
		const limited = withAbortSignal(
			AbortSignal.any([AbortSignal.timeout(CALL_MS), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]),
			ctx,
		);
		await (step.args === undefined ? call.call(item, limited) : call.call(item, JSON.parse(step.args), limited));
		return;
	}
	const [state = "", ...rest] = step.until.path;
	const end = Date.now() + step.seconds * 1000;
	while (countOf(await stateOf(item, state, ctx), { ...step.until, path: rest }) === 0) {
		if (Date.now() > end) throw new Error(`"${step.name}" wasn't done in time: waited for ${ruleWords(step.until)}.`);
		await new Promise((resolve) => setTimeout(resolve, POLL_MS));
		ctx.abortSignal?.throwIfAborted();
	}
}
