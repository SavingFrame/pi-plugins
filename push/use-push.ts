// This device's push subscription as the browser and Pi hold it, and turning it on and off.
import type { Context } from "@earendil-works/pi-roam/v1";
import { type PlainAccess, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { MyPush, WORKER_PATH, WORKER_SCOPE } from "./own.ts";

type Mine = Pick<PlainAccess<typeof MyPush>, "key" | "subscribe" | "unsubscribe" | "test">;

export type PushState =
	| { readonly kind: "loading" | "unsupported" | "denied" | "off" }
	| { readonly kind: "on"; readonly endpoint: string };

const READ = ["devices"] as const;

export function usePush() {
	const hold = useHeld(MyPush, {}, READ);
	const mine: Mine | undefined = hold.kind === "ready" ? hold.held.plain : undefined;
	const [state, setState] = useState<PushState>({ kind: "loading" });
	const [error, setError] = useState<string>();
	useEffect(() => {
		let left = false;
		// Registered before the press: Safari lets only a press subscribe, and a registration takes a while.
		current().then(
			(found) => !left && setState(found),
			(failure: unknown) => !left && setError(String(failure)),
		);
		return () => {
			left = true;
		};
	}, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	// Removed on another device, or signed out since: the browser's subscription is there, Pi's isn't.
	const known = state.kind !== "on" || held?.data.devices.rows.some((row) => row.endpoint === state.endpoint);
	const shown: PushState = known ? state : { kind: held === undefined ? "loading" : "off" };
	return {
		held,
		state: shown,
		error: hold.kind === "failed" ? hold.error : error,
		enable: async (ctx: Context) => {
			if (mine === undefined) return;
			// First, while the press counts: the browser asks the person only then.
			if ((await Notification.requestPermission()) !== "granted") return setState(await current());
			const registration = await register();
			const subscription =
				(await registration.pushManager.getSubscription()) ??
				(await registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: await mine.key({}, ctx),
				}));
			await keep(mine, subscription, ctx);
			setState({ kind: "on", endpoint: subscription.endpoint });
		},
		disable: async (ctx: Context) => {
			const subscription = await (await register()).pushManager.getSubscription();
			if (subscription !== null) {
				await mine?.unsubscribe({ endpoint: subscription.endpoint }, ctx);
				await subscription.unsubscribe();
			}
			setState({ kind: "off" });
		},
		test: async (ctx: Context) => {
			const subscription = await (await register()).pushManager.getSubscription();
			if (mine === undefined || subscription === null) return setState({ kind: "off" });
			await mine.test({ endpoint: subscription.endpoint }, ctx);
		},
	};
}

/** Where this device stands. */
async function current(): Promise<PushState> {
	if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window))
		return { kind: "unsupported" };
	if (Notification.permission === "denied") return { kind: "denied" };
	const subscription = await (await register()).pushManager.getSubscription();
	return subscription === null || Notification.permission !== "granted"
		? { kind: "off" }
		: { kind: "on", endpoint: subscription.endpoint };
}

/** The push service worker's registration, once the worker is active: a subscription needs it. */
async function register(): Promise<ServiceWorkerRegistration> {
	const registration = await navigator.serviceWorker.register(WORKER_PATH, { scope: WORKER_SCOPE });
	const worker = registration.active ?? registration.waiting ?? registration.installing;
	if (worker === null || worker.state === "activated") return registration;
	await new Promise<void>((resolve, reject) => {
		worker.addEventListener("statechange", () => {
			if (worker.state === "activated") resolve();
			else if (worker.state === "redundant") reject(new Error("The notification worker couldn't start."));
		});
	});
	return registration;
}

async function keep(mine: Mine, subscription: PushSubscription, ctx: Context): Promise<void> {
	const { keys } = subscription.toJSON();
	if (keys?.p256dh === undefined || keys.auth === undefined) throw new Error("The browser gave no keys.");
	await mine.subscribe({ endpoint: subscription.endpoint, p256dh: keys.p256dh, auth: keys.auth }, ctx);
}
