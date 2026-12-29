// The page's part: the coding app's sidebar replaced, the projects' badges, the texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { ProjectIcon } from "./badge.tsx";
import { messages } from "./messages.ts";
import { SidebarRail } from "./rail.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailView, SidebarRail, { replaces: true })]);
	self.contribute(CodingRailRows, [{ kind: Project.name, icon: ProjectIcon }]);
	self.contribute(Translations, messages.translations);
});
