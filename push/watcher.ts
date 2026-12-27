// Watches the sessions of every person with a device, as that person (their read marks are theirs alone), and notifies
// their devices of answers left unread. One per Pi, held for the plugin's life.
import {
	type Context,
	type Ctx,
	contribute,
	epochOf,
	type FacetHost,
	type Host,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	SelectionList,
	type SelectionRow,
	sessionOf,
	sleep,
	touchedWithin,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { PublicAddresses, ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReadAt, SessionControl, type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { delayOf } from "./device.ts";
import { FRESH_MS, type Seen, Waits } from "./due.ts";
import { messages } from "./messages.ts";
import { pushPlugin } from "./plugin.ts";
import { send } from "./send.ts";
import { type Device, PushStore } from "./store.ts";

/** The sessions something happened in lately, the latest first. */
const LatestSessions = pushPlugin.selection("latest-sessions", {
	kinds: [SessionWorkspace],
	depth: "everything",
	where: touchedWithin(FRESH_MS),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** How often it looks for new devices and ended sign-ins, and waits after a failure. */
const LOOK_MS = 5000;
const BODY_CHARS = 180;

/** A person's followed sessions as last listed, and the waits of each device of theirs, by endpoint. */
type Watched = { readonly ended: AbortController; readonly waits: Map<string, Waits>; rows: readonly Seen[] };

const Watcher = pushPlugin.local("watcher", { version: 1, params: {}, members: {} });

export function serveWatcher(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [LatestSessions]);
	host.serve(Watcher, (_params, self) => {
		const store = self.get(PushStore, {});
		const signIns = self.get(SignIns, {});
		const runtime = self.registry(ServerRuntime);
		const addresses = self.registry(PublicAddresses);
		self.onLive(async (ctx) => {
			const watched = new Map<PersonId, Watched>();
			const failed = (what: string, error: unknown) => {
				if (ctx.abortSignal?.aborted !== true) reportError(`push: ${what}`, error, ctx);
			};
			const notSent = (error: unknown) => failed("a notification was not sent", error);
			const notify = async (endpoint: string, seen: Seen) => {
				await store.notified({ endpoint, at: epochOf(seen.answeredAt) }, ctx);
				const device = await store.device({ endpoint }, ctx);
				if (device === null) return;
				const body = await answerText(runtime.value.host, seen, ctx);
				const notice = { title: seen.name, body, path: `/at/w/${encodeURIComponent(seen.session)}` };
				await send(store, device, notice, contactOf(addresses.value), ctx);
			};
			const look = async () => {
				const people = Map.groupBy(await liveDevices(store, signIns, ctx), (device) => device.person);
				for (const [person, { ended }] of watched) if (!people.has(person)) ended.abort();
				for (const [person, devices] of people) {
					const before = watched.get(person);
					const now = before ?? { ended: new AbortController(), waits: new Map<string, Waits>(), rows: [] };
					for (const [endpoint, waits] of now.waits) {
						if (devices.some((device) => device.endpoint === endpoint)) continue;
						waits.end();
						now.waits.delete(endpoint);
					}
					for (const device of devices) {
						const { endpoint } = device;
						const there = now.waits.get(endpoint);
						if (there !== undefined) {
							there.delay = delayOf(device);
							continue;
						}
						const waits = new Waits(device.notifiedAt ?? Date.now(), delayOf(device), (seen) => {
							notify(endpoint, seen).catch(notSent);
						});
						now.waits.set(endpoint, waits);
						waits.rows(now.rows);
					}
					const [first] = devices;
					if (before !== undefined || first === undefined) continue;
					watched.set(person, now);
					const signal = AbortSignal.any([now.ended.signal, ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
					follow(runtime.value.host, first, now, withAbortSignal(signal, ctx))
						.catch((error: unknown) => {
							if (!signal.aborted) failed("a person's sessions can't be followed", error);
						})
						.finally(() => {
							for (const waits of now.waits.values()) waits.end();
							// Ended by a failure: the next look follows them again.
							if (watched.get(person) === now) watched.delete(person);
						});
				}
			};
			while (ctx.abortSignal?.aborted !== true) {
				await look().catch((error: unknown) => failed("looking for devices", error));
				await sleep(LOOK_MS, ctx);
			}
		});
		return {};
	});
	contribute(host, pushPlugin.id("watcher-held"), (self) => void self.get(Watcher, {}));
}

/** This Pi's https address, which push services are given as its contact. */
export function contactOf(addresses: readonly ({ kind: "host"; origin: string } | { kind: "relay"; base: string })[]) {
	const origins = addresses.map((each) => (each.kind === "host" ? each.origin : each.base));
	return origins.find((origin) => origin.startsWith("https://")) ?? "https://pi.dev";
}

/** The devices whose sign-in still lasts; the others are forgotten: a signed-out phone hears nothing more. */
async function liveDevices(
	store: Reference<typeof PushStore>,
	signIns: Reference<typeof SignIns>,
	ctx: Context,
): Promise<Device[]> {
	const live: Device[] = [];
	const known = new Map<PersonId, Set<string>>();
	for (const device of await store.devices({}, ctx)) {
		const { person, signIn, endpoint } = device;
		if (signIn !== undefined) {
			let theirs = known.get(person);
			if (theirs === undefined) {
				theirs = new Set();
				let after: string | undefined;
				do {
					const page = await signIns.rows.ofPersonByLastUse.page({ person }, 200, ctx, { after });
					for (const row of page.items) theirs.add(row.signIn);
					after = page.next;
				} while (after !== undefined);
				known.set(person, theirs);
			}
			if (!theirs.has(signIn)) {
				await store.remove({ endpoint }, ctx);
				continue;
			}
		}
		live.push(device);
	}
	return live;
}

/** Follows the latest sessions of `device`'s person, as them, until `context` aborts; throws when the list fails. */
async function follow(host: Host<PiRoamPrincipal>, device: Device, watched: Watched, context: Context): Promise<void> {
	const { person, name } = device;
	await host.root(
		async (root) => {
			const { list } = await root.get(SelectionList, {
				screen: pushPlugin.id("watcher"),
				selection: LatestSessions.name,
				workspace: PI_WORKSPACE,
			});
			const broken = Promise.withResolvers<never>();
			const watch = await list.watch(context);
			const read = () => {
				watched.rows = list.value.rows.map(seenOf);
				for (const waits of watched.waits.values()) waits.rows(watched.rows);
			};
			watch.start(async (call) => {
				if (call.kind === "failed") broken.reject(new Error("the list of sessions failed"));
				else read();
			});
			read();
			try {
				await Promise.race([untilAborted(context), broken.promise]);
			} finally {
				await watch.stop();
			}
		},
		context,
		{ principal: { kind: "person", person, name } },
	);
}

function seenOf(row: SelectionRow): Seen {
	const readAt = row.marks[ReadAt.name];
	return {
		session: sessionOf(row.row as WorkspaceId),
		name: row.name,
		answeredAt: (row.summary as SessionSummary | null)?.answeredAt ?? 0,
		readAt: typeof readAt === "number" ? readAt : undefined,
	};
}

/** The answer's start in one line; plain words when it can't be read in time. */
async function answerText(host: Host<PiRoamPrincipal>, seen: Seen, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const signal = AbortSignal.any([AbortSignal.timeout(10_000), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
	try {
		const { answers } = await host.root(
			async (root) => {
				const control = await root.get(SessionControl, { session: seen.session });
				return control.answer({ entries: 20 }, root);
			},
			withAbortSignal(signal, ctx),
		);
		const text =
			answers
				.at(-1)
				?.text.replace(/[*`#]+/g, "")
				.replace(/\s+/g, " ")
				.trim() ?? "";
		if (text !== "") return text.length > BODY_CHARS ? `${text.slice(0, BODY_CHARS - 1)}…` : text;
	} catch {
		// The notification matters more than its words.
	}
	return messages("answered");
}
