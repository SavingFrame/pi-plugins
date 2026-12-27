// One schedule on the page. Closed: what it is, when it runs next and how the last run went. A press opens what it does
// and its runs. One that waits for approval is always open: nobody approves what they didn't see.
import { Button } from "@earendil-works/elanor-react";
import {
	ChatBubbleIcon,
	ConfirmPopover,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	PickRow,
	RowList,
	ShapesIcon,
	SmartToyIcon,
	TerminalIcon,
	useAction,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useId, useState } from "react";
import { ActionView } from "./action-view.tsx";
import { messages } from "./messages.ts";
import type { Notify, Schedule } from "./own.ts";
import { Runs, Status } from "./run-list.tsx";
import styles from "./scheduler.module.css";
import type { HeldScheduler, SchedulerWords } from "./use-scheduler.ts";
import { usesAgent, whenWords } from "./when.ts";

const ICONS = { bash: TerminalIcon, plugin: ShapesIcon, message: ChatBubbleIcon, session: SmartToyIcon } as const;

const NOTIFY = [
	{ value: "never", label: "notifyNever" },
	{ value: "failure", label: "notifyFailure" },
	{ value: "always", label: "notifyAlways" },
] as const satisfies readonly { value: Notify; label: string }[];

export function ScheduleCard({
	held,
	row,
	now,
	replaced,
}: {
	readonly held: HeldScheduler;
	readonly row: Schedule;
	readonly now: number;
	/** The title of the schedule it would take the place of. */
	readonly replaced: string | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const links = useLinks();
	const details = useId();
	const [opened, setOpened] = useState(false);
	const { schedule, state, last } = row;
	const proposed = state === "proposed";
	const open = opened || proposed;
	const { plain } = held;
	const Icon = ICONS[row.action.kind];
	const act = (what: "approve" | "pause" | "resume" | "runNow" | "remove") => () =>
		action.run((ctx) => plain[what]({ schedule }, ctx));
	const toggle = () => {
		setOpened(!opened);
		// Looked at: its failure leaves the title bar's count.
		if (row.unseen > 0) action.run((ctx) => plain.seen({ schedule }, ctx));
	};
	const title = <span className={styles.title}>{row.title}</span>;
	const limits = limitsOf(row, t);
	return (
		<article className={styles.card} data-schedule={schedule} data-state={state}>
			<div className={styles.top}>
				<span aria-hidden className={styles.kind}>
					<Icon />
				</span>
				<div className={styles.about}>
					<h3 className={styles.name}>
						{proposed ? (
							title
						) : (
							// It covers the card's head, so a press anywhere there opens it.
							<button
								aria-controls={details}
								aria-expanded={opened}
								className={styles.toggle}
								onClick={toggle}
								type="button"
							>
								{title}
								{opened ? <ExpandLessIcon /> : <ExpandMoreIcon />}
							</button>
						)}
					</h3>
					<p className={styles.when}>
						{timeOf(row, t)}
						{row.nextAt !== null && state === "active" && (
							<span className={styles.next} title={t("date", row.nextAt)}>
								{t("next", row.nextAt - now)}
							</span>
						)}
					</p>
					{!proposed && (
						<p className={styles.last}>
							{last.run === 0 ? (
								t("neverRan")
							) : (
								<>
									<Status status={last.status} />
									<span title={t("date", last.at)}>{t("ago", now - last.at)}</span>
									{last.summary !== "" && <span className={styles.summary}>{last.summary}</span>}
								</>
							)}
						</p>
					)}
				</div>
				{!proposed && (
					<div className={styles.actions}>
						{last.status !== "running" && (
							<Button hierarchy="secondary" onClick={act("runNow")} pending={action.pending}>
								{t("runNow")}
							</Button>
						)}
						{(state === "active" || state === "paused") && (
							<Button
								hierarchy="tertiary"
								onClick={act(state === "active" ? "pause" : "resume")}
								pending={action.pending}
							>
								{t(state === "active" ? "pause" : "resume")}
							</Button>
						)}
					</div>
				)}
			</div>
			{row.reason !== "" && <p className={styles.problem}>{row.reason}</p>}
			<ErrorLine text={action.error} />
			{open && (
				<div className={styles.details} id={details}>
					<section className={styles.part}>
						<h4 className={styles.label}>{t("what")}</h4>
						<p className={styles.text}>{row.explanation}</p>
						<ActionView action={row.action} />
						<p className={styles.quiet}>
							{[usesAgent(row.action) ? t("usesTokens") : t("noTokens"), ...limits].join(" · ")}
						</p>
						<RowList>
							<PickRow<Notify>
								data={{ "data-notify": "" }}
								description={t("notifyWhat")}
								label={t("notify")}
								onPick={(notify) => action.run((ctx) => plain.setNotify({ schedule, notify }, ctx))}
								options={NOTIFY.map(({ value, label }) => ({ value, label: t(label) }))}
								presentation="dropdown"
								value={row.notify ?? "never"}
							/>
						</RowList>
					</section>
					{!proposed && (
						<section className={styles.part}>
							<h4 className={styles.label}>{t("runs")}</h4>
							{last.run === 0 ? <p className={styles.quiet}>{t("noRuns")}</p> : <Runs held={held} row={row} />}
						</section>
					)}
					<footer className={styles.foot}>
						{proposed && (
							<>
								<p className={styles.quiet}>
									{replaced !== undefined && `${t("replaces", replaced)} `}
									{t("yourRights")}
								</p>
								<Button onClick={act("approve")} pending={action.pending}>
									{t("approve")}
								</Button>
								<Button hierarchy="secondary" onClick={act("remove")} pending={action.pending}>
									{t("decline")}
								</Button>
							</>
						)}
						<Button hierarchy="tertiary" onClick={() => links.open({ kind: "workspace", workspace: row.from })}>
							{t("openSource")}
						</Button>
						{!proposed && (
							<ConfirmPopover
								act={t("remove")}
								onConfirm={async (ctx) => {
									await plain.remove({ schedule }, ctx);
								}}
								text={t("removeWhat")}
								title={t("removeAsk", row.title)}
								trigger={
									<Button className={styles.end} hierarchy="tertiary" semantic="negative">
										{t("remove")}
									</Button>
								}
							/>
						)}
					</footer>
				</div>
			)}
		</article>
	);
}

/** When it runs, with its time zone where that isn't the reader's. */
function timeOf({ when }: Schedule, t: SchedulerWords): string {
	const words = whenWords(when, (at) => t("date", at));
	const elsewhere = when.kind === "cron" && when.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone;
	return elsewhere && !words.includes(when.zone) ? `${words} (${when.zone})` : words;
}

function limitsOf({ until, maxRuns, retryMinutes }: Schedule, t: SchedulerWords): string[] {
	return [
		maxRuns !== undefined && t("maxRuns", maxRuns),
		until !== undefined && t("until", until),
		retryMinutes !== undefined && t("retry", retryMinutes),
	].filter((each) => each !== false);
}
