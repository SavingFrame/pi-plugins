// The plugin on a session's worker: the agents' tools, each while its switch is on.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { TASK_SWITCHES, TaskToolsKind } from "./contract.ts";
import { tasksPlugin } from "./plugin.ts";
import { taskTools } from "./tools.ts";

export default defineFacet((host, self) => {
	switchesTools(self, TaskToolsKind, {
		description:
			"Background tasks: run dev servers, builds and other long commands without waiting, check their status and " +
			"logs, and get a message when one ends.",
		names: TASK_SWITCHES,
		seed: "Background task tools",
	});
	contribute(host, tasksPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		const tools = taskTools(session, async (conversation, context) =>
			harness.value?.location(conversationKey(conversation), context),
		);
		switchedTools(self, TaskToolsKind, tools);
	});
});
