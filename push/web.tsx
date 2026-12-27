// The plugin on the page: this device's notifications, a section of Your settings and the Notifications item's view.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { InboxIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { NotificationsKind, PushView } from "./contract.ts";
import { messages } from "./messages.ts";
import { PushPage, PushSection } from "./push-section.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, NotificationsKind, {
		title: messages.message("title"),
		icon: InboxIcon,
		views: [{ id: PushView, title: messages.message("title"), area: "main", component: PushPage, read: [] }],
	});
	preferenceSection(self, {
		name: "notifications",
		title: messages.message("title"),
		icon: InboxIcon,
		component: PushSection,
	});
});
