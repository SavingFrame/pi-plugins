// The Background tasks pane on page stand-ins: a list saying how each task stands and its last line, no output until a
// task is opened; Stop, Remove and Clear.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	ordered,
} from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { TaskId } from "../contract.ts";
import { TaskRow, Tasks } from "../own.ts";
import { TasksPaneView } from "../tasks-pane.tsx";
import tasksWeb from "../web.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

const session = ids.session("s1");

const row = (number: number, name: string, more: Partial<TaskRow> = {}): TaskRow => ({
	task: `t${number}` as TaskId,
	number,
	name,
	command: `run ${name}`,
	location: { machine: "m", folder: "/work" } as unknown as Location,
	notify: "exit",
	startedAt: epochPlus(epochNow(), -5000),
	run: { kind: "running" },
	...more,
});

const failed = row(1, "build", { run: { kind: "ended", at: epochNow(), exitCode: 2 } });

/** The pane with its route kept here, as the session's area keeps it. */
function Pane() {
	const [value, go] = useState<TaskId>();
	const route = { value, inner: [], go, replace: go };
	return <TasksPaneView {...({ session, route } as unknown as SidePartProps<TaskId | undefined>)} />;
}

async function opened(first: TaskRow[]) {
	const rows = standInRows("task-rows", ordered(TaskRow, { key: ["number"] }), first);
	const calls: string[] = [];
	const called = (what: string) => async (args: { readonly task: TaskId }) => {
		calls.push(`${what} ${args.task}`);
		return null;
	};
	page = await pageStandIns(
		{
			serve: [
				rows,
				{
					serve: (host) =>
						host.serve(
							Tasks,
							(_params, _principal, _admitted, self) => ({
								tasks: rows.list(self, "tasks").value,
								logs: async ({ task }) => ({ output: `output of ${task}`, end: 1, cut: false, expired: false }),
								lastLines: async () => first.map(({ task }) => ({ task, line: `last of ${task}` })),
								stop: called("stop"),
								remove: called("remove"),
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "archie.tasks", facet: tasksWeb }],
		},
		context,
	);
	page.render(<Pane />);
	return { page, calls };
}

it("lists the tasks with their state and last line, and opens one's output on a press", async () => {
	const { page } = await opened([failed, row(2, "server")]);
	await page.screen.findByText("last of t2");
	await page.screen.findByText("Failed (exit code 2) · 5s");
	assert.ok(page.screen.queryByText("output of t2") === null, "no output in the list");
	await page.user.click(page.screen.getByRole("button", { name: /^server/ }));
	await page.screen.findByText("output of t2");
	await waitFor(() => assert.equal(document.querySelector("[data-task-command] code")?.textContent, "run server"));
	page.screen.getByRole("button", { name: "Copy command" });
	await page.user.click(page.screen.getByRole("button", { name: "All tasks" }));
	await page.screen.findByText("last of t1");
	assert.deepEqual(page.errors, []);
});

it("stops a running task, and clears the ended ones", async () => {
	const { page, calls } = await opened([failed, row(2, "server")]);
	await page.user.click(await page.screen.findByRole("button", { name: "Stop server" }));
	await waitFor(() => assert.deepEqual(calls, ["stop t2"]));
	await page.user.click(page.screen.getByRole("button", { name: "Clear" }));
	await waitFor(() => assert.deepEqual(calls, ["stop t2", "remove t1"]));
	assert.deepEqual(page.errors, []);
});

it("says so when there are no tasks", async () => {
	const { page } = await opened([]);
	await page.screen.findByText(/No background tasks yet/);
	assert.deepEqual(page.errors, []);
});
