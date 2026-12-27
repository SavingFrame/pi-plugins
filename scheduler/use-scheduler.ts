// What the page and the title bar share: the owner's hold of the schedules, and a schedule's runs.
import { BACKGROUND_CONTEXT, type MessagesOf, type Translator, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type Held, type Hold, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import type { ScheduleId } from "./contract.ts";
import type { messages } from "./messages.ts";
import { type Run, Scheduler } from "./own.ts";

const READ = ["schedules"] as const;

/** The plugin's texts in the reader's language. */
export type SchedulerWords = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

export type HeldScheduler = Held<typeof Scheduler, typeof READ>;

export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** The schedules, for an owner; loading for anyone else (nothing asked). */
export function useScheduler(): Hold<typeof Scheduler, typeof READ> {
	return useHeld(Scheduler, useOwner() ? {} : undefined, READ);
}

/** A schedule's runs, the newest first, read again at each change of `key`. */
export function useRuns(held: HeldScheduler, schedule: ScheduleId, key: string) {
	const { plain } = held;
	const [runs, setRuns] = useState<readonly Run[]>();
	const [error, setError] = useState<string>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` says when to read anew.
	useEffect(() => {
		const ended = new AbortController();
		plain.runs({ schedule }, withAbortSignal(ended.signal, BACKGROUND_CONTEXT)).then(
			(found) => {
				if (ended.signal.aborted) return;
				setRuns(found);
				setError(undefined);
			},
			(failure: unknown) => {
				if (!ended.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
			},
		);
		return () => ended.abort();
	}, [schedule, key]);
	return { runs, error };
}

/** The time now, moving twice a minute: the page counts in minutes. */
export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}
