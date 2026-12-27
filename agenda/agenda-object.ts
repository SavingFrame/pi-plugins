// The accounts and events for the page: owners only.
import { type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { OAUTH_CALLBACK_PATH } from "@earendil-works/pi-roam/v1/server/auth";
import { Agenda } from "./contract.ts";
import { AgendaSync } from "./sync.ts";

export function serveAgenda(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Agenda,
		(_params, _principal, _admitted, self) => {
			const sync = self.get(AgendaSync, {});
			return {
				client: self.derive([sync.now], ([{ client }]) => client),
				accounts: self.derive([sync.now], ([{ accounts }]) => accounts),
				calendars: self.derive([sync.now], ([{ calendars }]) => calendars),
				connecting: sync.connecting,
				syncing: sync.syncing,
				revision: sync.revision,
				events: (args, ctx) => sync.events(args, ctx),
				redirect: async (_args, ctx) => `${originOf(ctx)}${OAUTH_CALLBACK_PATH}`,
				setClient: (args, ctx) => sync.setClient(args, ctx),
				connect: ({ email, write }, ctx) =>
					sync.connect({ email, ...(write === undefined ? {} : { write }), origin: originOf(ctx) }, ctx),
				cancelConnect: (ctx) => sync.cancelConnect(ctx),
				setColor: (args, ctx) => sync.setColor(args, ctx),
				setAgents: (args, ctx) => sync.setAgents(args, ctx),
				setShown: (args, ctx) => sync.setShown(args, ctx),
				remove: (args, ctx) => sync.remove(args, ctx),
				sync: (ctx) => sync.sync(ctx),
			};
		},
		{ admit: admitOwner },
	);
}

/** The address the caller's page was opened at, as the server let it in: never the page's word. */
function originOf({ admittedOrigin }: { readonly admittedOrigin?: string }): string {
	if (admittedOrigin === undefined) throw invalid("args", "agenda: only a page can sign in");
	return admittedOrigin;
}
