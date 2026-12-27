// The tasks end to end on this machine's pi-env daemon: started by the agent's tools, read, stopped with what they
// started, followed across a restart of the server, and ended with their session.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	owner,
	refused,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import type { TaskId } from "../contract.ts";
import { AgentTasks, type Notify, type TaskRow, Tasks } from "../own.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();

let t: TestServer;
let h: TestHarness;
let location: Location;
beforeEach(async () => {
	t = await testServer({ plugins: [copy.root, TEST_MODEL_PROVIDER] }, context);
	const things = await thingsStore(t.host, context);
	for (const { thing } of await things.placesIn(things.pi, context)) {
		if ((await things.thing(thing, context))?.kind !== ThisDevice.name) continue;
		location = { machine: thing, folder: t.home } as unknown as Location;
	}
	h = await testHarness(t, { plugins: [copy.root], location }, context);
});
afterEach(async () => {
	try {
		await clean();
		await h.close(context);
	} finally {
		await t.close(context);
	}
});

/** Ends and removes what a case left, so nothing of it stays on this machine (an archived session has none). */
async function clean(): Promise<void> {
	const left = await asAgent((tasks, ctx) => tasks.list({}, ctx)).catch(() => []);
	const principal = await owner(t, context);
	for (const { task, run } of left) {
		await t.host.root(
			async (ctx) => {
				const tasks = await ctx.get(Tasks, { session: h.session });
				if (run.kind === "running") await tasks.stop({ task }, ctx);
				await tasks.remove({ task }, ctx);
			},
			context,
			{ principal },
		);
	}
}

async function archive(): Promise<void> {
	const things = await thingsStore(t.host, context);
	await things.setArchived({ parent: things.pi, workspace: h.workspace, archived: true }, context);
}

/** Uses the session's tasks as its own worker does. */
function asAgent<T>(use: (tasks: Reference<typeof AgentTasks>, ctx: never) => Promise<T>): Promise<T> {
	const principal = { kind: "worker", session: h.session } as const;
	return t.host.root(async (ctx) => use(await ctx.get(AgentTasks, { session: h.session }), ctx as never), context, {
		principal,
	});
}

const start = (task: string, command: string, notify: Notify = "never") =>
	asAgent((tasks, ctx) => tasks.start({ task: task as TaskId, name: task, command, location, notify }, ctx));

const logs = (task: string, more: object = {}) =>
	asAgent((tasks, ctx) => tasks.logs({ task, lines: 100, ...more }, ctx));

