// What is left of today, on the dashboard: each event opens in its sheet, the one going on or next with its call.
import { ErrorLine, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { CalendarEvent } from "./contract.ts";
import styles from "./dashboard.module.css";
import { dayAt, eventsOn, timesOf } from "./days.ts";
import { messages } from "./messages.ts";
import { type HeldAgenda, useEvents } from "./use-agenda.ts";

export function Today({
	agenda,
	now,
	onOpen,
}: {
	readonly agenda: HeldAgenda;
	readonly now: number;
	readonly onOpen: (event: CalendarEvent) => void;
}) {
	const { t } = useMessages(messages);
	const today = dayAt(now);
	const { events, partial, loaded, error } = useEvents(agenda, today, today);
	const colors = new Map(agenda.data.accounts.map(({ account, color }) => [account, color]));
	const all = eventsOn(today, events).filter(({ answer }) => answer !== "no");
	const left = all.filter((event) => timesOf(event).end > now);
	const next = left.find(({ allDay }) => !allDay);
	return (
		<section className={styles.panel} data-agenda-today>
			<h2 className={styles.label}>{t("today")}</h2>
			<ErrorLine text={error} />
			{partial && <p className={styles.quiet}>{t("partial")}</p>}
			{!loaded && error === undefined && left.length === 0 && <p className={styles.quiet}>{t("loading")}</p>}
			{loaded && left.length === 0 && (
				<p className={styles.quiet}>{t(all.length === 0 ? "todayClear" : "todayDone")}</p>
			)}
			<ul className={styles.list}>
				{left.map((event) => (
					<li key={`${event.account} ${event.calendar} ${event.event}`}>
						<button
							className={styles.item}
							data-color={colors.get(event.account) ?? 0}
							data-event
							onClick={() => onOpen(event)}
							type="button"
						>
							<span className={styles.quiet}>
								{event.allDay ? t("allDay") : t("span", t("clock", event.start), t("clock", event.end))}
								{event === next &&
									` · ${event.start <= now ? t("goingOn") : t("inTime", Math.ceil((event.start - now) / 60_000))}`}
							</span>
							<span>{event.title || t("untitled")}</span>
						</button>
						{event === next && event.call !== "" && (
							<a className={styles.join} href={event.call} rel="noopener noreferrer" target="_blank">
								{t("join")}
							</a>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}
