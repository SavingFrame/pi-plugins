// The plugin on the page: the Background tasks pane of a session, and the tools' switches in Settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, TerminalIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { TASK_SWITCHES, TaskToolsKind } from "./contract.ts";
import { TasksPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { taskRoute } from "./task-route.ts";
import { TasksDock } from "./tasks-chip.tsx";
import { TasksPaneView } from "./tasks-pane.tsx";

export default defineFacet((_host, self) => {
	self.contribute(SessionParts, [
		sidePart({
			token: TasksPane,
			title: messages.message("title"),
			icon: TerminalIcon,
			component: TasksPaneView,
			route: taskRoute,
			commands: TasksDock,
		}),
	]);
	self.contribute(Translations, messages.translations);
	switchesPage(self, TaskToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: TerminalIcon,
		switches: TASK_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			start: { label: messages.message("toolStart") },
			status: { label: messages.message("toolStatus") },
			logs: { label: messages.message("toolLogs") },
			stop: { label: messages.message("toolStop") },
			list: { label: messages.message("toolList") },
		},
	});
});
