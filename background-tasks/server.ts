// The plugin on the server: the store, the host that runs the tasks, the objects over it, and the tools' switches.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { TASK_SWITCHES, TaskToolsKind } from "./contract.ts";
import { serveHost } from "./host.ts";
import { tasksPlugin } from "./plugin.ts";
import { serveStore } from "./store.ts";
import { serveTasks } from "./tasks-object.ts";

const TaskSwitches = tasksPlugin.thingValue(TaskToolsKind, "switches", switchesValue(TASK_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, TaskToolsKind, TASK_SWITCHES, TaskSwitches);
	serveStore(host);
	serveHost(host);
	serveTasks(host);
});
