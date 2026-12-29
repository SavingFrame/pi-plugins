// Which sessions show: a mistake here hides a session that waits for its person, and nothing would say so.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { byUrgency, FAILED_FOR, type Facts, RECENT, shownOf, stateOf } from "../status.ts";

const NOW = 1_800_000_000_000;

function facts(age: number, attention: Facts["attention"] = "none", unread = false): Facts {
	const touchedAt = (NOW - age) as EpochMs;
	return {
		touchedAt,
		attention,
		summary: { answeredAt: touchedAt } as Facts["summary"],
		marks: { [ReadAt.name]: unread ? touchedAt - 1 : touchedAt },
	};
}

it("says why a session is active", () => {
	const old = RECENT * 10;
	assert.equal(stateOf(facts(RECENT - 1), false, NOW), "recent");
	assert.equal(stateOf(facts(RECENT), false, NOW), undefined);
	assert.equal(stateOf(facts(old, "none", true), false, NOW), "unread");
	assert.equal(stateOf(facts(old, "working"), false, NOW), "working");
	assert.equal(stateOf(facts(old, "working"), true, NOW), "asks");
	assert.equal(stateOf(facts(old), true, NOW), "asks");
	assert.equal(stateOf(facts(FAILED_FOR - 1, "failed"), false, NOW), "failed");
	assert.equal(stateOf(facts(FAILED_FOR, "failed"), false, NOW), undefined);
	assert.equal(stateOf(facts(FAILED_FOR, "failed", true), false, NOW), "failed");
	assert.equal(stateOf({ ...facts(old), marks: {} }, false, NOW), undefined);
});

it("puts what needs the person first, then the newest", () => {
	const rows = [
		{ state: "recent", touchedAt: 9 },
		{ state: "working", touchedAt: 1 },
		{ state: "working", touchedAt: 2 },
		{ state: "asks", touchedAt: 0 },
	] as const;
	assert.deepEqual([...rows].sort(byUrgency), [rows[3], rows[2], rows[1], rows[0]]);
});

it("shows a project's active sessions however old, folded or not", () => {
	const sessions = [1, 2, 3, 4, 5, 6, 7, 8];
	const active = (session: number) => session === 2 || session === 7;
	assert.deepEqual(shownOf(sessions, active, "folded"), [2, 7]);
	assert.deepEqual(shownOf(sessions, active, "latest"), [1, 2, 3, 4, 5, 7]);
	assert.deepEqual(shownOf(sessions, active, "all"), sessions);
});
