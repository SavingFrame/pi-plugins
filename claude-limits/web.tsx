// The plugin on the page: the Claude limits app and the meter every page's title bar shows.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, MonitoringIcon, pageHold } from "@earendil-works/pi-roam/v1/web";
import { LimitsApp } from "./contract.ts";
import { LimitsChip } from "./limits-chip.tsx";
import { LimitsPage } from "./limits-page.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	appView(self, { id: LimitsApp, title: messages.message("title"), icon: MonitoringIcon, component: LimitsPage });
	pageHold(self, LimitsChip);
	self.contribute(Translations, messages.translations);
});
