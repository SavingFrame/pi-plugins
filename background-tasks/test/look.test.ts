// The tasks in a real browser, run only when asked: PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<path>. Screenshots go to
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
	SHOTS,
	TEST_MODEL_PROVIDER,
	testHarness,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import type { TaskId } from "../contract.ts";
import { AgentTasks, Tasks } from "../own.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();

it("shows the chip above the composer, its list, and a task's output", { skip: BROWSER_SKIP }, async () => {
	const p = await openPage(
		{
			plugins: [copy.root, TEST_MODEL_PROVIDER],
			as: (server) => owner(server, context),
			viewport: DESKTOP,
			colorScheme: "dark",
			allowWarnings: "only the tasks are looked at here",
		},
		context,
	);
	const { server, browser } = p;
	const things = await thingsStore(server.host, context);
	let location: Location | undefined;
	for (const { thing } of await things.placesIn(things.pi, context)) {
		if ((await things.thing(thing, context))?.kind !== ThisDevice.name) continue;
		location = { machine: thing, folder: server.home } as unknown as Location;
	}
	assert.ok(location !== undefined);
	const at = location;
	const h = await testHarness(server, { plugins: [copy.root], location }, context);
	const shot = (name: string) => browser.screenshot(join(SHOTS, `tasks-${name}.png`));
	const commands = [
		["build", "echo Compiling; echo 'error: missing semicolon in src/app.ts'; exit 1"],
		["unit tests", "for i in $(seq 40); do echo \"ok $i - case $i\"; done; echo '40 passed'"],
		[
			"wait for files",
			`d=/home/me/code/service-versions; while [ -n "$(find "$d" -path "$d/node_modules" -prune -o -type f -mmin -3 -print -quit)" ]; do sleep 10; done; echo "quiet for 3 minutes"; for name in one two three four five; do echo "checked $name in $d"; done; echo "all of them are done"`,
		],
		["dev server", "echo 'VITE ready in 312 ms'; echo 'Local: http://localhost:5173/'; sleep 300"],
	] as const;
	const agent = { principal: { kind: "worker", session: h.session } } as const;
	try {
		await mkdir(SHOTS, { recursive: true });
		await server.host.root(
			async (ctx) => {
				const tasks = await ctx.get(AgentTasks, { session: h.session });
				for (const [name, command] of commands) {
					const task = `t-${name.replaceAll(" ", "-")}` as TaskId;
					await tasks.start({ task, name, command, location: at, notify: "never" }, ctx);
				}
			},
			context,
			agent,
		);
		await p.open(`/w/${things.pi}/${h.workspace}`);
		await browser.wait("document.querySelector('[data-tasks-chip]') !== null");
		await new Promise((resolve) => setTimeout(resolve, 1500));
		assert.equal(await browser.text("[data-tasks-chip]"), "Tasks · 1 running · 1 failed");
		await shot("chip");
		await browser.click("[data-tasks-chip]");
		await browser.wait("document.body.innerText.includes('40 passed')");
		await new Promise((resolve) => setTimeout(resolve, 500));
		await shot("popover");
		// Clear asks in a popover of its own; that one closing leaves the list open.
		await browser.click("[data-tasks-list] > div > button");
		await browser.settled("[data-things-confirm-popover]");
		await shot("popover-clear");
		await browser.click("[data-things-confirm-cancel]");
		await browser.wait("document.querySelector('[data-things-confirm-popover]') === null");
		assert.equal(await browser.evaluate("document.querySelector('[data-tasks-list]') !== null"), true);
		// The subagents' bar coming into the row takes the chip in, and leaves it behind when it goes.
		await browser.evaluate(`(() => {
			const bar = document.createElement("div");
			bar.id = "bar";
			bar.dataset.subagentsBar = "";
			document.querySelector("[data-tasks-dock]").parentElement.prepend(bar);
		})()`);
		await browser.wait("document.querySelector('#bar [data-tasks-chip]') !== null");
		await browser.evaluate("document.querySelector('#bar').remove()");
		await browser.wait("document.querySelector('[data-tasks-dock][data-subagents-bar] [data-tasks-chip]') !== null");
		await browser.click("[data-tasks-list] [data-task='4'] button");
		await browser.wait("document.querySelector('[data-task-output]')?.innerText.includes('localhost:5173')");
		await new Promise((resolve) => setTimeout(resolve, 500));
		await shot("output");
		await browser.click("[data-tasks-pane] header button");
		await browser.wait("document.querySelector('[data-tasks-pane] [data-tasks-list]') !== null");
		await new Promise((resolve) => setTimeout(resolve, 500));
		await shot("pane");
		await browser.colorScheme("light");
		await new Promise((resolve) => setTimeout(resolve, 500));
		await shot("pane-light");
		await browser.click("[data-tasks-list] [data-things-confirm-popover], [data-tasks-list] > div > button");
		await browser.settled("[data-things-confirm-popover]");
		await shot("clear");
		await browser.click("[data-things-confirm-cancel]");
		await browser.wait("document.querySelector('[data-things-confirm-popover]') === null");
		await browser.colorScheme("dark");
		await browser.click("[data-tasks-pane] [data-task='3'] button");
		await browser.wait("document.querySelector('[data-task-command] [aria-expanded=false]') !== null");
		await new Promise((resolve) => setTimeout(resolve, 1000));
		await shot("command");
		await browser.click("[data-task-command] [aria-expanded=false]");
		await browser.wait("document.querySelector('[data-task-command] [aria-expanded=true]') !== null");
		await new Promise((resolve) => setTimeout(resolve, 500));
		await shot("command-open");
		// By keyboard: Remove leaves the focus on the next row's act, Stop on the stopped row.
		await browser.click("[data-tasks-pane] header button");
		await browser.wait("document.querySelector('[data-tasks-pane] [data-tasks-list]') !== null");
		const act = (task: number) => `[data-tasks-pane] [data-task='${task}'] > button:last-child`;
		await browser.evaluate(`document.querySelector("${act(3)}").focus()`);
		await browser.enter();
		await browser.wait(`document.activeElement === document.querySelector("${act(2)}")`);
		await browser.evaluate(`document.querySelector("${act(4)}").focus()`);
		await browser.enter();
		await browser.wait(
			"document.activeElement === document.querySelector('[data-tasks-pane] [data-task=\"4\"] > button')",
		);
		await shot("focus");
	} finally {
		await server.host.root(
			async (ctx) => {
				const tasks = await ctx.get(Tasks, { session: h.session });
				for (const [name] of commands) {
					const task = `t-${name.replaceAll(" ", "-")}` as TaskId;
					await tasks.stop({ task }, ctx).catch(() => {});
					await tasks.remove({ task }, ctx).catch(() => {});
				}
			},
			context,
			{ principal: p.as },
		);
		await h.close(context);
		await p.close(context);
	}
});
