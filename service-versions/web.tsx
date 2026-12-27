// The plugin on the page: service versions as a thing of a place, and the count in the title bar there.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PublishedWithChangesIcon, pageHold, thingPage } from "@earendil-works/pi-roam/v1/web";
import { VersionsKind, VersionsView } from "./contract.ts";
import { MachinesMake, MachinesSettings, SETTINGS_READ } from "./machines-field.tsx";
import { messages } from "./messages.ts";
import { VersionsChip } from "./versions-chip.tsx";
import { VERSIONS_READ, VersionsPage } from "./versions-page.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, VersionsKind, {
		title: messages.message("title"),
		icon: PublishedWithChangesIcon,
		views: [
			{
				id: VersionsView,
				title: messages.message("title"),
				area: "main",
				component: VersionsPage,
				read: VERSIONS_READ,
			},
		],
		settings: { component: MachinesSettings, read: SETTINGS_READ },
		make: { component: MachinesMake },
	});
	pageHold(self, VersionsChip);
	self.contribute(Translations, messages.translations);
});
