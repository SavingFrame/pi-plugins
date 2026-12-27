// How a task stands, in an icon and in words, as the list and a task's own view show it.
import { CheckIcon, ErrorIcon, StopCircleIcon, useMessages, WarningIcon } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState } from "react";
import { duration } from "./duration.ts";
import { messages } from "./messages.ts";
import type { TaskRow } from "./own.ts";
import styles from "./tasks.module.css";

export type State = "running" | "stopped" | "finished" | "failed" | "lost";

export function stateOf({ run, stopped }: TaskRow): State {
	if (run.kind === "running") return "running";
	if (stopped !== undefined) return "stopped";
	if (run.exitCode === null) return "lost";
	return run.exitCode === 0 ? "finished" : "failed";
}

/** Whether a task ended in a way that wants a look. */
export function wentWrong(row: TaskRow): boolean {
	const state = stateOf(row);
	return state === "failed" || state === "lost";
}

export function StateIcon({ row }: { readonly row: TaskRow }) {
	const state = stateOf(row);
	return (
		<span aria-hidden className={styles.icon} data-state={state}>
			{state === "running" ? (
				<WorkingMark working />
			) : state === "finished" ? (
				<CheckIcon />
			) : state === "stopped" ? (
				<StopCircleIcon />
			) : state === "failed" ? (
				<ErrorIcon />
			) : (
				<WarningIcon />
			)}
		</span>
	);
}

/** "Running · 2m 3s", "Failed (exit code 1) · 8s". */
export function StateWords({ row }: { readonly row: TaskRow }) {
	const { t } = useMessages(messages);
	const state = stateOf(row);
	const now = useNow(row.run.kind === "running");
	const took = duration((row.run.kind === "ended" ? row.run.at : now) - row.startedAt);
	const word =
		row.run.kind === "ended" && state === "failed" ? t("failed", row.run.exitCode ?? 0) : t(state as "lost");
	return (
		<span className={styles.state} data-state={state}>
			{word} · {took}
		</span>
	);
}

/** The time, moving each second while `ticking`. */
function useNow(ticking: boolean): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		if (!ticking) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, [ticking]);
	return now;
}
