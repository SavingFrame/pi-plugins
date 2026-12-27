// The plugin on the server: the store, the sync with Google, the owners' objects, the mail and the Personal project.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveAgenda } from "./agenda-object.ts";
import { serveBriefings } from "./briefing-object.ts";
import { serveRuns } from "./briefing-runs.ts";
import { serveBriefingStore } from "./briefing-store.ts";
import { CalendarKind } from "./contract.ts";
import { serveMail } from "./mail-object.ts";
import { serveMailStore } from "./mail-store.ts";
import { serveMailSync } from "./mail-sync.ts";
import { servePersonal } from "./personal.ts";
import { serveStore } from "./store.ts";
import { serveSync } from "./sync.ts";

export default defineFacet((host) => {
	thingServer(host, CalendarKind, { implement: () => ({}) });
	serveStore(host);
	serveSync(host, (url, init) => fetch(url, init));
	serveAgenda(host);
	serveMailStore(host);
	serveBriefingStore(host);
	serveMailSync(host, (url, init) => fetch(url, init));
	serveMail(host);
	servePersonal(host);
	serveRuns(host);
	serveBriefings(host);
});
