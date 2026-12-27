// The limits kept on the server: one reader for the whole Pi, reading every account each few minutes and at once when
// asked, and the owners' object over it. The numbers live in memory only: a restart reads them again.
import {
	arr,
	bool,
	type Context,
	epochNow,
	type FacetHost,
	method,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import type { AccountFolder } from "./accounts.ts";
import type { Asked } from "./claude-cli.ts";
import { Account, ClaudeLimits } from "./contract.ts";
import { claudeLimitsPlugin } from "./plugin.ts";
import { usageOf } from "./usage.ts";

/** Where the limits come from: the accounts there are now, and one account's usage. */
export type LimitsSource = {
	readonly accounts: () => Promise<readonly AccountFolder[]>;
	readonly ask: (configDir: string | undefined, signal: AbortSignal) => Promise<Asked>;
};

/** How often the usage is read. */
const EVERY_MS = 5 * 60_000;

/** How long after a limit's reset it is read again. */
const AFTER_RESET_MS = 5_000;

/** The one reader (see the file's head). */
const Reader = claudeLimitsPlugin.local("reader", {
	version: 1,
	params: {},
	members: { accounts: arr(Account), reading: bool(), refresh: method() },
});

/** Serves the reader and `ClaudeLimits` on `host`, reading from `source`. */
export function serveLimits(host: FacetHost<PiRoamPrincipal>, source: LimitsSource): void {
	host.serve(Reader, (_params, self) => {
		const accounts = self.writable<Account[]>([]);
		const reading = self.writable(false);
		const ended = new AbortController();
		let running: Promise<void> | undefined;
		let timer: NodeJS.Timeout | undefined;

		/** Account `folder` read now: its new numbers, or the ones before with what went wrong. */
		const readOne = async ({ id, name, configDir }: AccountFolder, ctx: Context): Promise<Account> => {
			const asked = await source.ask(configDir, ended.signal);
			const found = asked.kind === "answer" ? usageOf(asked.answer, Date.now()) : asked.kind;
			if (typeof found !== "string") return { id, name, usage: found, problem: null };
			if (found === "failed" && !ended.signal.aborted) {
				const why = asked.kind === "failed" ? asked.why : "an answer without limits";
				reportError(`claude-limits: the usage of ${id} could not be read`, why, ctx);
			}
			const usage = accounts.value.find((account) => account.id === id)?.usage ?? null;
			return { id, name, usage, problem: found };
		};
		const readAll = async (ctx: Context): Promise<void> => {
			clearTimeout(timer);
			reading.set(true);
			try {
				const folders = await source.accounts();
				const read = await Promise.all(folders.map((folder) => readOne(folder, ctx)));
				if (!ended.signal.aborted) accounts.set(read);
			} catch (error) {
				reportError("claude-limits: the accounts could not be listed", error, ctx);
			}
			if (ended.signal.aborted) return;
			reading.set(false);
			timer = setTimeout(() => void refresh(ctx), nextRead(accounts.value, epochNow()));
		};
		const refresh = (ctx: Context): Promise<void> => {
			running ??= readAll(ctx).finally(() => {
				running = undefined;
			});
			return running;
		};
		/** The object's own context: a read outlives the call that asked for it. */
		const live = Promise.withResolvers<Context>();
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			void refresh(ctx);
			await untilAborted(ctx).finally(() => {
				ended.abort();
				clearTimeout(timer);
			});
		});
		return {
			accounts: self.derive([accounts], ([value]) => value),
			reading: self.derive([reading], ([value]) => value),
			refresh: async () => {
				await refresh(await live.promise);
				return null;
			},
		};
	});
	host.serve(
		ClaudeLimits,
		(_params, _principal, _admitted, self) => {
			const reader = self.get(Reader, {});
			return { accounts: reader.accounts, reading: reader.reading, refresh: (ctx) => reader.refresh(ctx) };
		},
		{ admit: admitOwner },
	);
}

/** How long to wait at `now` for the next read: the usual time, or less when any account's limit resets before. */
export function nextRead(accounts: readonly Account[], now: number): number {
	const resets = accounts.flatMap(({ usage }) =>
		(usage?.limits ?? []).flatMap(({ resetsAt }) =>
			resetsAt !== null && resetsAt > now ? [resetsAt - now + AFTER_RESET_MS] : [],
		),
	);
	return Math.min(EVERY_MS, ...resets);
}
