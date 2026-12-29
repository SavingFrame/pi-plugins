// The three ways the events are drawn: the month's grid, the week's hours and the list.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import styles from "./calendar.module.css";
import type { CalendarEvent } from "./contract.ts";
import { dayAt, eventsOn, place, timesOf } from "./days.ts";
import { messages } from "./messages.ts";

export type ViewProps = {
	readonly days: readonly number[];
	readonly events: readonly CalendarEvent[];
	readonly now: number;
	readonly colorOf: (event: CalendarEvent) => number;
	readonly onOpen: (event: CalendarEvent) => void;
};

/** Events a day of the month shows before "+3". */
const MONTH_EVENTS = 3;
const HOURS = Array.from({ length: 24 }, (_none, hour) => hour);
/** The hour the week opens at. */
const MORNING = 7;

const keyOf = ({ account, calendar, event }: CalendarEvent) => `${account} ${calendar} ${event}`;

/** An event as a button in its account's color; `start` leaves its time out where the place says it. */
function EventButton({
	event,
	colorOf,
	onOpen,
	now,
	time,
	className,
	style,
}: Pick<ViewProps, "colorOf" | "onOpen" | "now"> & {
	readonly event: CalendarEvent;
	readonly time?: string;
	readonly className: string | undefined;
	readonly style?: React.CSSProperties;
}) {
	const { t } = useMessages(messages);
	return (
		<button
			className={`${styles.event} ${className}`}
			data-agenda-event={event.event}
			data-answer={event.answer}
			data-color={colorOf(event)}
			data-past={timesOf(event).end <= now ? "" : undefined}
			data-solid={event.allDay ? "" : undefined}
			data-tentative={event.tentative || event.answer === "maybe" ? "" : undefined}
			onClick={() => onOpen(event)}
			style={style}
			type="button"
		>
			{time !== undefined && <span className={styles.time}>{time}</span>}
			<span className={styles.name}>{event.title || t("untitled")}</span>
		</button>
	);
}

export function MonthView({
	days,
	events,
	now,
	month,
	onDay,
	...rest
}: ViewProps & { readonly month: number; readonly onDay: (day: number) => void }) {
	const { t } = useMessages(messages);
	const today = dayAt(now);
	return (
		<div className={styles.month}>
			{days.slice(0, 7).map((day) => (
				<div className={styles.weekday} key={day}>
					{t("weekday", day)}
				</div>
			))}
			{days.map((day) => {
				const on = eventsOn(day, events);
				const shown = on.length > MONTH_EVENTS ? on.slice(0, MONTH_EVENTS - 1) : on;
				return (
					<div
						className={styles.cell}
						data-agenda-day={new Date(day).getDate()}
						data-other={new Date(day).getMonth() !== new Date(month).getMonth() ? "" : undefined}
						key={day}
					>
						<button
							aria-current={day === today ? "date" : undefined}
							aria-label={t("day", day)}
							className={styles.number}
							onClick={() => onDay(day)}
							type="button"
						>
							{new Date(day).getDate()}
						</button>
						{shown.map((event) => (
							<EventButton
								{...rest}
								className={styles.line}
								event={event}
								key={keyOf(event)}
								now={now}
								time={event.allDay || event.start < day ? undefined : t("clock", event.start)}
							/>
						))}
						{on.length > shown.length && (
							<button
								aria-label={t("moreLabel", on.length - shown.length, t("day", day))}
								className={styles.more}
								onClick={() => onDay(day)}
								type="button"
							>
								{t("more", on.length - shown.length)}
							</button>
						)}
					</div>
				);
			})}
		</div>
	);
}

export function WeekView({ days, events, now, ...rest }: ViewProps) {
	const { t } = useMessages(messages);
	const today = dayAt(now);
	const hours = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const scroller = hours.current;
		// Where Back put it, or else at the morning.
		if (scroller === null || scroller.dataset.restoring !== undefined) return;
		scroller.scrollTop = (scroller.scrollHeight / 24) * MORNING;
	}, []);
	const time = new Date(now);
	return (
		<div className={styles.weekScroll}>
			<div className={styles.week}>
				<div className={styles.weekHead}>
					<span />
					{days.map((day) => (
						<div aria-current={day === today ? "date" : undefined} className={styles.weekDay} key={day}>
							{t("weekday", day)} <b>{new Date(day).getDate()}</b>
						</div>
					))}
					<span className={styles.hour}>{t("allDay")}</span>
					{days.map((day) => (
						<div className={styles.whole} key={day}>
							{eventsOn(day, events)
								.filter(({ allDay }) => allDay)
								.map((event) => (
									<EventButton {...rest} className={styles.line} event={event} key={keyOf(event)} now={now} />
								))}
						</div>
					))}
				</div>
				<div className={styles.hours} ref={hours}>
					<div className={styles.hourColumn}>
						{HOURS.map((hour) => (
							<span className={styles.hour} key={hour}>
								{hour === 0 ? "" : t("clock", new Date(2026, 0, 1, hour).getTime())}
							</span>
						))}
					</div>
					{days.map((day) => (
						<div className={styles.column} key={day}>
							{place(day, events).map(({ event, top, height, lane, lanes }) => (
								<EventButton
									{...rest}
									className={styles.block}
									event={event}
									key={keyOf(event)}
									now={now}
									style={{
										insetBlockStart: `${(top / 1440) * 100}%`,
										blockSize: `${(height / 1440) * 100}%`,
										insetInlineStart: `${(lane / lanes) * 100}%`,
										inlineSize: `${100 / lanes}%`,
									}}
									time={height >= 45 ? t("clock", event.start) : undefined}
								/>
							))}
							{day === today && (
								<span
									className={styles.now}
									style={{ insetBlockStart: `${((time.getHours() * 60 + time.getMinutes()) / 1440) * 100}%` }}
								/>
							)}
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

export function ListView({
	days,
	events,
	now,
	loaded,
	failed,
	...rest
}: ViewProps & { readonly loaded: boolean; readonly failed: boolean }) {
	const { t } = useMessages(messages);
	const today = dayAt(now);
	const filled = days.flatMap((day) => {
		const on = eventsOn(day, events);
		return on.length === 0 ? [] : [{ day, on }];
	});
	if (filled.length === 0) {
		// Failed, the page says why.
		if (!loaded && failed) return null;
		return <p className={styles.quiet}>{t(loaded ? "nothing" : "loading")}</p>;
	}
	return (
		<div className={styles.list}>
			{filled.map(({ day, on }) => (
				<section className={styles.listDay} key={day}>
					<h2 aria-current={day === today ? "date" : undefined} className={styles.label}>
						{day === today ? `${t("today")} · ${t("day", day)}` : t("day", day)}
					</h2>
					{on.map((event) => (
						<EventRow {...rest} day={day} event={event} key={keyOf(event)} now={now} />
					))}
				</section>
			))}
		</div>
	);
}

/** An event of `day` as a row of a list, with its times that day. */
function EventRow({
	event,
	day,
	...rest
}: Pick<ViewProps, "colorOf" | "onOpen" | "now"> & { readonly event: CalendarEvent; readonly day: number }) {
	const { t } = useMessages(messages);
	const next = dayAt(day, 1);
	const whole = event.allDay || (event.start <= day && event.end >= next);
	return (
		<EventButton
			{...rest}
			className={styles.row}
			event={event}
			time={whole ? t("allDay") : t("span", t("clock", Math.max(event.start, day)), t("clock", event.end))}
		/>
	);
}
