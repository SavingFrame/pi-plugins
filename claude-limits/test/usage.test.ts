// Reading Claude Code's answer, asking a program for it, and when the next read is due.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { findAccounts } from "../accounts.ts";
import { ask } from "../claude-cli.ts";
import type { Usage } from "../contract.ts";
import { nextRead } from "../limits.ts";
import { usageOf } from "../usage.ts";
import { answer, NOW, SESSION_RESETS } from "./answer.ts";

function read(value: unknown) {
	const usage = usageOf(value, NOW);
	assert.ok(typeof usage !== "string", String(usage));
	return usage;
}

it("reads the limits, the plan, the shares and Claude's marks", () => {
	const usage = read(answer());
	assert.deepEqual(
		usage.limits.map(({ kind, percent }) => [kind, percent]),
		[
			["session", 1.3],
			["weekly", 6.4],
		],
	);
	assert.equal(usage.limits[0]?.resetsAt, SESSION_RESETS);
	assert.equal(usage.plan, "pro");
	assert.deepEqual(usage.shares, [{ key: "chat", name: "Chats", percent: 43 }]);
	assert.deepEqual([usage.warnFrom, usage.criticalFrom], [75, 90]);
});

it("adds a model's weekly limit when there is one, and leaves out one it can't name", () => {
	const row = { kind: "weekly_scoped", percent: 80, resets_at: null };
	const named = { ...row, scope: { model: { display_name: "Opus" } } };
	const models = read(answer({ limits: [named, row] })).limits.filter(({ kind }) => kind === "model");
	assert.deepEqual(models, [{ kind: "model", name: "Opus", percent: 80, resetsAt: null }]);
});

it("tells no subscription from an answer it can't read", () => {
	assert.equal(usageOf({ rate_limits_available: false, rate_limits: null }, NOW), "signed-out");
	assert.equal(usageOf({ rate_limits_available: true, rate_limits: null }, NOW), "failed");
	assert.equal(usageOf({ rate_limits: { five_hour: { used: "lots" } } }, NOW), "failed");
	assert.equal(usageOf("text", NOW), "failed");
});

it("reads again every five minutes, sooner when a limit resets before", () => {
	const usage = read(answer());
	const account = (id: string, usage: Usage | null) => ({ id, name: "", usage, problem: null });
	const accounts = [account("a", null), account("b", usage)];
	assert.equal(nextRead([], NOW), 300_000);
	assert.equal(nextRead(accounts, NOW), 300_000);
	assert.equal(nextRead(accounts, SESSION_RESETS - 60_000), 65_000);
});

it("calls credits on only when they can pay", () => {
	const credits = (extra_usage: object) => read(answer({ extra_usage })).credits;
	assert.equal(credits({ is_enabled: true, monthly_limit: null }), true);
	assert.equal(credits({ is_enabled: true, monthly_limit: 0 }), false);
	assert.equal(credits({ is_enabled: false }), false);
});

it("finds the usual account and each folder beside it Claude Code has run with", async () => {
	const home = await mkdtemp(join(tmpdir(), "claude-limits-"));
	try {
		for (const folder of [".claude", ".claude-work", ".claude-mem"]) await mkdir(join(home, folder));
		await writeFile(join(home, ".claude-work", ".claude.json"), "{}");
		assert.deepEqual(await findAccounts(home), [
			{ id: ".claude", name: "", configDir: undefined },
			{ id: ".claude-work", name: "work", configDir: join(home, ".claude-work") },
		]);
	} finally {
		await rm(home, { recursive: true });
	}
});

/** A stand-in for `claude`: answers each request by `reply`, an expression over `m` (the request). */
const fake = (reply: string) => [
	"-e",
	`require("readline").createInterface({ input: process.stdin }).on("line", (l) => { const m = JSON.parse(l); ${reply} })`,
];
const say = (response: string) => `console.log(JSON.stringify({ type: "control_response", response: ${response} }));`;
const { signal } = new AbortController();

it("asks in two steps and takes the answer among other lines", async () => {
	const response = "{ asked: m.request.subtype, as: process.env.CLAUDE_CONFIG_DIR }";
	const reply = say(`{ subtype: "success", request_id: m.request_id, response: ${response} }`);
	const asked = await ask(process.execPath, fake(`console.log("hello"); ${reply}`), "/home/x/.claude-work", signal);
	assert.deepEqual(asked, { kind: "answer", answer: { asked: "get_usage", as: "/home/x/.claude-work" } });
});

it("fails, never rejects, when claude refuses, ends early or can't start", async () => {
	const refusing = fake(say('{ subtype: "error", request_id: m.request_id, error: "unknown" }'));
	assert.equal((await ask(process.execPath, refusing, undefined, signal)).kind, "failed");
	assert.equal((await ask(process.execPath, ["-e", ""], undefined, signal)).kind, "failed");
	assert.equal((await ask("/nowhere/claude", [], undefined, signal)).kind, "failed");
});
