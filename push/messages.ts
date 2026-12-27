// The texts people read.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { pushPlugin } from "./plugin.ts";

export const messages = pushPlugin.messages({
	en: {
		title: "Notifications",
		what: "Get a notification on this device when an agent answered and you haven't read it.",
		loading: "Loading…",
		unsupported:
			"This browser can't receive notifications. On an iPhone or iPad, add Pi to the Home Screen and open it from there.",
		denied: "Notifications are blocked for Pi on this device. Allow them in the system's settings, then come back.",
		on: "Notifications are on for this device.",
		off: "Notifications are off for this device.",
		enable: "Enable notifications",
		disable: "Turn off",
		test: "Send test notification",
		sent: "Sent. It should arrive within a few seconds.",
		testTitle: "Pi",
		testBody: "Notifications work on this device.",
		devices: "Your devices",
		noDevices: "No device has notifications on.",
		aBrowser: "A browser",
		thisDevice: (label: string) => `${label} (this device)`,
		lastUsed: (at: number) => `Last used ${formatTime(at, { dateStyle: "medium", timeStyle: "short" })}`,
		delay: "Notify me",
		delayOf: (seconds: number) =>
			seconds === 0
				? "Right away"
				: seconds < 60
					? `After ${seconds} seconds unread`
					: seconds === 60
						? "After 1 minute unread"
						: `After ${seconds / 60} minutes unread`,
		remove: "Remove",
		removeAsk: (label: string) => `Remove ${label}?`,
		removeWhat: "It gets no more notifications until you enable them there again. It stays signed in.",
		tickRead: "See Notifications",
		tickSend: "Send to your own devices",
		noDevice: "None of your devices has notifications on. Turn them on under Your settings, Notifications.",
		answered: "The agent answered.",
	},
});
