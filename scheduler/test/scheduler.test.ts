// The schedules end to end on a test server: set up by an agent, approved by an owner, each action run, limits and
// refusals, and runs across a restart of the server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type ScheduleId, SchedulerToolsKind } from "../contract.ts";
import { type ActionInput, AgentScheduler, type Proposal, type Run, type Schedule, Scheduler } from "../own.ts";
import { archive } from "../session-run.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();

let t: TestServer;
let h: TestHarness;
let location: Location;
let pi: WorkspaceId;
let tools: ThingId;
beforeEach(async () => {
	t = await testServer({ plugins: [copy.root, TEST_MODEL_PROVIDER] }, context);
	const things = await thingsStore(t.host, context);
	pi = things.pi;
	await eventually("the seeded things", async () => {
		for (const { thing } of await things.placesIn(pi, context)) {
			const kind = (await things.thing(thing, context))?.kind;
			if (kind === ThisDevice.name) location = { machine: thing, folder: t.home } as unknown as Location;
			if (kind === SchedulerToolsKind.name) tools = thing;
		}
		return location !== undefined && tools !== undefined;
	});
	h = await testHarness(t, { plugins: [copy.root], location }, context);
});
afterEach(async () => {
	try {
		await h.close(context);
	} finally {
		await t.close(context);
	}
});

