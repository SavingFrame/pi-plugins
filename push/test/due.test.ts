import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type Seen, Waits } from "../due.ts";

const NOW = 1_800_000_000_000;
let rung: Seen[];
let waits: Waits;
beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout", "Date"], now: NOW });
	rung = [];
	waits = new Waits(0, 30, (seen) => rung.push(seen));
});
afterEach(() => mock.timers.reset());

const row = (answeredAt: number, readAt?: number): Seen => ({
	session: "s" as SessionId,
	name: "S",
	answeredAt,
	readAt,
});

it("notifies once, 30 seconds after an answer nobody read", () => {
	waits.rows([row(NOW)]);
	mock.timers.tick(29_000);
	assert.equal(rung.length, 0);
	mock.timers.tick(1000);
	assert.equal(rung.length, 1);
	waits.rows([row(NOW)]);
	mock.timers.tick(60_000);
	assert.equal(rung.length, 1);
});

it("stays quiet when it is read in time", () => {
	waits.rows([row(NOW)]);
	mock.timers.tick(20_000);
	waits.rows([row(NOW, NOW)]);
	mock.timers.tick(60_000);
	assert.equal(rung.length, 0);
});

it("takes the newest answer without putting the notification off", () => {
	waits.rows([row(NOW)]);
	mock.timers.tick(20_000);
	waits.rows([row(NOW + 20_000)]);
	mock.timers.tick(10_000);
	assert.deepEqual(
		rung.map(({ answeredAt }) => answeredAt),
		[NOW + 20_000],
	);
});

it("leaves old answers and those notified before a restart", () => {
	waits.rows([row(NOW - 11 * 60_000)]);
	const restarted = new Waits(NOW - 1000, 30, (seen) => rung.push(seen));
	restarted.rows([row(NOW - 1000)]);
	mock.timers.tick(60_000);
	assert.equal(rung.length, 0);
});

it("tells a computer at once, the phone only when it stays unread", () => {
	const computer: Seen[] = [];
	const atOnce = new Waits(0, 0, (seen) => computer.push(seen));
	for (const each of [atOnce, waits]) each.rows([row(NOW)]);
	mock.timers.tick(3000);
	assert.deepEqual([computer.length, rung.length], [1, 0]);
	for (const each of [atOnce, waits]) each.rows([row(NOW, NOW)]);
	mock.timers.tick(60_000);
	assert.deepEqual([computer.length, rung.length], [1, 0]);
});
