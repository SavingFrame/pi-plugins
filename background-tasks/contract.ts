// The plugin's public names: a task's id and the agents' tool switches.
import { type Brand, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { tasksPlugin } from "./plugin.ts";

/** A task's id, unique in its session. */
export type TaskId = Brand<string, "archie.tasks.task">;
export const TaskId = str<TaskId>({ min: 1, max: 100, pattern: "^[A-Za-z0-9_-]+$" });

/** The agents' tools, each with a switch in Settings. */
export const TASK_SWITCHES = ["start", "status", "logs", "stop", "list"] as const;

/** The task tools (`archie.tasks.tools`), seeded in Pi with every tool on. */
export const TaskToolsKind = tasksPlugin.thing("tools", toolSwitches(TASK_SWITCHES, "Background task tools"));
