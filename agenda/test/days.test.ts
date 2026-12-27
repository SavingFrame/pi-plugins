// Days and places: whole weeks, steps by date, all-day events on their own dates, overlapping events side by side.
import assert from "node:assert/strict";
import { it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import type { CalendarEvent } from "../contract.ts";
import { dayAt, daysOf, eventsOn, place, step, weekStart } from "../days.ts";

const at = (month: number, day: number, hour = 0, minute = 0) => new Date(2026, month - 1, day, hour, minute).getTime();
const event = (id: string, start: number, end: number, allDay = false): CalendarEvent => ({
	account: "a",
	calendar: "c",
	event: id,
	title: id,
	allDay,
	start: epochOf(start),
	end: epochOf(end),
	location: "",
	description: "",
	link: "",
	call: "",
	answer: "none",
	tentative: false,
	repeats: false,
	busy: true,
	guests: [],
});
const ids = (events: readonly CalendarEvent[]) => events.map((one) => one.event);

it("shows a month in whole weeks from the week's first day", () => {
	const days = daysOf("month", at(1, 15), 1);
	assert.deepEqual([days[0], days.at(-1), days.length], [at(1, -2), at(2, 1), 35]);
	assert.equal(daysOf("month", at(1, 15), 7)[0], at(1, -3));
	assert.equal(weekStart(at(1, 4), 1), at(1, -2), "a Sunday belongs to the week before");
	assert.equal(step("month", at(1, 31), 1), at(2, 1));
	assert.equal(step("week", at(3, 28), 1), at(4, 4));
});

it("puts an event on each day it covers, and an all-day one on its own dates", () => {
	const utc = (day: number) => Date.UTC(2026, 0, day);
	const events = [
		event("night", at(1, 5, 22), at(1, 6, 2)),
		event("until midnight", at(1, 5, 20), at(1, 6)),
		event("trip", utc(5), utc(7), true),
	];
	assert.deepEqual(ids(eventsOn(at(1, 5), events)), ["trip", "until midnight", "night"]);
	assert.deepEqual(ids(eventsOn(at(1, 6), events)), ["trip", "night"]);
	assert.deepEqual(ids(eventsOn(at(1, 7), events)), []);
	assert.deepEqual(ids(eventsOn(at(1, 4), events)), []);
});

it("places overlapping events side by side, and the next ones over the whole width", () => {
	const day = dayAt(at(1, 5));
	const placed = place(day, [
		event("a", at(1, 5, 9), at(1, 5, 11)),
		event("b", at(1, 5, 10), at(1, 5, 12)),
		event("c", at(1, 5, 11), at(1, 5, 12)),
		event("d", at(1, 5, 13), at(1, 5, 13)),
	]);
	assert.deepEqual(
		placed.map(({ event: { event: id }, top, height, lane, lanes }) => [id, top, height, lane, lanes]),
		[
			["a", 540, 120, 0, 2],
			["b", 600, 120, 1, 2],
			["c", 660, 60, 0, 2],
			["d", 780, 24, 0, 1],
		],
	);
});
