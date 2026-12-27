// The plugin on a session's worker: the agents' tools, each while its switch is on.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SCHEDULER_SWITCHES, SchedulerToolsKind } from "./contract.ts";
import { schedulerPlugin } from "./plugin.ts";
import { schedulerTools } from "./tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, SchedulerToolsKind, {
		description:
			"Schedules, cron jobs, reminders and timers: run a command, another plugin's action, a message to a session " +
			"or a new session later or again and again.",
		names: SCHEDULER_SWITCHES,
		seed: "Scheduler tools",
	});
	contribute(host, schedulerPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		const tools = schedulerTools(session, async (conversation, context) =>
			harness.value?.location(conversationKey(conversation), context),
		);
		switchedTools(self, SchedulerToolsKind, tools);
	});
});
