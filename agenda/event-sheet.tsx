// One event in full. Its texts are other people's: drawn as text only.
import { CalendarMonthIcon, RowList, RowSheet, useMessages, ValueRow } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import styles from "./calendar.module.css";
import type { Answer, CalendarEvent } from "./contract.ts";
import { dayAt, timesOf } from "./days.ts";
import { messages } from "./messages.ts";
import { type AgendaWords, type HeldAgenda, useCalendars } from "./use-agenda.ts";

const ANSWERS = {
	yes: "answerYes",
	maybe: "answerMaybe",
	no: "answerNo",
	none: "answerNone",
} as const satisfies Record<Answer, string>;

export function EventSheet({
	event,
	held,
	onClose,
	actions,
}: {
	readonly event: CalendarEvent;
	readonly held: HeldAgenda;
	readonly onClose: () => void;
	/** What else can be done about it, above it. */
	readonly actions?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { account, calendar } = event;
	const email = held.data.accounts.find((one) => one.account === account)?.email ?? "";
	const calendars = useCalendars() ?? [];
	const name = calendars.find((one) => one.account === account && one.calendar === calendar)?.name ?? email;
	return (
		<RowSheet Icon={CalendarMonthIcon} line={email} onClose={onClose} title={event.title || t("untitled")}>
			{() => (
				<div className={styles.sheet} data-agenda-event-sheet>
					{actions}
					<RowList>
						<ValueRow
							description={event.repeats ? t("repeats") : undefined}
							label={t("when")}
							value={whenOf(event, t)}
						/>
						{event.location !== "" && <ValueRow label={t("where")} value={event.location} />}
						{name !== email && <ValueRow label={t("calendar")} value={name} />}
					</RowList>
					<div className={styles.links}>
						{event.call !== "" && (
							<a className={styles.link} href={event.call} rel="noopener noreferrer" target="_blank">
								{t("join")}
							</a>
						)}
						{event.link !== "" && (
							<a className={styles.link} href={event.link} rel="noopener noreferrer" target="_blank">
								{t("openEvent")}
							</a>
						)}
					</div>
					{event.description !== "" && <p className={styles.description}>{event.description}</p>}
					{event.guests.length > 0 && (
						<section>
							<h3 className={styles.label}>{t("guests")}</h3>
							<ul className={styles.guests}>
								{event.guests.map((guest) => (
									<li key={guest.email}>
										<span>{guest.name || guest.email}</span>
										<span className={styles.quiet}>{t(ANSWERS[guest.answer])}</span>
									</li>
								))}
							</ul>
						</section>
					)}
				</div>
			)}
		</RowSheet>
	);
}

/** An event's time in words; an all-day one's last day is the day before its end. */
function whenOf(event: CalendarEvent, t: AgendaWords): string {
	const { start, end } = timesOf(event);
	if (event.allDay) {
		const last = Math.max(start, dayAt(end, -1));
		return last === start ? t("day", start) : t("span", t("day", start), t("day", last));
	}
	const from = `${t("day", start)}, ${t("clock", start)}`;
	return t("span", from, dayAt(start) === dayAt(end) ? t("clock", end) : `${t("day", end)}, ${t("clock", end)}`);
}
