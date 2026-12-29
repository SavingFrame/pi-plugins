// The Background tasks pane: the session's tasks, and one task's output once it is opened.
import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { ArrowBackIcon, ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef } from "react";
import type { TaskId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TaskRow } from "./own.ts";
import { TaskCommand } from "./task-command.tsx";
import { TaskList } from "./task-list.tsx";
import { StateIcon, StateWords } from "./task-state.tsx";
import styles from "./tasks.module.css";
import { type HeldTasks, useRead, useTasks } from "./use-tasks.ts";

export function TasksPaneView({ session, route }: SidePartProps<TaskId | undefined>) {
	const { t } = useMessages(messages);
	const hold = useTasks(session);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "unavailable":
			return <ErrorLine text={hold.why ?? t("noTask")} />;
		case "ready": {
			const { held } = hold;
			const { rows } = held.data.tasks;
			const shown = rows.find(({ task }) => task === route.value);
			return (
				<section className={styles.pane} data-tasks-pane="">
					{shown !== undefined ? (
						<TaskOutput held={held} key={shown.task} onBack={() => route.go(undefined)} row={shown} />
					) : rows.length === 0 ? (
						<Text className={styles.empty}>{t("empty")}</Text>
					) : (
						<TaskList held={held} onOpen={(task) => route.go(task)} />
					)}
				</section>
			);
		}
	}
}

/** One task: its state, its command, and its output, the newest lines in view unless the person scrolled up. */
function TaskOutput({
	held,
	row,
	onBack,
}: {
	readonly held: HeldTasks;
	readonly row: TaskRow;
	readonly onBack: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { task } = row;
	const running = row.run.kind === "running";
	const { value: logs, error } = useRead((ctx) => held.plain.logs({ task, lines: 500 }, ctx), task, running);
	const output = useRef<HTMLPreElement>(null);
	const atEnd = useRef(true);
	const text = logs?.output;
	useLayoutEffect(() => {
		const element = output.current;
		if (text !== undefined && element !== null && atEnd.current) element.scrollTop = element.scrollHeight;
	}, [text]);
	return (
		<>
			<header className={styles.head}>
				<IconButton aria-label={t("back")} hierarchy="tertiary" onClick={onBack} title={t("back")}>
					<ArrowBackIcon />
				</IconButton>
				<StateIcon row={row} />
				<span className={styles.name}>{row.name}</span>
				<StateWords row={row} />
				{running && (
					<Button
						density="compact"
						hierarchy="secondary"
						onClick={() => action.run((ctx) => held.plain.stop({ task }, ctx))}
						pending={action.pending}
					>
						{t("stop")}
					</Button>
				)}
			</header>
			<TaskCommand command={row.command} />
			<ErrorLine text={action.error ?? error} />
			{logs?.expired === true && <Text className={styles.state}>{t("expired")}</Text>}
			<pre
				className={styles.output}
				data-task-output={row.number}
				onScroll={({ currentTarget: at }) => {
					atEnd.current = at.scrollHeight - at.scrollTop - at.clientHeight < 24;
				}}
				ref={output}
			>
				{text === "" ? t("noOutput") : (text ?? (error === undefined && t("loading")))}
			</pre>
		</>
	);
}
