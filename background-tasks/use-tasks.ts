// What the page's parts share: the session's tasks, and values read again while something runs.
import { BACKGROUND_CONTEXT, type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type Held, type Hold, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { Tasks } from "./own.ts";

const READ = ["tasks"] as const;

export type HeldTasks = Held<typeof Tasks, typeof READ>;

export function useTasks(session: SessionId): Hold<typeof Tasks, typeof READ> {
	return useHeld(Tasks, { session }, READ);
}

/** How often output is read again while a task runs. */
const READ_AGAIN_MS = 2000;

/** What `read` answers: now, at each change of `key`, and every two seconds while `live`. */
export function useRead<T>(read: (ctx: Context) => Promise<T>, key: string, live: boolean) {
	const [value, setValue] = useState<T>();
	const [error, setError] = useState<string>();
	const latest = useRef(read);
	latest.current = read;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` says when to read anew.
	useEffect(() => {
		const ended = new AbortController();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const again = async () => {
			try {
				const next = await latest.current(withAbortSignal(ended.signal, BACKGROUND_CONTEXT));
				if (ended.signal.aborted) return;
				setValue(next);
				setError(undefined);
			} catch (failure) {
				if (ended.signal.aborted) return;
				setError(failure instanceof Error ? failure.message : String(failure));
			}
			if (live) timer = setTimeout(again, READ_AGAIN_MS);
		};
		void again();
		return () => {
			ended.abort();
			clearTimeout(timer);
		};
	}, [key, live]);
	return { value, error };
}
