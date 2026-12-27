// What the title bar and the page share: the owner's hold of the limits, how full a limit is in a word, and the time.
import type { MessagesOf, Translator } from "@earendil-works/pi-roam/v1";
import { type Hold, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type Account, ClaudeLimits, type Limit, type Usage } from "./contract.ts";
import type { messages } from "./messages.ts";

const READ = ["accounts", "reading"] as const;

/** The plugin's texts in the reader's language. */
export type LimitsWords = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

/** What an account is called: its folder's name as a name ("Work"), the usual one "Personal". */
export function accountName({ name }: Account, t: LimitsWords): string {
	return name === "" ? t("usualAccount") : name.charAt(0).toUpperCase() + name.slice(1);
}

/** Whether the person signed in is an owner: nobody else may hold the limits. */
export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** The limits, for an owner; loading for anyone else (nothing asked). */
export function useLimits(): Hold<typeof ClaudeLimits, typeof READ> {
	return useHeld(ClaudeLimits, useOwner() ? {} : undefined, READ);
}

/** How full a limit is, by the marks Claude gives. */
export type Level = "fine" | "close" | "critical" | "reached";

export function levelOf(limit: Limit, usage: Usage): Level {
	if (limit.percent >= 100) return "reached";
	if (limit.percent >= usage.criticalFrom) return "critical";
	return limit.percent >= usage.warnFrom ? "close" : "fine";
}

/** Elanor's word for a level. */
export const SEMANTIC = { fine: "neutral", close: "warning", critical: "negative", reached: "negative" } as const;

/** Numbers older than this are called out of date: three reads missed. */
const STALE_MS = 15 * 60_000;

export function isStale(usage: Usage, now: number): boolean {
	return now - usage.readAt > STALE_MS;
}

/** The time now, moving every `TICK_MS`: the countdowns show minutes. */
export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), TICK_MS);
		return () => clearInterval(timer);
	}, []);
	return now;
}

const TICK_MS = 15_000;
