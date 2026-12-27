// The Scheduler page and the title bar's count on page stand-ins: what waits for approval shows in full, a failed run
// can be handed to an agent, and nobody but an owner sees anything.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	deny,
	epochNow,
	type SessionId,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { ScheduleId } from "../contract.ts";
import { type Run, type Schedule, Scheduler } from "../own.ts";
import { SchedulerPage } from "../scheduler-page.tsx";
import schedulerWeb from "../web.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

const now = epochNow();
const base: Schedule = {
	schedule: "backup" as ScheduleId,
	title: "Back up notes",
	explanation: "Copies the notes to the server.",
	when: { kind: "every", minutes: 360 },
	action: {
		kind: "bash",
		command: "rsync -a notes/ server:notes/",
		minutes: 60,
		location: { machine: "m-1", folder: "/home/archie" } as never,
		place: "w-1" as WorkspaceId,
		machineName: "This device",
	},
	state: "active",
	reason: "",
	from: "w-2" as SessionId,
	createdAt: now,
	anchor: now,
	nextAt: now,
	count: 1,
	last: { run: 1, status: "failed", at: now, summary: "Exit code 12: connection refused" },
	unseen: 1,
};
const none = { run: 0, status: "ok", at: now, summary: "" } as const;
const item = { workspace: "w-1" as WorkspaceId, thing: "t-1" as ThingId, item: "k", fingerprint: "f" };
const proposed: Schedule = {
	...base,
	schedule: "versions" as ScheduleId,
	title: "Check versions",
	explanation: "Looks for newer images.",
	action: {
		kind: "plugin",
		steps: [
			{ ...item, name: "Services", kind: "call", method: "checkNow" },
			{ ...item, name: "Services", kind: "read", state: "machines" },
		],
		failIf: [{ label: "machines unreachable", path: ["machines", "*", "failed"], op: "is", value: true }],
		summary: [],
	},
	state: "proposed",
	nextAt: null,
	last: none,
	unseen: 0,
};
const failedRun: Run = {
	schedule: base.schedule,
	run: 1,
	status: "failed",
	by: "time",
	late: 0,
	skipped: 0,
	startedAt: now,
	endedAt: now,
	summary: "Exit code 12: connection refused",
	output: "rsync: connection refused",
	kept: "",
};

async function opened(owner: boolean, first: Schedule[]) {
	const rows = standInValue<Schedule[]>(first);
	const calls: string[] = [];
	const said = (what: string) => async (input: { readonly schedule: ScheduleId }) => {
		calls.push(`${what} ${input.schedule}`);
		return null;
	};
	const serve: StandIn = {
		serve: (host) =>
			host.serve(
				Scheduler,
				(_params, _principal, _admitted, self) => ({
					schedules: self.derive([rows.watch(self)], ([all]) => ({ rows: all, more: false })) as never,
					runs: async () => [failedRun],
					approve: said("approve"),
					pause: said("pause"),
					resume: said("resume"),
					runNow: said("runNow"),
					remove: said("remove"),
					setNotify: async ({ schedule, notify }) => {
						calls.push(`notify ${schedule} ${notify}`);
						return null;
					},
					seen: said("seen"),
					askAgent: async ({ schedule, run }) => {
						calls.push(`ask ${schedule} ${run}`);
						return { session: "w-9" as SessionId };
					},
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("archie"), name: "Archie", owner },
			serve: [serve],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "archie.scheduler", facet: schedulerWeb }],
		},
		context,
	);
	page.render(<SchedulerPage />);
	return { page, calls };
}

it("shows in full what waits for approval, and approves it", async () => {
	const { page, calls } = await opened(true, [proposed]);
	await page.screen.findByText("Needs your approval");
	await page.screen.findByText("Looks for newer images.");
	await page.screen.findByText("Run checkNow on Services");
	await page.screen.findByText("machines.*.failed is true");
	assert.equal(page.screen.queryByRole("button", { name: "Run now" }), null);
	await page.user.click(page.screen.getByRole("button", { name: "Approve" }));
	await waitFor(() => assert.deepEqual(calls, ["approve versions"]));
	assert.deepEqual(page.errors, []);
});

it("shows a failed run, marks it seen, and hands it to an agent", async () => {
	const { page, calls } = await opened(true, [base]);
	await page.screen.findByText(/Every 6 hours/);
	await page.user.click(page.screen.getByRole("button", { name: "Back up notes" }));
	await waitFor(() => assert.deepEqual(calls, ["seen backup"]));
	await page.screen.findByText("rsync: connection refused");
	await page.user.click(await page.screen.findByRole("button", { name: "Ask agent" }));
	await waitFor(() => assert.deepEqual(calls, ["seen backup", "ask backup 1"]));
});

it("tells anyone but an owner that only owners see it", async () => {
	const { page } = await opened(false, [base]);
	await page.screen.findByText("Only an owner of this Pi can see its schedules.");
	assert.equal(document.querySelector("[data-schedule]"), null);
});

it("shows an old schedule as never notifying, and changes it", async () => {
	const { page, calls } = await opened(true, [{ ...base, unseen: 0 }]);
	await page.user.click(await page.screen.findByRole("button", { name: "Back up notes" }));
	const pick = await waitFor(() => {
		const row = document.querySelector("[data-notify]");
		assert.ok(row);
		assert.match(row.textContent ?? "", /Never/);
		return row;
	});
	await page.user.click(pick.matches("button") ? pick : (pick.querySelector("button") ?? pick));
	await page.user.click(await page.screen.findByText("After every run"));
	await waitFor(() => assert.deepEqual(calls, ["notify backup always"]));
	assert.deepEqual(page.errors, []);
});
