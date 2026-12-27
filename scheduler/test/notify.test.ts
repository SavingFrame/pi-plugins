// A run's result as a notification: when it is sent, to whom and what it says; as a plugin action; and schedules a
// version before notifications wrote.
import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type Host,
	method,
	openStore,
	type PersonId,
	type PiRoamPrincipal,
	Server,
	type SessionId,
	sqliteBackend,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { callerKey, OneThing, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import type { ScheduleId } from "../contract.ts";
import { type ActionInput, AgentScheduler, type Proposal, Schedule, Scheduler } from "../own.ts";
import { schedulerPlugin } from "../plugin.ts";
import { SchedulesStore, SchedulesV1, serveStore } from "../store.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { NotificationsKind } from "./push-stand-in/server.ts";

const copy = pluginCopy();
let standIn: string;
before(async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "archie-push-stand-in-")));
	standIn = join(folder, "push");
	await cp(fileURLToPath(new URL("push-stand-in", import.meta.url)), standIn, { recursive: true });
	// Named so only in the copy: Pi must not find a second `archie.push` in this folder.
	await rename(join(standIn, "manifest.json"), join(standIn, "plugin.json"));
});
after(() => rm(join(standIn, ".."), { recursive: true, force: true }));

let t: TestServer | undefined;
let h: TestHarness | undefined;
afterEach(async () => {
	await h?.close(context);
	await t?.close(context);
	h = undefined;
	t = undefined;
});

