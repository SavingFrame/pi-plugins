// The plugin's public name: the Notifications item, which other plugins and the Scheduler send through.
import { method, obj, opt, participant, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { pushPlugin } from "./plugin.ts";

/** This device's notifications, as a view of the Notifications item. */
export const PushView = pushPlugin.view("device");

/** What a notification says; `path`: the page of this Pi a tap opens (`/at/w/<session>`), its start when left out. */
export const Notice = obj({
	title: str({ min: 1, max: 100 }),
	body: str({ min: 1, max: 500 }),
	// Never another site's: "//host" and "/\host" are addresses of their own.
	path: opt(str({ max: 500, pattern: "^/([^/\\\\].*)?$" })),
});

/** Notifications (`archie.push.notifications`): one in Pi. */
export const NotificationsKind = pushPlugin.thing("notifications", {
	version: 1,
	seed: { name: "Notifications", input: {} },
	input: obj({}),
	state: {},
	methods: {
		/** Sends to every device of the person calling, and only theirs. Refused when it reaches none. */
		send: method(Notice),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: [], atLeast: viewer },
		notify: { label: messages.message("tickSend"), for: "people", gives: ["read", "send"], atLeast: participant },
	},
});
