// The plugin on the page: the Scheduler app, its row in the sidebar, the title bar's count, and the tools' switches in Settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, CalendarMonthIcon, CheckRow, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { SCHEDULER_SWITCHES, SchedulerApp, SchedulerKind, SchedulerToolsKind, SchedulerView } from "./contract.ts";
import { messages } from "./messages.ts";
import { SchedulerChip } from "./scheduler-chip.tsx";
import { SchedulerPage } from "./scheduler-page.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: SchedulerApp,
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		component: SchedulerPage,
	});
	thingPage(self, SchedulerKind, {
		title: messages.message("title"),
		icon: CalendarMonthIcon,
		views: [
			{ id: SchedulerView, title: messages.message("title"), area: "main", component: SchedulerPage, read: [] },
		],
	});
	pageHold(self, SchedulerChip);
	self.contribute(Translations, messages.translations);
	switchesPage(self, SchedulerToolsKind, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CalendarMonthIcon,
		switches: SCHEDULER_SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			schedule: { label: messages.message("toolSchedule") },
			list: { label: messages.message("toolList") },
			item: { label: messages.message("toolItem") },
			pause: { label: messages.message("toolPause") },
			remove: { label: messages.message("toolRemove") },
		},
	});
});
