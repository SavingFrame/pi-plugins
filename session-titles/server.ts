// The setting on the server: one value per thing.
import { defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { SessionTitlesKind, TitleModel } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";

const Settings = titlesPlugin.thingValue(SessionTitlesKind, "model", {
	version: 1,
	schema: obj({ model: TitleModel }),
	empty: { model: null },
});

export default defineFacet((host) => {
	thingServer(host, SessionTitlesKind, {
		values: [Settings],
		implement: ({ thing, self }) => {
			const settings = Settings.at(self, thing);
			return {
				model: () => self.derive([settings.value], ([{ model }]) => model),
				setModel: async ({ model }, ctx) => {
					await settings.update(() => ({ model }), ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Settings.start(thing, { model: input.model }, ctx);
		},
	});
});
