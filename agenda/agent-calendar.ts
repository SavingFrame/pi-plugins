// What the calendar tools answer: the events of the accounts their owner turned on for agents, short in a list and in
// full one at a time. Times are the server's own. An event's id here is a short hash of its real one.
import { createHash } from "node:crypto";
import {
	type Ctx,
	epochNow,
	epochOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type Static,
} from "@earendil-works/pi-roam/v1";
import type {
	CalendarEvent,
	Detail,
	FreeArgs,
	FreeTime,
	ListArgs,
	Listed,
	ListedEvent,
	SearchArgs,
} from "./contract.ts";
import { dayAt, freeSlots, timesOf } from "./days.ts";
import { type AgendaSync, monthsAt } from "./sync.ts";

const MAX_LISTED = 100;
const MAX_FOUND = 30;
const MAX_SLOTS = 50;
const MAX_DAYS = 400;

type Sync = Reference<typeof AgendaSync>;
type ServerCtx = Ctx<PiRoamPrincipal>;

/** The events touching `from` to `to` that agents may read, and what an answer says of them. */
async function readable(sync: Sync, from: number, to: number, ctx: ServerCtx) {
	// A day more on both sides: all-day events are kept at midnight UTC.
	const range = { from: epochOf(dayAt(from, -1)), to: epochOf(dayAt(to, 2)) };
	const { events, partial } = await sync.events(range, ctx);
	const accounts = sync.now.value.accounts;
	const on = new Map(accounts.filter(({ agents }) => agents).map(({ account, email }) => [account, email]));
	return {
		events: events
			.filter((event) => on.has(event.account))
			.filter((event) => {
				const { start, end } = timesOf(event);
				return start < to && (end > from || start === from);
			})
			.sort((a, b) => timesOf(a).start - timesOf(b).start),
		emailOf: (event: CalendarEvent) => on.get(event.account) ?? "",
		partial,
		said: {
			zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			now: iso(epochNow()),
			accounts: [...on.values()],
			accountsOff: accounts.length - on.size,
		},
	};
}

export async function listEvents(sync: Sync, args: Static<typeof ListArgs>, ctx: ServerCtx): Promise<Listed> {
	const [from, to] = rangeOf(args);
	const { events, emailOf, partial, said } = await readable(sync, from, to, ctx);
	return { ...said, ...cut(events, MAX_LISTED, (event) => listed(event, emailOf(event))), partial };
}

export async function searchEvents(sync: Sync, args: Static<typeof SearchArgs>, ctx: ServerCtx): Promise<Listed> {
	const months = monthsAt(Date.now());
	const [from, to] = [
		args.from === undefined ? months.from : timeOf(args.from, "start"),
		args.to === undefined ? months.to : timeOf(args.to, "end"),
	];
	const { events, emailOf, partial, said } = await readable(sync, from, to, ctx);
	const words = args.text.toLowerCase().split(/\s+/).filter(Boolean);
	const found = events.filter((event) => {
		const people = event.guests.map(({ name, email }) => `${name} ${email}`).join(" ");
		const text = `${event.title} ${event.location} ${event.description} ${people}`.toLowerCase();
		return words.every((word) => text.includes(word));
	});
	return { ...said, ...cut(found, MAX_FOUND, (event) => listed(event, emailOf(event))), partial };
}

/** The event the tools call `id`, of the accounts agents may read. */
export async function oneEvent(sync: Sync, id: string, ctx: ServerCtx): Promise<CalendarEvent> {
	const months = monthsAt(Date.now());
	const { events } = await readable(sync, months.from, months.to, ctx);
	const event = events.find((one) => idOf(one) === id);
	if (event === undefined) {
		throw invalid(
			"args",
			"agenda: no such event in the synced months (three back, twelve ahead); list or search again",
		);
	}
	return event;
}

export async function eventDetail(sync: Sync, id: string, ctx: ServerCtx): Promise<Detail> {
	const event = await oneEvent(sync, id, ctx);
	const email = sync.now.value.accounts.find(({ account }) => account === event.account)?.email ?? "";
	const calendar = sync.now.value.calendars.find(
		(one) => one.account === event.account && one.calendar === event.calendar,
	);
	const { description, call, link, repeats, guests } = event;
	return {
		...listed(event, email),
		calendar: calendar?.name ?? "",
		description,
		call,
		link,
		repeats,
		guests,
	};
}

export async function findFree(sync: Sync, args: Static<typeof FreeArgs>, ctx: ServerCtx): Promise<FreeTime> {
	const [asked, to] = rangeOf(args);
	const from = Math.max(asked, Date.now());
	const { events, partial, said } = await readable(sync, from, to, ctx);
	const slots = freeSlots(events, {
		from,
		to,
		opens: minuteOf(args.dayStart ?? "09:00"),
		closes: minuteOf(args.dayEnd ?? "18:00"),
		minutes: args.minutes ?? 30,
	});
	const free = slots
		.slice(0, MAX_SLOTS)
		.map(({ start, end }) => ({ start: iso(start), end: iso(end), minutes: Math.floor((end - start) / 60_000) }));
	return { ...said, free, more: slots.length - free.length, partial };
}

function cut(events: readonly CalendarEvent[], most: number, use: (event: CalendarEvent) => ListedEvent) {
	return { events: events.slice(0, most).map(use), more: Math.max(0, events.length - most) };
}

function listed(event: CalendarEvent, account: string): ListedEvent {
	const { title, allDay, location, answer } = event;
	const { start, end } = timesOf(event);
	return {
		event: idOf(event),
		title,
		// An all-day event's last day, not the day after it.
		start: allDay ? iso(start).slice(0, 10) : iso(start),
		end: allDay ? iso(Math.max(start, dayAt(end, -1))).slice(0, 10) : iso(end),
		allDay,
		account,
		...(location === "" ? {} : { location }),
		...(answer === "maybe" || answer === "no" ? { answer } : {}),
	};
}

export function idOf({ account, calendar, event }: CalendarEvent): string {
	return createHash("sha256")
		.update(JSON.stringify([account, calendar, event]))
		.digest("base64url")
		.slice(0, 12);
}

/** `at` in the server's zone with its offset: "2026-01-31T09:00+01:00". */
export function iso(at: number): string {
	const date = new Date(at);
	const offset = -date.getTimezoneOffset();
	const two = (value: number) => String(value).padStart(2, "0");
	const away = Math.abs(offset);
	const zone = `${offset < 0 ? "-" : "+"}${two(Math.floor(away / 60))}:${two(away % 60)}`;
	return (
		`${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
		`T${two(date.getHours())}:${two(date.getMinutes())}${zone}`
	);
}

/** A day's start, or its end (`edge`: the day is meant whole), or the time itself. */
export function timeOf(text: string, edge: "start" | "end"): number {
	// A time without an offset reads as the server's; a day alone would read as UTC.
	const day = /^\d{4}-\d\d-\d\d$/.test(text);
	const at = Date.parse(day ? `${text}T00:00` : text);
	if (Number.isNaN(at)) throw invalid("args", `agenda: "${text}" is no day ("2026-01-31") or time`);
	return day && edge === "end" ? dayAt(at, 1) : at;
}

function rangeOf({ from, to }: { readonly from: string; readonly to: string }): [number, number] {
	const range: [number, number] = [timeOf(from, "start"), timeOf(to, "end")];
	if (range[1] <= range[0]) throw invalid("args", "agenda: `to` is before `from`");
	if (range[1] - range[0] > MAX_DAYS * 86_400_000) throw invalid("args", `agenda: ask for ${MAX_DAYS} days at most`);
	return range;
}

function minuteOf(clock: string): number {
	return Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
}
