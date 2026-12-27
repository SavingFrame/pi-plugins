// The plugin on the server: the store, the watcher, a person's own devices and the service worker's file.
import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	isChordError,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses, thingServer } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { NotificationsKind } from "./contract.ts";
import { delayOf, firstDelay, shownLabel } from "./device.ts";
import { messages } from "./messages.ts";
import { DELAYS, MyPush, WORKER_PATH } from "./own.ts";
import { pushPlugin } from "./plugin.ts";
import { isPushService, send, sendToAll } from "./send.ts";
import { PushStore, serveStore } from "./store.ts";
import { contactOf, serveWatcher } from "./watcher.ts";
import { WORKER_SCRIPT } from "./worker-script.ts";

const PERSON = allow({});
const NOT_A_PERSON = deny("push: only a person has devices");
/** How many of a person's devices and sign-ins the list reads. */
const LISTED = 200;
const WORKER = Buffer.from(WORKER_SCRIPT);

export default defineFacet((host) => {
	serveStore(host);
	serveWatcher(host);
	thingServer(host, NotificationsKind, {
		implement: ({ self }) => {
			const store = self.get(PushStore, {});
			const addresses = self.registry(PublicAddresses);
			return {
				send: async ({ title, body, path }, ctx) => {
					const caller = ctx.principal as PiRoamPrincipal | undefined;
					if (caller?.kind !== "person") throw forbidden("push: only a person sends, to their own devices");
					const failed = (error: unknown) => reportError("push: a notification was not sent", error, ctx);
					const notice = { title, body, path: path ?? "/" };
					try {
						await sendToAll(store, caller.person, notice, contactOf(addresses.value), failed, ctx);
					} catch (error) {
						throw isChordError(error, "invalid") ? error : invalid("args", `push: ${wordsOf(error)}`);
					}
					return null;
				},
			};
		},
	});
	host.serve(
		MyPush,
		(_params, principal, _admitted, self) => {
			// Admitted only for a person.
			const { person, name } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
			const store = self.get(PushStore, {});
			const signIns = self.get(SignIns, {});
			const addresses = self.registry(PublicAddresses);
			const mine = self.list("devices", [[store.rows.ofPerson, { person }]], { first: LISTED });
			const theirs = self.list("sign-ins", [[signIns.rows.ofPersonByLastUse, { person }]], { first: LISTED });
			return {
				devices: self.derive([mine.value, theirs.value], ([{ rows, moreAfter }, used]) => ({
					rows: rows.map(({ endpoint, signIn, ...device }) => {
						const by = used.rows.find((row) => row.signIn === signIn);
						return {
							endpoint,
							label: shownLabel(by?.label ?? "", endpoint),
							delay: delayOf({ endpoint, ...device }),
							...(by === undefined ? {} : { lastUsedAt: by.lastUsedAt }),
						};
					}),
					moreAfter,
				})),
				key: async (_args, ctx) => (await store.keys({}, ctx)).publicKey,
				subscribe: async ({ endpoint, p256dh, auth }, ctx) => {
					if (!isPushService(endpoint)) throw invalid("args", "push: not a push service this Pi knows");
					// The calling sign-in, not the object's: one object serves every sign-in of the person.
					const caller = ctx.principal as PiRoamPrincipal | undefined;
					const signIn = caller?.kind === "person" ? caller.signIn : undefined;
					const { items } = await signIns.rows.ofPersonByLastUse.page({ person }, LISTED, ctx);
					const delay = firstDelay(items.find((row) => row.signIn === signIn)?.label ?? "");
					return store.put(
						{ endpoint, p256dh, auth, person, name, delay, ...(signIn === undefined ? {} : { signIn }) },
						ctx,
					);
				},
				setDelay: async ({ endpoint, delay }, ctx) => {
					if (!DELAYS.some((each) => each === delay)) throw invalid("args", "push: not a delay it offers");
					const device = await store.device({ endpoint }, ctx);
					return device?.person === person ? store.setDelay({ endpoint, delay }, ctx) : null;
				},
				unsubscribe: async ({ endpoint }, ctx) => {
					const device = await store.device({ endpoint }, ctx);
					return device?.person === person ? store.remove({ endpoint }, ctx) : null;
				},
				test: async ({ endpoint }, ctx) => {
					const device = await store.device({ endpoint }, ctx);
					if (device?.person !== person) throw invalid("args", "push: this device isn't subscribed");
					const notice = { title: messages("testTitle"), body: messages("testBody"), path: "/" };
					try {
						await send(store, device, notice, contactOf(addresses.value), ctx);
					} catch (error) {
						throw invalid("args", `push: ${wordsOf(error)}`);
					}
					return null;
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? PERSON : NOT_A_PERSON) },
	);
	contribute(host, pushPlugin.id("worker-file"), (self) => {
		self.contribute(Http, {
			routes: {
				// Public: a browser fetches a service worker without the page's sign-in. It holds no data.
				[`GET ${WORKER_PATH}`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "text/javascript; charset=utf-8",
						size: WORKER.length,
						read: async (offset, length) => WORKER.subarray(offset, offset + length),
						// Not `inline: true`: it adds a `sandbox` policy the worker would run under.
						headers: {
							"Cache-Control": "no-cache",
							"Content-Security-Policy": "default-src 'none'",
						},
					}),
				},
			},
		});
	});
});

function wordsOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
