// Cron expressions, next runs, the limits on schedules that cost tokens, and the rules over what an action read.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import { nextCron } from "../cron.ts";
import { countOf, judge } from "../rules.ts";
import { nextRun, problemOf, whenWords } from "../when.ts";

const at = (iso: string): EpochMs => epochOf(Date.parse(iso));
const next = (cron: string, zone: string, after: string) => {
	const found = nextCron(cron, zone, at(after));
	return found === null ? null : new Date(found).toISOString();
};

it("finds a cron expression's next time in its zone", () => {
	assert.equal(next("0 9 * * *", "UTC", "2026-01-01T09:00:00Z"), "2026-01-02T09:00:00.000Z");
	assert.equal(next("0 9 * * *", "Europe/Berlin", "2026-01-01T00:00:00Z"), "2026-01-01T08:00:00.000Z");
	assert.equal(next("*/15 8-9 * * mon-fri", "UTC", "2026-01-02T09:45:00Z"), "2026-01-05T08:00:00.000Z");
	assert.equal(next("0 0 29 2 *", "UTC", "2026-03-01T00:00:00Z"), "2028-02-29T00:00:00.000Z");
	assert.equal(next("0 0 31 2 *", "UTC", "2026-03-01T00:00:00Z"), null);
	assert.equal(next("0 0 * * 7", "UTC", "2026-01-01T00:00:00Z"), "2026-01-04T00:00:00.000Z");
	// Either day matches when both are given, as in cron.
	assert.equal(next("0 0 13 * 5", "UTC", "2026-01-03T00:00:00Z"), "2026-01-09T00:00:00.000Z");
});

it("keeps to the wall clock over daylight saving", () => {
	// Skipped on 29 March: it runs once the clock moved on. Shown twice on 25 October: it runs the first time only.
	assert.equal(next("30 2 * * *", "Europe/Berlin", "2026-03-28T12:00:00Z"), "2026-03-29T01:30:00.000Z");
	assert.equal(next("30 2 * * *", "Europe/Berlin", "2026-10-24T12:00:00Z"), "2026-10-25T00:30:00.000Z");
	assert.equal(next("30 2 * * *", "Europe/Berlin", "2026-10-25T00:30:00Z"), "2026-10-26T01:30:00.000Z");
});

it("refuses what is no cron expression", () => {
	for (const bad of ["* * * *", "60 * * * *", "a * * * *", "*/0 * * * *", "5-1 * * * *", "0 0 0 * *"]) {
		assert.throws(() => nextCron(bad, "UTC", 0), bad);
	}
});

it("counts 'every' from its start, so a late run moves nothing", () => {
	const start = at("2026-01-01T00:00:00Z");
	const hourly = { kind: "every", minutes: 60 } as const;
	assert.equal(nextRun(hourly, start, start), start + 3_600_000);
	assert.equal(nextRun(hourly, start, start + 5 * 3_600_000 + 7), start + 6 * 3_600_000);
});

it("limits what costs tokens, and only that", () => {
	const now = at("2026-01-01T00:00:00Z");
	const often = { kind: "every", minutes: 1 } as const;
	const uneven = { kind: "cron", cron: "0,5 9 * * *", zone: "UTC" } as const;
	assert.equal(problemOf(often, { kind: "bash" }, {}, now), undefined);
	assert.equal(problemOf(often, { kind: "plugin" }, {}, now), undefined);
	assert.match(problemOf(often, { kind: "session" }, { maxRuns: 5 }, now) ?? "", /15 minutes/);
	assert.match(problemOf(uneven, { kind: "message" }, { maxRuns: 5 }, now) ?? "", /15 minutes/);
	assert.match(problemOf({ kind: "every", minutes: 60 }, { kind: "session" }, {}, now) ?? "", /needs an end/);
	assert.equal(problemOf({ kind: "every", minutes: 60 }, { kind: "session" }, { maxRuns: 5 }, now), undefined);
	assert.match(problemOf({ kind: "once", at: now }, { kind: "bash" }, {}, now) ?? "", /passed/);
	assert.ok(problemOf({ kind: "cron", cron: "0 9 * * *", zone: "Mars/Base" }, { kind: "bash" }, {}, now));
});

it("says when in words", () => {
	const words = (cron: string) => whenWords({ kind: "cron", cron, zone: "UTC" }, String);
	assert.equal(whenWords({ kind: "every", minutes: 360 }, String), "Every 6 hours");
	assert.equal(whenWords({ kind: "every", minutes: 1440 }, String), "Every day");
	assert.equal(words("5 9 * * *"), "Every day at 09:05");
	assert.equal(words("0 9 * * 1"), "Every Monday at 09:00");
	assert.equal(words("*/5 * * * *"), "Cron */5 * * * * (UTC)");
});

it("judges what was read", () => {
	const reads = {
		machines: [
			{ failed: true, services: [{ status: "update" }, { status: "current" }] },
			{ failed: false, services: [{ status: "update" }] },
		],
	};
	const failed = { label: "machines unreachable", path: ["machines", "*", "failed"], op: "is", value: true } as const;
	const updates = {
		label: "updates",
		path: ["machines", "*", "services", "*", "status"],
		op: "is",
		value: "update",
	} as const;
	const counted = (rule: typeof failed | typeof updates) => ({ ...rule, path: [...rule.path] });
	assert.deepEqual(judge(reads, [counted(failed)], [counted(updates)]), {
		failed: true,
		summary: "2 updates, 1 machines unreachable",
	});
	assert.equal(countOf(reads, { path: ["machines", "9", "failed"], op: "not", value: 1 }), 0);
});
