// The tasks' chip above a session's composer, beside the subagents' one, and its list in a popover.
//
// Pi has no slot in that row (only a whole replacement of the subagents' bar, which would mean a copy of it here), so
// the chip is drawn into the row's element (`useDockPlace`). Should a Pi update change the row, the chip is not drawn;
// the subagents' bar and the Background tasks pane are not affected.
import { Chip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Popover, useMessages, usePopup } from "@earendil-works/pi-roam/v1/web";
import { type SideCommandsProps, WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { TaskId } from "./contract.ts";
import { messages } from "./messages.ts";
import { TaskList } from "./task-list.tsx";
import { wentWrong } from "./task-state.tsx";
import styles from "./tasks.module.css";
import { type HeldTasks, useTasks } from "./use-tasks.ts";

/** Mounted while a view with a side area shows the session: `open` opens the pane there. */
export function TasksDock({ session, open }: SideCommandsProps<TaskId | undefined>) {
	const hold = useTasks(session);
	const held = hold.kind === "ready" && hold.held.data.tasks.rows.length > 0 ? hold.held : undefined;
	const place = useDockPlace(session, held !== undefined);
	if (held === undefined || place === undefined) return null;
	return createPortal(<TasksChip held={held} open={open} />, place);
}

function TasksChip({ held, open }: { readonly held: HeldTasks; readonly open: (task: TaskId | undefined) => void }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const focus = useRef<HTMLDivElement>(null);
	// Once a press opened the pane, the focus is the pane's, not the chip's again.
	const toPane = useRef(false);
	const show = (task: TaskId | undefined) => {
		toPane.current = true;
		popup.onOpenChange(false);
		open(task);
	};
	const { rows } = held.data.tasks;
	const running = rows.filter(({ run }) => run.kind === "running");
	const failed = rows.filter(wentWrong).length;
	// One task goes by its name, unless a failed count beside it would read as its own.
	const only = rows.length === 1 ? rows[0] : running.length === 1 && failed === 0 ? running[0] : undefined;
	const count = running.length > 0 ? t("runningCount", running.length) : t("allCount", rows.length);
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<Chip.Root
						className={styles.chip}
						data-tasks-chip={running.length > 0 ? "running" : "resting"}
						render={<button type="button" />}
						variant="soft"
					/>
				}
			>
				<Chip.Icon>
					<WorkingMark working={running.length > 0} />
				</Chip.Icon>
				<Chip.Label>
					{only === undefined ? `${t("tasks")} · ${count}` : only.name}
					{failed > 0 && (
						<span className={styles.failed}>
							{" "}
							· {only === undefined ? t("failedCount", failed) : t("failedOne")}
						</span>
					)}
				</Chip.Label>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="start" side="top" sideOffset={8}>
					<Popover.Popup
						className={styles.popover}
						finalFocus={() => {
							const back = !toPane.current;
							toPane.current = false;
							return back;
						}}
						initialFocus={focus}
						ref={focus}
					>
						<Popover.Title className={styles.popoverTitle}>{t("title")}</Popover.Title>
						<TaskList held={held} onOpen={show} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/**
 * An element of the chip's own in the row above session `session`'s composer: at the end of the subagents' bar while
 * it shows, else where it would. Followed while `wanted`, as the row comes with the conversation and the bar with the
 * first subagent.
 */
function useDockPlace(session: SessionId, wanted: boolean): HTMLElement | undefined {
	const [place, setPlace] = useState<HTMLElement>();
	useLayoutEffect(() => {
		if (!wanted) return;
		const own = document.createElement("div");
		own.dataset.tasksDock = "";
		own.className = styles.dock ?? "";
		const settle = () => {
			const frame = document.querySelector(`[data-coding-session="${CSS.escape(session)}"]`);
			const bar = frame?.querySelector("[data-subagents-bar]:not([data-tasks-dock])");
			const row = frame?.querySelector("[data-main-foot] > div:first-child:has(+ [data-composer])");
			const home = bar ?? row?.firstElementChild ?? undefined;
			if (home === undefined) {
				own.remove();
				return;
			}
			if (own.parentElement === home) return;
			// Alone in the row it stands for the bar: the row's own styles show it by this mark.
			if (home === bar) own.removeAttribute("data-subagents-bar");
			else own.setAttribute("data-subagents-bar", "");
			home.append(own);
		};
		settle();
		setPlace(own);
		const observer = new MutationObserver(settle);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			own.remove();
			setPlace(undefined);
		};
	}, [session, wanted]);
	return place;
}