/** Waits until `check` holds, for at most 15 s. */
async function eventually(what: string, check: () => Promise<boolean>): Promise<void> {
	const until = Date.now() + 15_000;
	while (!(await check())) {
		if (Date.now() > until) assert.fail(`not in time: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

async function ended(task: string): Promise<TaskRow> {
	let row: TaskRow | undefined;
	await eventually(`${task} ends`, async () => {
		row = (await asAgent((tasks, ctx) => tasks.list({}, ctx))).find((each) => each.name === task);
		return row?.run.kind === "ended";
	});
	return row as TaskRow;
}

function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

it("starts a command from a script, answers at once, and gives its status and logs", async () => {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code:
						'const t = tools; const a = await t.archie__tasks__tools__start({ name: "hello", ' +
						'command: "echo first; echo Second; exit 3", notify: "never" }); ' +
						'let s; do { s = await t.archie__tasks__tools__status({ task: a.task }); } while (s.state === "running"); ' +
						'const l = await t.archie__tasks__tools__logs({ task: "hello", search: ["second"] }); ' +
						"return JSON.stringify({ state: a.state, code: s.exitCode, output: s.output, found: l.output });",
				}),
			],
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask("Say hello.", context)).status, "done");
	const text = h.results()[0]?.text ?? "";
	assert.deepEqual(JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)), {
		state: "running",
		code: 3,
		output: "first\nSecond",
		found: "Second",
	});
	assert.deepEqual(t.errors, []);
});

it("starts a repeated call once, and reads on from where a read ended", async () => {
	const first = await start("twice", "echo one; sleep 1; echo two");
	const again = await start("twice", "echo one; sleep 1; echo two");
	assert.equal(again.number, first.number);
	assert.equal((await asAgent((tasks, ctx) => tasks.list({}, ctx))).length, 1);
	await eventually("one", async () => (await logs("twice")).logs.output === "one");
	const { end } = (await logs("twice")).logs;
	await ended("twice");
	assert.equal((await logs("twice", { since: end })).logs.output, "two");
});

it("stops a task with what it started, and keeps its output", async () => {
	await start("server", "sleep 300 & echo child $!; wait");
	let child = 0;
	await eventually("the child's pid", async () => {
		child = Number(/child (\d+)/.exec((await logs("server")).logs.output)?.[1] ?? 0);
		return child > 0;
	});
	assert.ok(alive(child));
	const row = await asAgent((tasks, ctx) => tasks.stop({ task: "server" }, ctx));
	assert.equal(row.run.kind, "ended");
	assert.equal(row.stopped, "agent");
	await eventually("the child ends", async () => !alive(child));
	assert.match((await logs("server")).logs.output, /child/);
});

it("kills a task that ignores being asked to end", async () => {
	await start("stubborn", "trap '' TERM; echo ready; while :; do sleep 0.2; done");
	await eventually("ready", async () => (await logs("stubborn")).logs.output.includes("ready"));
	const row = await asAgent((tasks, ctx) => tasks.stop({ task: "stubborn" }, ctx));
	assert.equal(row.run.kind, "ended");
});

it("follows tasks across a restart of the server: one still running, one that ended meanwhile", async () => {
	await start("long", "sleep 300");
	await start("short", "sleep 2; echo over; exit 4");
	await h.close(context);
	await t.stop(context);
	await new Promise((resolve) => setTimeout(resolve, 2500));
	t = await t.restart(context);
	const short = await ended("short");
	assert.equal(short.run.kind === "ended" && short.run.exitCode, 4);
	assert.equal((await logs("short")).logs.output, "over");
	const long = (await asAgent((tasks, ctx) => tasks.list({}, ctx))).find(({ name }) => name === "long");
	assert.equal(long?.run.kind, "running");
	await asAgent((tasks, ctx) => tasks.stop({ task: "long" }, ctx));
});

it("ends a session's tasks once it is archived", async () => {
	await start("orphan", "echo pid $$; sleep 300");
	let pid = 0;
	await eventually("the pid", async () => {
		pid = Number(/pid (\d+)/.exec((await logs("orphan")).logs.output)?.[1] ?? 0);
		return pid > 0;
	});
	await archive();
	await eventually("the program ends", async () => !alive(pid));
});

it("lets the session's people see, stop and remove tasks, and nobody else", async () => {
	await start("shared", "echo hi; sleep 300");
	const principal = await owner(t, context);
	await t.host.root(
		async (ctx) => {
			const tasks = await ctx.get(Tasks, { session: h.session });
			const task = "shared" as TaskId;
			await eventually("output", async () => (await tasks.logs({ task, lines: 10 }, ctx)).output === "hi");
			await eventually("its last line", async () => (await tasks.lastLines({}, ctx))[0]?.line === "hi");
			await refused(tasks.remove({ task }, ctx), "invalid");
			await tasks.stop({ task }, ctx);
			assert.equal((await ended("shared")).stopped, "person");
			await tasks.remove({ task }, ctx);
		},
		context,
		{ principal },
	);
	assert.deepEqual(await asAgent((tasks, ctx) => tasks.list({}, ctx)), []);
	const things = await thingsStore(t.host, context);
	const madeBy = { kind: "person", person: principal.person } as const;
	const person = await things.createPerson({ name: "Ann", madeBy }, context);
	const ann = { kind: "person", person, name: "Ann" } as const;
	await refused(t.host.root((ctx) => ctx.get(Tasks, { session: h.session }), context, { principal: ann }));
	await refused(t.host.root((ctx) => ctx.get(AgentTasks, { session: h.session }), context, { principal: ann }));
});
