// The Background tasks pane's token: at a task, its output; at none, the list.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { TaskId } from "./contract.ts";

export const TasksPane = plugin("archie.tasks").sidePart<TaskId | undefined>("pane");