async function eventually(what: string, check: () => Promise<boolean>): Promise<void> {
	const until = Date.now() + 30_000;
	while (!(await check())) {
		if (Date.now() > until) assert.fail(`not in time: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

function asAgent<T>(use: (held: Reference<typeof AgentScheduler>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
	const principal = { kind: "worker", session: h.session } as const;
	return t.host.root(async (ctx) => use(await ctx.get(AgentScheduler, { session: h.session }), ctx), context, {
		principal,
	});
}

async function asOwner<T>(use: (held: Reference<typeof Scheduler>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
	const principal = await owner(t, context);
	return t.host.root(async (ctx) => use(await ctx.get(Scheduler, {}), ctx), context, { principal });
}

const DAILY = { kind: "every", minutes: 1440 } as const;

function propose(id: string, action: ActionInput, more: Partial<Proposal> = {}): Promise<Schedule> {
	const proposal = { title: id, explanation: "A test.", when: DAILY, action, ...more };
	return asAgent((held, ctx) => held.propose({ schedule: id as ScheduleId, proposal }, ctx));
}

const bash = (command: string, minutes = 5): ActionInput => ({ kind: "bash", command, minutes, location });
const act = (what: "approve" | "pause" | "resume" | "runNow" | "remove", id: string) =>
	asOwner((held, ctx) => held[what]({ schedule: id as ScheduleId }, ctx));
const runsOf = (id: string) => asOwner((held, ctx) => held.runs({ schedule: id as ScheduleId }, ctx));
const get = async (id: string) =>
	(await asAgent((held, ctx) => held.list({}, ctx))).find(({ schedule }) => schedule === id);

async function ended(id: string, number = 1): Promise<Run> {
	let run: Run | undefined;
	await eventually(`run ${number} of ${id} ends`, async () => {
		run = (await runsOf(id)).find((each) => each.run === number);
		return run !== undefined && run.status !== "running";
	});
	return run as Run;
}

it("runs a command only once an owner approved it, and keeps what it printed", async () => {
	assert.equal((await propose("backup", bash("echo one; echo two"))).state, "proposed");
	await refused(act("runNow", "backup"), "invalid");
	await act("approve", "backup");
	const active = await get("backup");
	assert.equal(active?.state, "active");
	assert.ok((active?.nextAt ?? 0) > Date.now() + 23 * 3_600_000);
	await act("runNow", "backup");
	const run = await ended("backup");
	assert.deepEqual([run.status, run.summary, run.output, run.by], ["ok", "two", "one\ntwo", "person"]);
	assert.deepEqual(t.errors, []);
});

it("runs at its time by itself, and is done after its last run", async () => {
	await propose("soon", bash("echo now"), { when: { kind: "once", at: epochPlus(epochNow(), 1500) } });
	await act("approve", "soon");
	const run = await ended("soon");
	assert.deepEqual([run.status, run.by, run.late], ["ok", "time", 0]);
	assert.equal((await get("soon"))?.state, "done");
});

it("shows a failed command as failed, and tries again sooner when asked to", async () => {
	await propose("broken", bash("echo oh no; exit 3"), { retryMinutes: 60 });
	await act("approve", "broken");
	await act("runNow", "broken");
	const run = await ended("broken");
	assert.deepEqual([run.status, run.summary], ["failed", "Exit code 3: oh no"]);
	const row = await get("broken");
	assert.equal(row?.unseen, 1);
	assert.ok((row?.nextAt ?? 0) < Date.now() + 61 * 60_000);
});

it("refuses a second run while one goes on", async () => {
	await propose("slow", bash("sleep 2"));
	await act("approve", "slow");
	await act("runNow", "slow");
	await refused(act("runNow", "slow"), "invalid");
	assert.equal((await ended("slow")).status, "ok");
});

it("goes on with a command across a restart of the server", async () => {
	await propose("long", bash("sleep 3; echo survived"));
	await act("approve", "long");
	await act("runNow", "long");
	await eventually("it started", async () => (await runsOf("long"))[0]?.kept !== "");
	await h.close(context);
	await t.stop(context);
	t = await t.restart(context);
	let run: Run | undefined;
	await eventually("it ends", async () => {
		run = await asOwner((held, ctx) => held.runs({ schedule: "long" as ScheduleId }, ctx)).then(
			(runs) => runs[0],
			() => undefined,
		);
		return run !== undefined && run.status !== "running";
	});
	assert.deepEqual([run?.status, run?.output], ["ok", "survived"]);
});

it("calls another item's method and judges the state it leaves", async () => {
	const at = { workspace: pi, thing: tools };
	const info = await asAgent((held, ctx) => held.item(at, ctx));
	assert.ok(info.methods.includes("switchTool") && info.state.includes("disabled"));
	assert.deepEqual(JSON.parse(info.values.json).disabled, []);
	const isOff = { label: "tools off", path: ["disabled", "*"], op: "is" as const, value: "pause" };
	await propose("switch", {
		kind: "plugin",
		steps: [
			{ ...at, kind: "call", method: "switchTool", args: '{"tool":"pause","on":false}' },
			{ ...at, kind: "wait", until: isOffRule(), seconds: 5 },
			{ ...at, kind: "read", state: "disabled" },
		],
		failIf: [isOff],
		summary: [],
	});
	await act("approve", "switch");
	await act("runNow", "switch");
	const run = await ended("switch");
	assert.deepEqual([run.status, run.summary], ["failed", "1 tools off"]);
	assert.deepEqual(JSON.parse(run.output), { disabled: ["pause"] });
	const wrong = (method: string, path: string) =>
		propose("wrong", {
			kind: "plugin",
			steps: [
				{ ...at, kind: "call", method },
				{ ...at, kind: "read", state: "disabled" },
			],
			failIf: [{ ...isOff, path: [path] }],
			summary: [],
		});
	await refused(wrong("noSuchMethod", "disabled"), "invalid");
	await refused(wrong("switchTool", "disbled"), "invalid");
});

function isOffRule() {
	return { path: ["disabled", "*"], op: "is" as const, value: "pause" };
}

async function model(script: string[]) {
	const by = await owner(t, context);
	const provider = await testModelProvider(t, { workspace: pi, by, script }, context);
	return { provider, model: ids.model("faux-1"), thinking: "off" } as const;
}

it("starts a session of its own per run, and archives all but the newest five", async () => {
	const choice = await model(["All is well.\nDetails."]);
	await propose("report", { kind: "session", prompt: "Report.", model: choice }, { maxRuns: 9 });
	await act("approve", "report");
	for (let number = 1; number <= 6; number++) {
		await act("runNow", "report");
		const run = await ended("report", number);
		assert.deepEqual([run.status, run.summary], ["ok", "All is well."]);
	}
	await eventually("the oldest is archived", async () => {
		const states = (await runsOf("report")).map(({ sessionState }) => sessionState);
		return states.join() === "open,open,open,open,open,archived";
	});
	const oldest = (await runsOf("report")).at(-1)?.session as SessionId;
	const archived = await t.host.root(
		async (ctx) => (await ctx.get(Things, {})).archivedOf({ workspaces: [oldest] }, ctx),
		context,
	);
	assert.equal(archived[0]?.archived, true);
	assert.deepEqual(t.errors, []);
});

it("lets an agent remind itself without approval, and nobody else", async () => {
	h.respond([fauxAssistantMessage([fauxText("Checked.")])]);
	const once = { when: { kind: "once", at: epochPlus(epochNow(), 1000) } } as const;
	const reminder = await propose("later", { kind: "message", session: h.session, prompt: "Check it." }, once);
	assert.equal(reminder.state, "active");
	const repeating = await propose(
		"again",
		{ kind: "message", session: h.session, prompt: "Check it." },
		{ maxRuns: 2 },
	);
	assert.equal(repeating.state, "proposed");
	assert.equal((await propose("command", bash("true"), once)).state, "proposed");
});

it("writes to another session, and pauses once that is archived", async () => {
	const choice = await model(["First.", "Second."]);
	await propose("first", { kind: "session", prompt: "Hello.", model: choice }, { maxRuns: 9 });
	await act("approve", "first");
	await act("runNow", "first");
	const session = (await ended("first")).session as SessionId;
	await propose("write", { kind: "message", session, prompt: "And now?" }, { maxRuns: 9 });
	await act("approve", "write");
	await act("runNow", "write");
	assert.deepEqual([(await ended("write")).status, (await get("write"))?.state], ["ok", "active"]);
	await t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		await eventually("the second answer", async () => {
			const { answers } = await control.answer({ entries: 20 }, ctx);
			return answers.map(({ text }) => text).join() === "First.,Second.";
		});
		control.release();
		await archive(session, ctx);
	}, context);
	await act("runNow", "write");
	assert.equal((await ended("write", 2)).summary, "Its session is archived.");
	assert.equal((await get("write"))?.state, "paused");
});

it("runs once what came due while Pi was off", async () => {
	await propose("missed", bash("echo late"), { when: { kind: "once", at: epochPlus(epochNow(), 1500) } });
	await act("approve", "missed");
	await h.close(context);
	await t.stop(context);
	await new Promise((resolve) => setTimeout(resolve, 2500));
	t = await t.restart(context);
	let runs: Run[] = [];
	await eventually("it ends", async () => {
		runs = await asOwner((held, ctx) => held.runs({ schedule: "missed" as ScheduleId }, ctx)).catch(() => []);
		return runs[0] !== undefined && runs[0].status !== "running";
	});
	assert.deepEqual([runs.length, runs[0]?.output], [1, "late"]);
});

it("lets only owners approve, and an agent remove only its own", async () => {
	await propose("mine", bash("true"));
	const ann = await person(t, { name: "Ann" }, context);
	await refused(t.host.root((ctx) => ctx.get(Scheduler, {}), context, { principal: ann }));
	const agent = { kind: "worker", session: h.session } as const;
	await refused(t.host.root((ctx) => ctx.get(Scheduler, {}), context, { principal: agent }));
	await refused(t.host.root((ctx) => ctx.get(AgentScheduler, { session: h.session }), context, { principal: ann }));
	await asAgent((held, ctx) => held.remove({ schedule: "mine" as ScheduleId }, ctx));
	assert.equal(await get("mine"), undefined);
});

it("puts a changed schedule in the old one's place once it is approved", async () => {
	await propose("old", bash("echo old"));
	await act("approve", "old");
	await propose("new", bash("echo new"), { replaces: "old" as ScheduleId });
	assert.equal((await get("old"))?.state, "active");
	await act("approve", "new");
	assert.equal(await get("old"), undefined);
	assert.equal((await get("new"))?.state, "active");
});

it("starts a session that looks into a failed run", async () => {
	await propose("bad", bash("echo broken pipe; exit 1"));
	await act("approve", "bad");
	await act("runNow", "bad");
	await ended("bad");
	const { session } = await asOwner((held, ctx) => held.askAgent({ schedule: "bad" as ScheduleId, run: 1 }, ctx));
	await t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		assert.ok(["idle", "working"].includes((await control.answer({}, ctx)).state));
	}, context);
});

it("is set up from an agent's script", async () => {
	const code =
		'const s = await tools.archie__scheduler__tools__schedule({ title: "Disk", explanation: "Shows free space.", ' +
		'when: { kind: "cron", cron: "0 9 * * *", zone: "UTC" }, action: { kind: "bash", command: "df -h" } }); ' +
		"const l = await tools.archie__scheduler__tools__list({}); " +
		"return JSON.stringify({ state: s.state, when: s.when, count: l.schedules.length, yours: l.schedules[0].yours });";
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Show me the disk each morning.", context)).status, "done");
	const text = h.results()[0]?.text ?? "";
	assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), {
		state: "proposed",
		when: "Every day at 09:00",
		count: 1,
		yours: "yes",
	});
});
