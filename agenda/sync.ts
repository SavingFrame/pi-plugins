// Keeps the calendars in step with Google: one object for the whole Pi. Every two minutes it asks each account's shown
// calendars what changed; once a day it reads them in full again, which moves the synced months on. It also signs
// accounts in, through Pi's own OAuth callback.
import {
	arr,
	bool,
	type Context,
	type Ctx,
	contribute,
	EpochMs,
	type FacetHost,
	int,
	invalid,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	reportError,
	type Static,
	str,
	type ThingId,
	union,
	until,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { OAUTH_CALLBACK_PATH, OAuthReturnReceiver } from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { BriefingStore } from "./briefing-store.ts";
import { Account, Calendar, CalendarEvent, CalendarKind, Connecting, Problem } from "./contract.ts";
import { type Access, type Client, type Fetch, Google, GoogleError, signInPage } from "./google.ts";
import { MailStore } from "./mail-store.ts";
import { agendaPlugin } from "./plugin.ts";
import { AgendaStore, type Synced } from "./store.ts";

const EVERY_MS = 2 * 60_000;
const FULL_EVERY_MS = 24 * 3_600_000;
const SIGN_IN_MS = 10 * 60_000;
const MONTHS_BACK = 3;
const MONTHS_AHEAD = 12;

const Now = obj({ client: str(), accounts: arr(Account), calendars: arr(Calendar) });
type Now = Static<typeof Now>;
const OneAccount = obj({ account: str() });

export const AgendaSync = agendaPlugin.local("sync", {
	version: 1,
	params: {},
	members: {
		now: Now,
		connecting: Connecting,
		syncing: bool(),
		revision: int(),
		events: method(obj({ from: EpochMs, to: EpochMs }), obj({ events: arr(CalendarEvent), partial: bool() })),
		setClient: method(obj({ id: str(), secret: str() })),
		/** Starts a sign-in returning to a page at `origin`; answers Google's page. */
		connect: method(obj({ email: str(), origin: str(), write: opt(bool()) }), str()),
		cancelConnect: method(),
		setColor: method(obj({ account: str(), color: int() })),
		setAgents: method(obj({ account: str(), on: bool() })),
		setShown: method(obj({ account: str(), calendar: str(), shown: bool() })),
		remove: method(OneAccount),
		/** An access token for the account, or why there is none; `refused`: one Google no longer takes, dropped first. */
		token: method(obj({ account: str(), refused: str() }), obj({ token: str(), problem: union([Problem, nul()]) })),
		sync: method(),
	},
});

/** The months kept in sync at `now`. */
export function monthsAt(now: number): { from: number; to: number } {
	const at = new Date(now);
	const month = (offset: number) => Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + offset, 1);
	return { from: month(-MONTHS_BACK), to: month(MONTHS_AHEAD + 1) };
}