async function eventually(what: string, check: () => Promise<boolean>): Promise<void> {
	const until = Date.now() + 30_000;
	while (!(await check())) {
		if (Date.now() > until) assert.fail(`not in time: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}

async function started() {
	const server = await testServer({ plugins: [copy.root, standIn, TEST_MODEL_PROVIDER] }, context);
	t = server;
	const { pi } = await thingsStore(server.host, context);
	const one = async (kind: string) => {
		let thing = "" as ThingId;
		await eventually(kind, async () => {
			thing = await server.host.root(
				async (ctx) => (await ctx.get(OneThing, { kind: kind as never })).thing.value,
				context,
			);
			return thing !== "";
		});
		return thing;
	};
	const location = { machine: await one(ThisDevice.name), folder: server.home } as unknown as Location;
	const item = { workspace: pi, thing: await one(NotificationsKind.name) };
	const harness = await testHarness(server, { plugins: [copy.root], location }, context);
	h = harness;
	const me = await owner(server, context);
	const asOwner = <T>(use: Parameters<typeof server.host.root<T>>[0]) =>
		server.host.root(use, context, { principal: me });
	const run = async (id: string, action: ActionInput, more: Partial<Proposal> = {}) => {
		const schedule = id as ScheduleId;
		const proposal: Proposal = {
			title: id,
			explanation: "A test.",
			when: { kind: "every", minutes: 1440 },
			action,
			...more,
		};
		const row = await server.host.root(
			async (ctx) =>
				(await ctx.get(AgentScheduler, { session: harness.session })).propose({ schedule, proposal }, ctx),
			context,
			{ principal: { kind: "worker", session: harness.session } },
		);
		await asOwner(async (ctx) => (await ctx.get(Scheduler, {})).approve({ schedule }, ctx));
		await again(id);
		return row;
	};
	/** Runs it now, and waits for its end. */
	const again = async (id: string) => {
		const schedule = id as ScheduleId;
		const newest = () => asOwner(async (ctx) => (await (await ctx.get(Scheduler, {})).runs({ schedule }, ctx)).at(0));
		const before = (await newest())?.run ?? 0;
		await asOwner(async (ctx) => (await ctx.get(Scheduler, {})).runNow({ schedule }, ctx));
		await eventually(`${id} ends`, async () => {
			const run = await newest();
			return run !== undefined && run.run > before && run.status !== "running";
		});
		// What it sends, it sends right after.
		await new Promise((resolve) => setTimeout(resolve, 500));
	};
	const sent = () =>
		asOwner(async (ctx) => {
			const { sent: list } = await ctx.get(NotificationsKind.contract, item as never);
			assert.ok(list);
			const look = await list.watch(ctx);
			const { value } = look;
			await look.stop();
			return value;
		});
	const bash = (command: string): ActionInput => ({ kind: "bash", command, minutes: 5, location });
	return { server, me, item, asOwner, run, again, sent, bash };
}

it("tells its approver of a failed run by default, once within the hour", async () => {
	const { server, me, run, again, sent, bash } = await started();
	assert.equal((await run("good", bash("echo fine"))).notify, "failure");
	assert.deepEqual(await sent(), []);
	await run("bad", bash("echo refused; exit 12"));
	const path = "/?app=archie.scheduler.app";
	const failed = { title: "bad failed", body: "Exit code 12: refused", path, person: me.person };
	assert.deepEqual(await sent(), [failed]);
	await again("bad");
	assert.deepEqual(await sent(), [failed]);
	assert.deepEqual(server.errors, []);
});

it("tells of every run, or of none, as the owner sets it", async () => {
	const { asOwner, run, again, sent, bash } = await started();
	await run("quiet", bash("exit 1"), { notify: "never" });
	assert.deepEqual(await sent(), []);
	await run("each", bash("echo 3 services behind"), { notify: "always" });
	assert.deepEqual(
		(await sent()).map(({ title, body }) => [title, body]),
		[["each", "3 services behind"]],
	);
	const schedule = "each" as ScheduleId;
	await asOwner(async (ctx) => (await ctx.get(Scheduler, {})).setNotify({ schedule, notify: "never" }, ctx));
	await again("each");
	assert.equal((await sent()).length, 1);
	const next = await run("next", bash("echo x"), { replaces: schedule });
	assert.equal(next.notify, "never");
});

it("sends a fixed text as a plugin action, as its approver", async () => {
	const { me, item, run, sent } = await started();
	const args = JSON.stringify({ title: "Stand-up", body: "In 5 minutes." });
	await run("remind", {
		kind: "plugin",
		steps: [{ ...item, kind: "call", method: "send", args }],
		failIf: [],
		summary: [],
	});
	assert.deepEqual(await sent(), [{ title: "Stand-up", body: "In 5 minutes.", person: me.person }]);
});

it("reads the schedules a version before notifications wrote", async () => {
	const OldStore = schedulerPlugin.local("store", {
		version: 1,
		params: {},
		members: { put: method(Schedule) },
	});
	const oldFacet = defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const rows = self.table(SchedulesV1);
			return {
				put: ({ notify: _notify, ...row }, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, row);
						return null;
					}, ctx),
			};
		});
	});
	const now = epochNow();
	const row: Schedule = {
		schedule: "old" as ScheduleId,
		title: "Old",
		explanation: "From before.",
		when: { kind: "every", minutes: 60 },
		action: { kind: "message", session: "s" as SessionId, prompt: "Hi", name: "S" },
		state: "active",
		reason: "",
		from: "w" as SessionId,
		approvedBy: "p" as PersonId,
		createdAt: now,
		anchor: now,
		nextAt: now,
		count: 3,
		last: { run: 3, status: "ok", at: now, summary: "Message sent" },
		unseen: 0,
	};
	const folder = await mkdtemp(join(tmpdir(), "archie-scheduler-store-"));
	try {
		const path = join(folder, "store.db");
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(row, context);
		});
		const newFacet = defineFacet((host) => serveStore(host));
		await on(path, newFacet, async (host) => {
			const store = await host.get(SchedulesStore, {}, context);
			assert.deepEqual(await store.get({ schedule: row.schedule }, context), row);
			await store.setNotify({ schedule: row.schedule, notify: "always" }, context);
			assert.deepEqual(await store.get({ schedule: row.schedule }, context), { ...row, notify: "always" });
		});
	} finally {
		await rm(folder, { recursive: true });
	}
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "scheduler", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
