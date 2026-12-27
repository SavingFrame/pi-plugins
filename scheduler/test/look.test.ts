// The page in a real browser, run only when asked: PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<path>. Screenshots go to
// PI_ROAM_SHOTS (/tmp/pi-roam-shots).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type ScheduleId, SchedulerApp, SchedulerToolsKind } from "../contract.ts";
import { type ActionInput, AgentScheduler, Scheduler } from "../own.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("shows what waits, what runs and a failed run", { skip: BROWSER_SKIP }, async () => {
	const p = await openPage(
		{
			plugins: [copy.root, TEST_MODEL_PROVIDER],
			as: (server) => owner(server, context),
			viewport: DESKTOP,
			colorScheme: "dark",
			allowWarnings: "only the schedules are looked at here",
		},
		context,
	);
	const { server, browser } = p;
	const things = await thingsStore(server.host, context);
	const found = new Map<string, string>();
	for (const { thing } of await things.placesIn(things.pi, context)) {
		const kind = (await things.thing(thing, context))?.kind;
		if (kind !== undefined) found.set(kind, thing);
	}
	const location = { machine: found.get(ThisDevice.name), folder: server.home } as unknown as Location;
	const at = { workspace: things.pi, thing: found.get(SchedulerToolsKind.name) as never };
	const h = await testHarness(server, { plugins: [copy.root], location }, context);
	const shot = (name: string) => browser.screenshot(join(SHOTS, `scheduler-${name}.png`));
	const bash = (command: string): ActionInput => ({ kind: "bash", command, minutes: 60, location });
	const day = { kind: "cron", cron: "0 9 * * *", zone: "UTC" } as const;
	const wanted = [
		["backup", "Back up notes", "Copies the notes to the server.", bash("echo sending; echo refused; exit 12")],
		["disk", "Free disk space", "Shows how full the disk is.", bash("df -h / | tail -1")],
		[
			"tools",
			"Check the tools",
			"Reads which tools are switched off. Changes nothing.",
			{
				kind: "plugin",
				steps: [{ ...at, kind: "read", state: "disabled" }],
				failIf: [{ label: "tools off", path: ["disabled", "*"], op: "is", value: "pause" }],
				summary: [],
			},
		],
	] as const;
	try {
		await mkdir(SHOTS, { recursive: true });
		await server.host.root(
			async (ctx) => {
				const held = await ctx.get(AgentScheduler, { session: h.session });
				for (const [id, title, explanation, action] of wanted) {
					const proposal = { title, explanation, when: day, action: action as ActionInput };
					await held.propose({ schedule: id as ScheduleId, proposal }, ctx);
				}
			},
			context,
			{ principal: { kind: "worker", session: h.session } },
		);
		await server.host.root(
			async (ctx) => {
				const held = await ctx.get(Scheduler, {});
				for (const id of ["backup", "disk"]) {
					await held.approve({ schedule: id as ScheduleId }, ctx);
					await held.runNow({ schedule: id as ScheduleId }, ctx);
				}
			},
			context,
			{ principal: p.as },
		);
		await p.open(`/?app=${SchedulerApp}`);
		await browser.wait("document.querySelector('[data-scheduler-chip=failed]') !== null");
		await browser.wait("document.querySelectorAll('[data-status=failed], [data-status=ok]').length === 2");
		await pause(1000);
		assert.equal(await browser.text("[data-scheduler-chip]"), "1 failed · 1 to approve");
		await shot("page");
		await browser.click("[data-schedule=backup] [aria-expanded=false]");
		await browser.wait("document.querySelector('[data-run]') !== null");
		await pause(700);
		await shot("details");
		// From a session, as people work: the sidebar row opens the page.
		await p.open(`/w/${things.pi}/${h.workspace}`);
		const row = `[...document.querySelectorAll("a, button")].find((each) => each.textContent.trim() === "Scheduler")`;
		await browser.wait(`${row} !== undefined`);
		await browser.evaluate(`${row}.click()`);
		await browser.wait("document.querySelector('[data-schedule=backup]') !== null");
		await pause(700);
		await shot("global");
		await browser.click("[data-schedule=backup] [aria-expanded=false]");
		await browser.wait("document.querySelector('[data-run]') !== null");
		await pause(700);
		await shot("global-open");
		await browser.evaluate("document.querySelector('[data-run]').scrollIntoView({ block: 'center' })");
		await browser.click("[data-run] summary");
		await pause(500);
		await shot("runs");
		await browser.size(PHONE);
		await p.open(`/?app=${SchedulerApp}`);
		await browser.wait("document.querySelector('[data-schedule=backup]') !== null");
		await browser.evaluate("document.querySelector('[data-schedule=backup]').scrollIntoView({ block: 'center' })");
		await pause(700);
		await shot("phone");
		await browser.size(DESKTOP);
		// And the command menu's Switch app does, too.
		await p.open(`/w/${things.pi}/${h.workspace}?app=${SchedulerApp}`);
		await browser.wait("document.querySelector('[data-schedule=backup]') !== null");
		await shot("switched");
	} finally {
		await h.close(context);
		await p.close(context);
	}
});
