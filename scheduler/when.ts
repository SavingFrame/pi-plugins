// When a schedule runs: its next time, the rules it must keep, and the same in words. For the server and the page.

import { nextCron } from "./cron.ts";
import type { Action, When } from "./own.ts";

const MINUTE_MS = 60_000;

/** The first run after `after`; `null`: none. `anchor` is what "every" counts from, so late runs don't shift it. */
export function nextRun(when: When, anchor: number, after: number): number | null {
	switch (when.kind) {
		case "once":
			return when.at > after ? when.at : null;
		case "every": {
			const period = when.minutes * MINUTE_MS;
			return anchor + (Math.floor(Math.max(0, after - anchor) / period) + 1) * period;
		}
		case "cron":
			return nextCron(when.cron, when.zone, after);
	}
}

/** Runs that cost tokens repeat at most this often. */
export const AGENT_MINUTES = 15;

/** Whether an action starts an agent, which costs tokens. */
export function usesAgent(action: Pick<Action, "kind">): boolean {
	return action.kind === "message" || action.kind === "session";
}

export type Limits = { readonly until?: number | undefined; readonly maxRuns?: number | undefined };

/** What is wrong with running `action` at `when`; `undefined`: nothing. */
export function problemOf(when: When, action: Pick<Action, "kind">, limits: Limits, now: number): string | undefined {
	let first: number | null;
	try {
		first = nextRun(when, now, now);
	} catch (error) {
		return error instanceof Error ? error.message : String(error);
	}
	if (first === null) return when.kind === "once" ? "that time has passed" : "that cron expression never comes up";
	if (limits.until !== undefined && limits.until < first) return "it ends before its first run";
	if (when.kind === "once" || !usesAgent(action)) return undefined;
	if (limits.until === undefined && limits.maxRuns === undefined) {
		return "a repeating schedule that starts an agent needs an end: `until` or `maxRuns`";
	}
	let before = first;
	// Enough to see every gap of a day, also of an uneven one.
	for (let count = 0; count < 100; count++) {
		const next = nextRun(when, now, before);
		if (next === null) break;
		if (next - before < AGENT_MINUTES * MINUTE_MS) {
			return `a schedule that starts an agent repeats at most every ${AGENT_MINUTES} minutes`;
		}
		before = next;
	}
	return undefined;
}

const UNITS = [
	[10_080, "week"],
	[1440, "day"],
	[60, "hour"],
	[1, "minute"],
] as const;

/** "Every 6 hours", "Every day at 09:00". */
export function whenWords(when: When, date: (at: number) => string): string {
	if (when.kind === "once") return `Once, ${date(when.at)}`;
	if (when.kind === "every") {
		const [size, name] = UNITS.find(([minutes]) => when.minutes % minutes === 0) ?? UNITS[3];
		const count = when.minutes / size;
		return count === 1 ? `Every ${name}` : `Every ${count} ${name}s`;
	}
	return cronWords(when.cron) ?? `Cron ${when.cron} (${when.zone})`;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The common shapes in words: daily, on weekdays, weekly. Others show as they are. */
function cronWords(cron: string): string | undefined {
	const [minute = "", hour = "", day, month, weekday = ""] = cron.trim().split(/\s+/);
	if (!/^\d+$/.test(minute) || !/^\d+$/.test(hour) || day !== "*" || month !== "*") return undefined;
	const at = `at ${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
	if (weekday === "*") return `Every day ${at}`;
	if (weekday === "1-5") return `Every weekday ${at}`;
	return /^[0-7]$/.test(weekday) ? `Every ${DAYS[Number(weekday) % 7]} ${at}` : undefined;
}
