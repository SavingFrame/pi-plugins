// The plugin on the server: the store, the engine that runs the schedules, the objects over them, the tools' switches.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SCHEDULER_SWITCHES, SchedulerKind, SchedulerToolsKind } from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { schedulerPlugin } from "./plugin.ts";
import { serveScheduler } from "./scheduler-object.ts";
import { serveStore } from "./store.ts";

const Switches = schedulerPlugin.thingValue(SchedulerToolsKind, "switches", switchesValue(SCHEDULER_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, SchedulerToolsKind, SCHEDULER_SWITCHES, Switches);
	thingServer(host, SchedulerKind, { implement: () => ({}) });
	serveStore(host);
	serveEngine(host);
	serveScheduler(host);
});