export function serveSync(host: FacetHost<PiRoamPrincipal>, fetch: Fetch): void {
	const google = new Google(fetch);
	host.serve(AgendaSync, (_params, self) => {
		const store = self.get(AgendaStore, {});
		const mail = self.get(MailStore, {});
		const briefings = self.get(BriefingStore, {});
		const secrets = self.get(Secrets, {});
		const item = self.get(OneThing, { kind: CalendarKind.name });
		const receiver = self.registry(OAuthReturnReceiver);
		const now = self.writable<Now>({ client: "", accounts: [], calendars: [] });
		const connecting = self.writable<Connecting>(null);
		const syncing = self.writable(false);
		const revision = self.writable(0);
		const ended = new AbortController();
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();
		const access = new Map<string, Access>();
		let timer: NodeJS.Timeout | undefined;
		let running: Promise<void> | undefined;
		let again = false;
		let signingIn: AbortController | undefined;

		/** Reads the stored accounts and calendars into `now`, and has the pages ask for their events again. */
		const show = async (ctx: Context): Promise<void> => {
			const [client, accounts, calendars] = await Promise.all([
				store.client({}, ctx),
				store.accounts({}, ctx),
				store.calendars({}, ctx),
			]);
			now.set({
				client: client?.id ?? "",
				accounts: [...accounts],
				calendars: calendars.map(({ account, calendar, name, primary, shown }) => ({
					account,
					calendar,
					name,
					primary,
					shown,
				})),
			});
			revision.set(revision.value + 1);
		};
		/** The Calendar item, made as its kind registers: what the secrets are kept for. */
		const thing = async (ctx: Context): Promise<ThingId> => {
			await until(item.thing, (id) => id !== "", ctx);
			return item.thing.value as ThingId;
		};
		const secret = async (token: string, ctx: Context): Promise<string> =>
			withSecret(secrets, { thing: await thing(ctx), token }, (bytes) => new TextDecoder().decode(bytes), ctx);
		const keep = async (value: string, ctx: Context): Promise<string> =>
			secrets.put({ thing: await thing(ctx), value: new TextEncoder().encode(value) }, ctx);
		const forget = async (token: string, ctx: Context): Promise<void> => {
			await secrets.remove({ thing: await thing(ctx), token }, ctx);
		};
		const clientNow = async (ctx: Context): Promise<Client> => {
			const row = await store.client({}, ctx);
			if (row === null) throw new GoogleError("client", "no OAuth client is set");
			return { id: row.id, secret: await secret(row.token, ctx) };
		};
		const accessOf = async (account: string, ctx: Context): Promise<string> => {
			const held = access.get(account);
			if (held !== undefined && held.expiresAt > Date.now()) return held.token;
			const token = await store.signIn({ account }, ctx);
			if (token === null) throw new GoogleError("sign-in", "the account is gone");
			const fresh = await google.refresh(await clientNow(ctx), await secret(token, ctx), ended.signal);
			access.set(account, fresh);
			return fresh.token;
		};

		/** Syncs one calendar: what changed, or all of it when it is new, a day old, or its sync token ran out. */
		const syncCalendar = async (row: Synced, ctx: Context): Promise<boolean> => {
			const { account, calendar } = row;
			const token = await accessOf(account, ctx);
			if (row.syncToken !== "" && Date.now() - row.fullAt < FULL_EVERY_MS) {
				try {
					const changed = await google.events(row, { since: row.syncToken }, token, ended.signal);
					await store.setEvents({ account, calendar, ...changed, full: null }, ctx);
					return changed.events.length + changed.gone.length > 0;
				} catch (error) {
					if (!(error instanceof GoogleError && error.problem === "gone")) throw error;
				}
			}
			const full = monthsAt(Date.now());
			const all = await google.events(row, { range: [full.from, full.to] }, token, ended.signal);
			await store.setEvents({ account, calendar, ...all, full }, ctx);
			return true;
		};
		/** Syncs one account; one calendar's failure leaves the others in sync and becomes the account's problem. */
		const syncAccount = async (account: string, ctx: Context): Promise<void> => {
			let problem: Problem | null = null;
			const failed = (error: unknown) => {
				if (ended.signal.aborted) return;
				const kind = error instanceof GoogleError && error.problem !== "gone" ? error.problem : "failed";
				if (kind === "sign-in") access.delete(account);
				if (kind === "failed") reportError("agenda: a calendar sync failed", error, ctx);
				problem ??= kind;
			};
			try {
				const calendars = await google.calendars(await accessOf(account, ctx), ended.signal);
				await store.setCalendars({ account, calendars }, ctx);
				for (const row of await store.calendars({ account }, ctx)) {
					if (!row.shown || ended.signal.aborted) continue;
					await syncCalendar(row, ctx).catch(failed);
				}
			} catch (error) {
				failed(error);
			}
			if (!ended.signal.aborted) await store.setSynced({ account, problem }, ctx);
		};
		const syncAll = async (ctx: Context): Promise<void> => {
			clearTimeout(timer);
			syncing.set(true);
			try {
				do {
					again = false;
					const accounts = await store.accounts({}, ctx);
					await Promise.all(
						accounts.map(async ({ account }) => {
							await syncAccount(account, ctx);
							if (!ended.signal.aborted) await show(ctx);
						}),
					);
				} while (again && !ended.signal.aborted);
			} catch (error) {
				if (!ended.signal.aborted) reportError("agenda: the sync failed", error, ctx);
			}
			if (ended.signal.aborted) return;
			syncing.set(false);
			timer = setTimeout(() => void sync(ctx), EVERY_MS);
		};
		const sync = (ctx: Context): Promise<void> => {
			running ??= syncAll(ctx).finally(() => {
				running = undefined;
			});
			return running;
		};
		/** Syncs after a change: a sync under way may have passed it, so it goes round once more. */
		const syncChange = async (): Promise<void> => {
			const ctx = await live.promise;
			await show(ctx);
			again = running !== undefined;
			void sync(ctx);
		};

		/** Whether the account `email` was let mark its mail as read. */
		const writes = async (email: string, ctx: Context): Promise<boolean> => {
			const account = now.value.accounts.find((one) => one.email === email)?.account;
			return (await mail.boxes({}, ctx)).some((box) => box.account === account && box.write);
		};

		/** Waits for the browser to come back from Google, then keeps the account. */
		const finishSignIn = async (
			back: Promise<{ readonly code: string } | null>,
			{ verifier, redirect, attempt }: { verifier: string; redirect: string; attempt: AbortController },
			ctx: Context,
		): Promise<void> => {
			const end = (state: Connecting) => {
				if (signingIn !== attempt) return;
				signingIn = undefined;
				connecting.set(state);
			};
			try {
				const returned = await back;
				if (returned === null) {
					end(attempt.signal.aborted ? null : { state: "denied" });
					return;
				}
				const { code } = returned;
				const signedIn = await google.exchange(await clientNow(ctx), { code, verifier, redirect }, attempt.signal);
				if (typeof signedIn === "string") {
					end({ state: signedIn });
					return;
				}
				const { account, email } = signedIn;
				const before = await store.signIn({ account }, ctx);
				const token = await keep(signedIn.refresh, ctx);
				await store.putAccount({ account, email, token }, ctx);
				access.set(account, signedIn.access);
				if (before !== null) await forget(before, ctx);
				// Without the permission the mail kept so far waits for the next sign-in, its marks too.
				if (signedIn.mail) await mail.open({ account, write: signedIn.write }, ctx);
				else await mail.synced({ account, position: null, problem: "sign-in" }, ctx);
				end(signedIn.mail ? null : { state: "no-mail" });
				await syncChange();
			} catch (error) {
				if (ended.signal.aborted) return;
				const wrongClient = error instanceof GoogleError && error.problem === "client";
				if (!wrongClient) reportError("agenda: a sign-in failed", error, ctx);
				end({ state: wrongClient ? "client" : "failed" });
			}
		};

		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				await show(ctx);
				void sync(ctx);
				await untilAborted(ctx);
			} finally {
				ended.abort();
				signingIn?.abort();
				clearTimeout(timer);
			}
		});
		return {
			now: self.derive([now], ([value]) => value),
			connecting: self.derive([connecting], ([value]) => value),
			syncing: self.derive([syncing], ([value]) => value),
			revision: self.derive([revision], ([value]) => value),
			events: async ({ from, to }, ctx) => {
				let partial = false;
				const rows = (await store.calendars({}, ctx)).filter(({ shown, syncToken }) => shown && syncToken !== "");
				const found = await Promise.all(
					rows.map(async (row) => {
						const { account, calendar } = row;
						if (from >= row.from && to <= row.to) return store.events({ account, calendar, from, to }, ctx);
						try {
							const token = await accessOf(account, ctx);
							return (await google.events(row, { range: [from, to] }, token, ended.signal)).events;
						} catch {
							partial = true;
							return store.events({ account, calendar, from, to }, ctx);
						}
					}),
				);
				return { events: found.flat(), partial };
			},
			setClient: async ({ id, secret: value }, ctx) => {
				const before = await store.client({}, ctx);
				await store.setClient({ id, token: await keep(value, ctx) }, ctx);
				if (before !== null) await forget(before.token, ctx);
				access.clear();
				await syncChange();
				return null;
			},
			connect: async ({ email, origin, write }, ctx) => {
				const client = await store.client({}, ctx);
				if (client === null) throw invalid("args", "agenda: set the OAuth client first");
				const handler = receiver.value;
				if (handler === undefined) throw invalid("args", "agenda: Pi's sign-in plugin is not ready; try again");
				signingIn?.abort();
				const attempt = new AbortController();
				const redirect = `${origin}${OAUTH_CALLBACK_PATH}`;
				const { url, state, verifier } = signInPage(
					client.id,
					redirect,
					email,
					write ?? (await writes(email, ctx)),
				);
				const signal = AbortSignal.any([attempt.signal, ended.signal, AbortSignal.timeout(SIGN_IN_MS)]);
				const { response } = handler.expect({ state, redirectUrl: redirect }, signal);
				signingIn = attempt;
				connecting.set({ state: "waiting" });
				void finishSignIn(response, { verifier, redirect, attempt }, await live.promise);
				return url;
			},
			cancelConnect: async () => {
				signingIn?.abort();
				signingIn = undefined;
				connecting.set(null);
				return null;
			},
			setColor: async (args, ctx) => {
				await store.setColor(args, ctx);
				await show(ctx);
				return null;
			},
			setAgents: async (args, ctx) => {
				await store.setAgents(args, ctx);
				await show(ctx);
				return null;
			},
			setShown: async (args, ctx) => {
				await store.setShown(args, ctx);
				await syncChange();
				return null;
			},
			remove: async ({ account }, ctx) => {
				const token = await store.signIn({ account }, ctx);
				if (token === null) return null;
				const refresh = await secret(token, ctx).catch(() => null);
				await store.remove({ account }, ctx);
				await mail.drop({ account }, ctx);
				await briefings.drop({ account }, ctx);
				access.delete(account);
				await forget(token, ctx);
				await show(ctx);
				// Best effort: the sign-in is gone from this Pi either way.
				if (refresh !== null) await google.revoke(refresh, ended.signal).catch(() => {});
				return null;
			},
			token: async ({ account, refused }, ctx) => {
				if (refused !== "" && access.get(account)?.token === refused) access.delete(account);
				try {
					return { token: await accessOf(account, ctx), problem: null };
				} catch (error) {
					if (error instanceof GoogleError && error.problem !== "gone")
						return { token: "", problem: error.problem };
					throw error;
				}
			},
			sync: async () => {
				await sync(await live.promise);
				return null;
			},
		};
	});
	// Held for the plugin's life, so it syncs with no page open.
	contribute(host, agendaPlugin.id("sync-held"), (self) => void self.get(AgendaSync, {}));
}
