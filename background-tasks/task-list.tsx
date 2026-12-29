// The session's tasks as a list, in the pane and in the popover above the composer: each task's state, how long it
// took and the last line it printed. A press opens its output.
import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	StopCircleIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import type { TaskId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TaskRow } from "./own.ts";
import { StateIcon, StateWords } from "./task-state.tsx";
import styles from "./tasks.module.css";
import { type HeldTasks, useRead } from "./use-tasks.ts";

export function TaskList({ held, onOpen }: { readonly held: HeldTasks; readonly onOpen: (task: TaskId) => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { rows } = held.data.tasks;
	const running = rows.filter(({ run }) => run.kind === "running").reverse();
	const ended = rows.filter(({ run }) => run.kind === "ended").reverse();
	const { value: lines } = useRead(
		(ctx) => held.plain.lastLines({}, ctx),
		rows.map(({ task, run }) => `${task}:${run.kind}`).join(),
		running.length > 0,
	);
	const list = useRef<HTMLDivElement>(null);
	const acted = useRef<TaskRow>(undefined);
	const order = [...running, ...ended];
	const next = useRef<TaskId>(undefined);
	// A row that was stopped moves, one that was removed goes, and the focus with it: put it back on the stopped row, or
	// on the act of the row after the removed one. Not when the person moved it on.
	useEffect(() => {
		const was = acted.current;
		if (was === undefined || action.pending) return;
		const row = rows.find(({ task }) => task === was.task);
		if (action.error === undefined && row !== undefined && row.run.kind === was.run.kind) return;
		acted.current = undefined;
		const at = document.activeElement;
		if (action.error !== undefined || (at !== null && !at.contains(list.current))) return;
		const target = rows.find(({ task }) => task === (row === undefined ? next.current : row.task));
		const buttons = list.current?.querySelectorAll<HTMLElement>(`[data-task="${target?.number}"] > button`);
		buttons?.[row === undefined ? buttons.length - 1 : 0]?.focus();
	}, [rows, action.pending, action.error]);
	const lineOf = (task: TaskId) => lines?.find((each) => each.task === task)?.line;
	const item = (row: TaskRow) => (
		<TaskItem
			key={row.task}
			line={lineOf(row.task)}
			onAct={() => {
				const at = order.indexOf(row);
				acted.current = row;
				next.current = (order[at + 1] ?? order[at - 1])?.task;
				action.run((ctx) =>
					row.run.kind === "running"
						? held.plain.stop({ task: row.task }, ctx)
						: held.plain.remove({ task: row.task }, ctx),
				);
			}}
			onOpen={onOpen}
			pending={action.pending}
			row={row}
		/>
	);
	return (
		<div className={styles.list} data-tasks-list="" ref={list}>
			<ErrorLine text={action.error} />
			{running.length > 0 && <ul className={styles.rows}>{running.map(item)}</ul>}
			{ended.length > 0 && (
				<>
					<div className={styles.groupHead}>
						<span>{t("ended")}</span>
						<ConfirmPopover
							act={t("clear")}
							onConfirm={async (ctx) => {
								for (const { task } of ended) await held.plain.remove({ task }, ctx);
							}}
							text={t("clearWhat")}
							title={t("clearAsk", ended.length)}
							trigger={
								<Button density="compact" disabled={action.pending} hierarchy="tertiary">
									{t("clear")}
								</Button>
							}
						/>
					</div>
					<ul className={styles.rows}>{ended.map(item)}</ul>
				</>
			)}
		</div>
	);
}

function TaskItem({
	row,
	line,
	onOpen,
	onAct,
	pending,
}: {
	readonly row: TaskRow;
	readonly line: string | undefined;
	readonly onOpen: (task: TaskId) => void;
	readonly onAct: () => void;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const act = row.run.kind === "running" ? t("stopOne", row.name) : t("removeOne", row.name);
	return (
		<li className={styles.row} data-task={row.number}>
			<button className={styles.open} onClick={() => onOpen(row.task)} title={row.command} type="button">
				<StateIcon row={row} />
				<span className={styles.name}>{row.name}</span>
				<StateWords row={row} />
				<span className={styles.line}>{line === undefined || line === "" ? row.command : line}</span>
			</button>
			<IconButton aria-label={act} disabled={pending} hierarchy="tertiary" onClick={onAct} title={act}>
				{row.run.kind === "running" ? <StopCircleIcon /> : <DeleteIcon />}
			</IconButton>
		</li>
	);
}
