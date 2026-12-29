import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { ActiveSessions } from "./contract.ts";

export default defineFacet((host) => {
	serveSelections(host, [ActiveSessions]);
});
