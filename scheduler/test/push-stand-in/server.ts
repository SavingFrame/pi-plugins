// The Push notifications plugin's item as the Scheduler sees it, by the same name: it keeps what it would send.
import {
	arr,
	defineFacet,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	participant,
	plugin,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";

const pushPlugin = plugin("archie.push");
const words = pushPlugin.messages({ en: { read: "Read", notify: "Notify" } });
const Notice = { title: str({ min: 1, max: 100 }), body: str({ min: 1, max: 500 }), path: opt(str()) };

export const NotificationsKind = pushPlugin.thing("notifications", {
	version: 1,
	seed: { name: "Notifications", input: {} },
	input: obj({}),
	state: { sent: arr(obj({ ...Notice, person: str() })) },
	methods: { send: method(obj(Notice)) },
	ticks: {
		read: { label: words.message("read"), gives: ["sent"], atLeast: viewer },
		notify: { label: words.message("notify"), for: "people", gives: ["read", "send"], atLeast: participant },
	},
});

const Sent = pushPlugin.thingValue(NotificationsKind, "sent", {
	version: 1,
	schema: arr(obj({ ...Notice, person: str() })),
	empty: [],
});

export default defineFacet((host) => {
	thingServer(host, NotificationsKind, {
		values: [Sent],
		implement: ({ thing, self }) => {
			const sent = Sent.at(self, thing);
			return {
				sent: () => sent.value,
				send: async (notice, ctx) => {
					const { person } = ctx.principal as Extract<PiRoamPrincipal, { kind: "person" }>;
					await sent.update((before) => [...before, { ...notice, person }], ctx);
					return null;
				},
			};
		},
	});
});
