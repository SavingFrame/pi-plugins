// The Scheduler page: what waits for approval, what runs and when next, what is paused and what is done. A schedule is
// a card (schedule-card.tsx) that opens to what it does and how its runs went.
import { Heading, Text } from "@earendil-works/elanor-react";
import { CalendarMonthIcon, ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { State } from "./own.ts";
import { ScheduleCard } from "./schedule-card.tsx";
import styles from "./scheduler.module.css";
import { type HeldScheduler, useNow, useOwner, useScheduler } from "./use-scheduler.ts";

export function SchedulerPage() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useScheduler();
	return (
		<div className={styles.scroll}>
			<div className={styles.page}>
				{owner && hold.kind === "ready" ? (
					<Schedules held={hold.held} />
				) : (
					<>
						<Heading level={1} size={2}>
							{t("title")}
						</Heading>
						{!owner ? (
							<Text>{t("ownersOnly")}</Text>
						) : hold.kind === "failed" ? (
							<ErrorLine text={hold.error} />
						) : (
							<Text>{t("loading")}</Text>
						)}
					</>
				)}
			</div>
		</div>
	);
}

const GROUPS = [
	{ state: "proposed", title: "proposed" },
	{ state: "active", title: "current" },
	{ state: "paused", title: "pausedGroup" },
	{ state: "done", title: "done" },
] as const satisfies readonly { state: State; title: string }[];

function Schedules({ held }: { readonly held: HeldScheduler }) {
	const { t } = useMessages(messages);
	const now = useNow();
	const { rows } = held.data.schedules;
	const of = (state: State) => rows.filter((row) => row.state === state);
	// Soonest first: what comes next is what people look for.
	const active = of("active").toSorted((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0));
	const next = active[0];
	const facts = [
		t("counts", active.length, of("paused").length),
		next !== undefined && next.nextAt !== null && t("upNext", next.title, next.nextAt - now),
	].filter(Boolean);
	return (
		<>
			<header className={styles.head}>
				<Heading level={1} size={2}>
					{t("title")}
				</Heading>
				{facts.length > 0 && <p className={styles.quiet}>{facts.join(" · ")}</p>}
			</header>
			{rows.length === 0 && (
				<div className={styles.empty}>
					<CalendarMonthIcon />
					<Heading level={2} size={5}>
						{t("emptyTitle")}
					</Heading>
					<p className={styles.quiet}>{t("empty")}</p>
				</div>
			)}
			{GROUPS.map(({ state, title }) => {
				const shown = state === "active" ? active : of(state);
				return (
					shown.length > 0 && (
						<section className={styles.group} key={state}>
							<h2 className={styles.label}>{t(title)}</h2>
							{shown.map((row) => (
								<ScheduleCard
									held={held}
									key={row.schedule}
									now={now}
									replaced={rows.find(({ schedule }) => schedule === row.replaces)?.title}
									row={row}
								/>
							))}
						</section>
					)
				);
			})}
		</>
	);
}
