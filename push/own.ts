// What the plugin's facets share: the subscription a browser makes, and the object a person's page reaches.
import { EpochMs, int, listOf, method, obj, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { pushPlugin } from "./plugin.ts";

/** Where the service worker is served, and its scope: apart from Pi's own (`/sw.js`, scope `/`). */
export const WORKER_SCOPE = "/_archie/push/";
export const WORKER_PATH = `${WORKER_SCOPE}sw.js`;

const Endpoint = str({ min: 1, max: 2000 });

/** A browser's push subscription: the push service's address for it and the keys its messages are encrypted with. */
export const Subscription = obj({
	endpoint: Endpoint,
	p256dh: str({ min: 1, max: 200 }),
	auth: str({ min: 1, max: 100 }),
});
export type Subscription = Static<typeof Subscription>;

/** The seconds an answer may stay unread before a device hears of it, as people choose them; 0: right away. */
export const DELAYS = [0, 10, 30, 60, 300] as const;

/** One of the person's devices: its browser and system ("" when unknown), and when its sign-in was last used. */
export const MyDevice = obj({ endpoint: str(), label: str(), delay: int(), lastUsedAt: opt(EpochMs) });
export type MyDevice = Static<typeof MyDevice>;

/** The calling person's devices. */
export const MyPush = pushPlugin.remote("mine", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { devices: listOf(MyDevice) },
	methods: {
		/** This Pi's public key, which a browser subscribes with. */
		key: method(obj({}), str()),
		/** Keeps this device's subscription; again: nothing new. */
		subscribe: method(Subscription),
		setDelay: method(obj({ endpoint: Endpoint, delay: int({ min: 0, max: 300 }) })),
		/** Forgets a device of the person's, this one or another. */
		unsubscribe: method(obj({ endpoint: Endpoint })),
		/** Sends one to this device now; refused with the push service's reason. */
		test: method(obj({ endpoint: Endpoint })),
	},
});
