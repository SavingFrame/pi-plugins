// Sends one notification to one device through its browser's push service (Apple's, Google's, Mozilla's, Microsoft's, Helium's),
// encrypted for that device: the service can't read it.
import { createECDH, randomBytes } from "node:crypto";
import { type Context, invalid, type PersonId, type Reference } from "@earendil-works/pi-roam/v1";
import ece from "http_ece";
import { messages } from "./messages.ts";
import type { Device, PushStore } from "./store.ts";
import { authorization } from "./vapid.ts";

/** What a notification says, and the page's path a tap opens. */
export type Notice = { readonly title: string; readonly body: string; readonly path: string };

const SERVICES = [
	"push.apple.com",
	"fcm.googleapis.com",
	"push.services.mozilla.com",
	"notify.windows.com",
	"push.helium.computer",
];

/** Whether `endpoint` is a known push service's: this Pi posts to no other address a page names. */
export function isPushService(endpoint: string): boolean {
	if (!URL.canParse(endpoint)) return false;
	const { protocol, hostname, port } = new URL(endpoint);
	return (
		protocol === "https:" &&
		port === "" &&
		SERVICES.some((service) => hostname === service || hostname.endsWith(`.${service}`))
	);
}

/**
 * Sends `notice` to `device`; `contact` is this Pi's address, which push services ask for (Apple refuses a made-up
 * one). A device whose subscription ended is forgotten. Throws when the service refuses.
 */
export async function send(
	store: Reference<typeof PushStore>,
	device: Device,
	notice: Notice,
	contact: string,
	context: Context,
): Promise<void> {
	const { endpoint, p256dh, auth } = device;
	// A key pair and a salt of this message alone.
	const privateKey = createECDH("prime256v1");
	privateKey.generateKeys();
	const body = ece.encrypt(Buffer.from(JSON.stringify(notice)), {
		version: "aes128gcm",
		dh: p256dh,
		privateKey,
		salt: randomBytes(16).toString("base64url"),
		authSecret: auth,
	});
	const response = await fetch(endpoint, {
		method: "POST",
		headers: {
			Authorization: authorization(endpoint, contact, await store.keys({}, context)),
			"Content-Encoding": "aes128gcm",
			"Content-Type": "application/octet-stream",
			TTL: String(24 * 60 * 60),
			Urgency: "high",
		},
		body: new Uint8Array(body),
		// Only the service's own address was checked (`isPushService`), not where it might point to.
		redirect: "error",
		signal: AbortSignal.timeout(15_000),
	});
	const said = (await response.text()).slice(0, 200);
	if (response.ok) return;
	if (response.status === 404 || response.status === 410) await store.remove({ endpoint }, context);
	throw new Error(`the push service answered ${response.status}: ${said}`);
}

/**
 * Sends `notice` to every device of person `person`; throws when none got it. One that failed beside one that worked
 * is told to `failed`.
 */
export async function sendToAll(
	store: Reference<typeof PushStore>,
	person: PersonId,
	notice: Notice,
	contact: string,
	failed: (error: unknown) => void,
	context: Context,
): Promise<void> {
	const devices = (await store.devices({}, context)).filter((device) => device.person === person);
	if (devices.length === 0) throw invalid("args", `push: ${messages("noDevice")}`);
	const sent = await Promise.allSettled(devices.map((device) => send(store, device, notice, contact, context)));
	const errors = sent.filter((each) => each.status === "rejected").map(({ reason }) => reason as unknown);
	if (errors.length === devices.length) throw errors[0];
	for (const error of errors) failed(error);
}
