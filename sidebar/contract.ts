// The list the Active section shows, kept by the server and named by the page.
import { anyOf, attention, touchedWithin, unread } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { sidebarPlugin } from "./plugin.ts";
import { RECENT } from "./status.ts";

/** Sessions in any project that may be active; the page leaves out failures older than a day (`stateOf`). */
export const ActiveSessions = sidebarPlugin.selection("active", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(
		touchedWithin(RECENT),
		attention("working", "needs-you", "failed"),
		unread(ReadAt, SessionSummary.field("answeredAt")),
	),
	sort: [{ by: "touchedAt", dir: "desc" }],
});
