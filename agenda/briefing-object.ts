// The daily briefing for the page: owners only.
import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import { shownBriefing } from "./agent-briefing.ts";
import { Briefings } from "./briefing-contract.ts";
import { BriefingRunner } from "./briefing-runs.ts";
import { BriefingStore } from "./briefing-store.ts";
import { MailStore } from "./mail-store.ts";
import { MailSync } from "./mail-sync.ts";

export function serveBriefings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Briefings,
		(_params, _principal, _admitted, self) => {
			const refs = { store: self.get(MailStore, {}), briefings: self.get(BriefingStore, {}) };
			const mail = self.get(MailSync, {});
			const runner = self.get(BriefingRunner, {});
			return {
				checked: runner.last,
				revision: mail.revision,
				now: (_args, ctx) => shownBriefing(refs, ctx),
				write: (_args, ctx) => runner.write({}, ctx),
				dismiss: async (args, ctx) => {
					await refs.briefings.dismiss(args, ctx);
					return mail.changed(ctx);
				},
				settings: (_args, ctx) => refs.briefings.settings({}, ctx),
				setSettings: (args, ctx) => refs.briefings.setSettings(args, ctx),
			};
		},
		{ admit: admitOwner },
	);
}
