// Days, weeks and where events fall on them, in the reader's own time zone. Days step by calendar date, never by 24
// hours, so a clock change moves nothing.
import type { CalendarEvent } from "./contract.ts";

export const VIEWS = ["month", "week", "list"] as const;
export type View = (typeof VIEWS)[number];
/** Days the list shows at once. */
const LIST_DAYS = 28;
const DAY_MINUTES = 1440;
/** An event is drawn at least this long in the week. */
const MIN_MINUTES = 24;

/** Midnight `offset` days from the day of `at`. */
export function dayAt(at: number, offset = 0): number {
	const day = new Date(at);
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset).getTime();
}

/** The first day of `at`'s week; `first`: 1 Monday to 7 Sunday. */
export function weekStart(at: number, first: number): number {
	return dayAt(at, -((new Date(at).getDay() - (first % 7) + 7) % 7));
}

/** The day a locale's week starts on, 1 Monday to 7 Sunday; Monday where the browser doesn't say. */
export function firstDayOf(language: string): number {
	const locale = new Intl.Locale(language) as Intl.Locale & {
		getWeekInfo?: () => { firstDay: number };
		weekInfo?: { firstDay: number };
	};
	return locale.getWeekInfo?.().firstDay ?? locale.weekInfo?.firstDay ?? 1;
}

/** The days a view shows around `at`: the month's whole weeks, the week, or the four weeks from `at`. */
export function daysOf(view: View, at: number, first: number): number[] {
	const run = (from: number, count: number) => Array.from({ length: count }, (_none, offset) => dayAt(from, offset));
	if (view === "week") return run(weekStart(at, first), 7);
	if (view === "list") return run(dayAt(at), LIST_DAYS);
	const day = new Date(at);
	const from = weekStart(new Date(day.getFullYear(), day.getMonth(), 1).getTime(), first);
	const next = new Date(day.getFullYear(), day.getMonth() + 1, 1).getTime();
	const days: number[] = [];
	for (let offset = 0; offset % 7 !== 0 || dayAt(from, offset) < next; offset++) days.push(dayAt(from, offset));
	return days;
}

/** The view's place one step on (`by` 1) or back (-1). */
export function step(view: View, at: number, by: 1 | -1): number {
	if (view === "week") return dayAt(at, 7 * by);
	if (view === "list") return dayAt(at, LIST_DAYS * by);
	const day = new Date(at);
	return new Date(day.getFullYear(), day.getMonth() + by, 1).getTime();
}

/** An event's first and last moment here: an all-day one's dates are the same days in every time zone. */
export function timesOf(event: CalendarEvent): { start: number; end: number } {
	if (!event.allDay) return event;
	const here = (utc: number) => {
		const date = new Date(utc);
		return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()).getTime();
	};
	return { start: here(event.start), end: here(event.end) };
}

/** The events on the day starting at `day`: all-day ones first, then by time. */
export function eventsOn(day: number, events: readonly CalendarEvent[]): CalendarEvent[] {
	const next = dayAt(day, 1);
	return events
		.filter((event) => {
			const { start, end } = timesOf(event);
			return start < next && (end > day || start === day);
		})
		.sort(
			(a, b) =>
				Number(b.allDay) - Number(a.allDay) || a.start - b.start || b.end - a.end || a.title.localeCompare(b.title),
		);
}

/**
 * The free time from `from` to `to`, each day between the minutes `opens` and `closes`, at least `minutes` long. Events
 * marked free at Google and ones the owner declined take no time.
 */
export function freeSlots(
	events: readonly CalendarEvent[],
	{ from, to, opens, closes, minutes }: Record<"from" | "to" | "opens" | "closes" | "minutes", number>,
): { start: number; end: number }[] {
	const busy = events
		.filter((event) => event.busy && event.answer !== "no")
		.map(timesOf)
		.sort((a, b) => a.start - b.start);
	const slots: { start: number; end: number }[] = [];
	const add = (start: number, end: number) => {
		if (end - start >= minutes * 60_000) slots.push({ start, end });
	};
	for (let day = dayAt(from); day < to; day = dayAt(day, 1)) {
		const date = new Date(day);
		const clock = (minute: number) =>
			new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minute).getTime();
		let free = Math.max(clock(opens), from);
		const end = Math.min(clock(closes), to);
		for (const one of busy) {
			if (one.end <= free || one.start >= end) continue;
			add(free, one.start);
			free = Math.max(free, one.end);
		}
		add(free, end);
	}
	return slots;
}

/** An event in a day's column: its top and height in minutes, and its lane among `lanes` beside each other. */
export type Placed = {
	readonly event: CalendarEvent;
	readonly top: number;
	readonly height: number;
	readonly lane: number;
	readonly lanes: number;
};

/** Lays out one day's timed events: those overlapping share the width. */
export function place(day: number, events: readonly CalendarEvent[]): Placed[] {
	const next = dayAt(day, 1);
	const minutes = (at: number) => {
		if (at <= day) return 0;
		if (at >= next) return DAY_MINUTES;
		const time = new Date(at);
		return time.getHours() * 60 + time.getMinutes();
	};
	const placed: Placed[] = [];
	let group: Omit<Placed, "lanes">[] = [];
	let ends: number[] = [];
	const close = () => {
		placed.push(...group.map((one) => ({ ...one, lanes: ends.length })));
		group = [];
		ends = [];
	};
	const timed = eventsOn(day, events).filter(({ allDay }) => !allDay);
	for (const event of timed) {
		const top = Math.min(minutes(event.start), DAY_MINUTES - MIN_MINUTES);
		const height = Math.max(minutes(event.end) - top, MIN_MINUTES);
		if (ends.every((end) => end <= top)) close();
		const free = ends.findIndex((end) => end <= top);
		const lane = free === -1 ? ends.length : free;
		ends[lane] = top + height;
		group.push({ event, top, height, lane });
	}
	close();
	return placed;
}
