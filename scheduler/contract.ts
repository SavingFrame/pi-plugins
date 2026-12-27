// The plugin's public names: a schedule's id, the page and the agents' tool switches.
import { admin, type Brand, obj, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { schedulerPlugin } from "./plugin.ts";

/** A schedule's id. */
export type ScheduleId = Brand<string, "archie.scheduler.schedule">;
export const ScheduleId = str<ScheduleId>({ min: 1, max: 100, pattern: "^[A-Za-z0-9_-]+$" });

/** The Scheduler page. */
export const SchedulerApp = schedulerPlugin.app("app");

/** The same page as a view of the Scheduler item. */
export const SchedulerView = schedulerPlugin.view("schedules");

/**
 * The Scheduler item: one in Pi, so the page has a row in the sidebar. It holds nothing; the page asks `Scheduler`, which
 * lets in owners only.
 */
export const SchedulerKind = schedulerPlugin.thing("page", {
	version: 1,
	seed: { name: "Scheduler", input: {} },
	input: obj({}),
	state: {},
	methods: {},
	ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: admin } },
});

/** The agents' tools, each with a switch in Settings. */
export const SCHEDULER_SWITCHES = ["schedule", "list", "item", "pause", "remove"] as const;

/** The scheduler tools (`archie.scheduler.tools`), seeded in Pi with every tool on. */
export const SchedulerToolsKind = schedulerPlugin.thing("tools", toolSwitches(SCHEDULER_SWITCHES, "Scheduler tools"));
