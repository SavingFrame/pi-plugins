// The setting on the page.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AutoAwesomeIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { SessionTitlesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { TITLES_READ, TitlesMake, TitlesSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, SessionTitlesKind, {
		title: messages.message("title"),
		icon: AutoAwesomeIcon,
		views: [],
		configuration: true,
		make: { component: TitlesMake },
		settings: { component: TitlesSettings, read: TITLES_READ },
		hiddenLine: messages.message("hiddenLine"),
	});
});
