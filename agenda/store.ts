// The accounts, their calendars and the synced events as stored. It checks no caller: the owners' object does. The
// Google sign-ins are not here, only the tokens Secrets keeps them under.
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gte,
	int,
	json,
	lt,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	query,
	type Static,
	str,
	type Tx,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Account, type Answer, CalendarEvent, COLORS, Guest, Problem } from "./contract.ts";
import { agendaPlugin } from "./plugin.ts";

/** A calendar with how far it is synced; `syncToken` `""`: not yet. */
export const Synced = obj({
	account: str(),
	calendar: str(),
	name: str(),
	primary: bool(),
	shown: bool(),
	syncToken: str(),
	/** The time its events were last read in full, and the range they were read for. */
	fullAt: int(),
	from: int(),
	to: int(),
});
export type Synced = Static<typeof Synced>;

const ClientRow = obj({ id: str(), token: str() });
const OneAccount = obj({ account: str() });
const Found = obj({ calendar: str(), name: str(), primary: bool(), shown: bool() });

export const AgendaStore = agendaPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		client: method(obj({}), union([ClientRow, nul()])),
		setClient: method(ClientRow),
		accounts: method(obj({}), arr(Account)),
		/** The token of the account's sign-in in Secrets; `null`: no such account. */
		signIn: method(OneAccount, union([str(), nul()])),
		/** Adds an account, or gives a known one its new sign-in. */
		putAccount: method(obj({ account: str(), email: str(), token: str() })),
		setColor: method(obj({ account: str(), color: int() })),
		setAgents: method(obj({ account: str(), on: bool() })),
		/** The workspace something was made in at the start, under its name; `null`: not made yet. */
		made: method(obj({ name: str() }), union([WorkspaceId, nul()])),
		setMade: method(obj({ name: str(), workspace: WorkspaceId })),
		setSynced: method(obj({ account: str(), problem: union([Problem, nul()]) })),
		remove: method(OneAccount),
		calendars: method(obj({ account: opt(str()) }), arr(Synced)),
		/** Keeps the calendars Google listed: new ones as Google shows them, known ones as the owner set them. */
		setCalendars: method(obj({ account: str(), calendars: arr(Found) })),
		setShown: method(obj({ account: str(), calendar: str(), shown: bool() })),
		/** Saves a sync's events: all of the calendar's (`full`: its range) or what changed. Ignored once it is not shown. */
		setEvents: method(
			obj({
				account: str(),
				calendar: str(),
				syncToken: str(),
				full: union([obj({ from: int(), to: int() }), nul()]),
				events: arr(CalendarEvent),
				gone: arr(str()),
			}),
		),
		events: method(obj({ account: str(), calendar: str(), from: int(), to: int() }), arr(CalendarEvent)),
	},
});

const Clients = agendaPlugin.table("clients", {
	version: 1,
	columns: { name: str(), id: str(), token: str() },
	key: ["name"],
});

// Version 1 of the next three: stores and backups hold it, so it stays as it was.
export const AccountsV1 = agendaPlugin.table("accounts", {
	version: 1,
	columns: {
		account: str(),
		email: str(),
		token: str(),
		color: int(),
		addedAt: EpochMs,
		syncedAt: json(union([EpochMs, nul()]), { version: 1 }),
		problem: json(union([Problem, nul()]), { version: 1 }),
	},
	key: ["account"],
});

export const CalendarsV1 = agendaPlugin.table("calendars", {
	version: 1,
	columns: {
		account: str(),
		calendar: str(),
		name: str(),
		primary: bool(),
		shown: bool(),
		syncToken: str(),
		fullAt: int(),
		from: int(),
		to: int(),
	},
	key: ["account", "calendar"],
});

export const EventsV1 = agendaPlugin.table("events", {
	version: 1,
	columns: {
		account: str(),
		calendar: str(),
		event: str(),
		title: str(),
		allDay: bool(),
		start: EpochMs,
		end: EpochMs,
		location: str(),
		description: str(),
		link: str(),
		call: str(),
		answer: str<Answer>(),
		tentative: bool(),
		repeats: bool(),
		guests: json(arr(Guest), { version: 1 }),
	},
	key: ["account", "calendar", "event"],
	indexes: { by_end: ["account", "calendar", "end"] },
});

// Version 2: which accounts agents may read, and whether an event takes up its time. The calendars are read in full
// again, so the events there already get theirs.
const Accounts = evolveTable(AccountsV1, (t) => t.add("agents", bool({ default: false })));
const Calendars = evolveTable(CalendarsV1, (t) => t.update({ set: () => ({ fullAt: 0 }) }));
const Events = evolveTable(EventsV1, (t) => t.add("busy", bool({ default: true })));

/** What was made at the start, once (the Personal project, its Mail page): one deleted since is not made again. */
const Made = agendaPlugin.table("made", {
	version: 1,
	columns: { name: str(), workspace: WorkspaceId },
	key: ["name"],
});

const NOT_SYNCED = { syncToken: "", fullAt: 0, from: 0, to: 0 };

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AgendaStore, (_params, self) => {
		const clients = self.table(Clients);
		const accounts = self.table(Accounts);
		const calendars = self.table(Calendars);
		const events = self.table(Events);
		const made = self.table(Made);
		const allAccounts = async (tx: Tx) => {
			const found = [];
			for await (const row of tx.rows(
				accounts,
				query(Accounts).orderBy((t) => t.addedAt, "asc"),
			))
				found.push(row);
			return found;
		};
		const calendarsOf = async (tx: Tx, account: string) => {
			const found: Synced[] = [];
			const own = query(Calendars).where((t) => eq(t.account, account));
			for await (const row of tx.rows(calendars, own)) found.push(row);
			return found;
		};
		const dropEvents = (tx: Tx, account: string, calendar: string) =>
			tx.deleteWhere(events, (t) => and(eq(t.account, account), eq(t.calendar, calendar)));
		return {
			client: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(clients, { name: "google" });
					return row === undefined ? null : { id: row.id, token: row.token };
				}, ctx),
			setClient: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(clients, { name: "google", ...row });
					return null;
				}, ctx),
			accounts: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(await allAccounts(tx)).map(({ account, email, color, syncedAt, problem, agents }) => ({
							account,
							email,
							color,
							syncedAt,
							problem,
							agents,
						})),
					ctx,
				),
			signIn: ({ account }, ctx) => self.tx(async (tx) => (await tx.get(accounts, { account }))?.token ?? null, ctx),
			putAccount: ({ account, email, token }, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(accounts, { account });
					if (there !== undefined) {
						tx.put(accounts, { ...there, email, token, problem: null });
						return null;
					}
					const used = new Set((await allAccounts(tx)).map(({ color }) => color));
					const free = Array.from({ length: COLORS }, (_none, at) => at).find((color) => !used.has(color));
					const color = free ?? used.size % COLORS;
					tx.put(accounts, {
						account,
						email,
						token,
						color,
						addedAt: epochNow(),
						syncedAt: null,
						problem: null,
						agents: false,
					});
					return null;
				}, ctx),
			setColor: ({ account, color }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(accounts, { account })) !== undefined) tx.update(accounts, { account }, { color });
					return null;
				}, ctx),
			setAgents: ({ account, on }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(accounts, { account })) !== undefined)
						tx.update(accounts, { account }, { agents: on });
					return null;
				}, ctx),
			made: ({ name }, ctx) => self.tx(async (tx) => (await tx.get(made, { name }))?.workspace ?? null, ctx),
			setMade: ({ name, workspace }, ctx) =>
				self.tx(async (tx) => {
					tx.put(made, { name, workspace });
					return null;
				}, ctx),
			setSynced: ({ account, problem }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(accounts, { account });
					if (row === undefined) return null;
					tx.put(accounts, { ...row, problem, syncedAt: problem === null ? epochNow() : row.syncedAt });
					return null;
				}, ctx),
			remove: ({ account }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(accounts, { account });
					tx.deleteWhere(calendars, (t) => eq(t.account, account));
					tx.deleteWhere(events, (t) => eq(t.account, account));
					return null;
				}, ctx),
			calendars: ({ account }, ctx) =>
				self.tx(async (tx) => {
					if (account !== undefined) return calendarsOf(tx, account);
					const found: Synced[] = [];
					for (const row of await allAccounts(tx)) found.push(...(await calendarsOf(tx, row.account)));
					return found;
				}, ctx),
			setCalendars: ({ account, calendars: listed }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(accounts, { account })) === undefined) return null;
					const known = new Map((await calendarsOf(tx, account)).map((row) => [row.calendar, row]));
					for (const { calendar, name, primary, shown } of listed) {
						const there = known.get(calendar);
						known.delete(calendar);
						if (there === undefined) {
							tx.put(calendars, { account, calendar, name, primary, shown, ...NOT_SYNCED });
						} else if (there.name !== name || there.primary !== primary) {
							tx.put(calendars, { ...there, name, primary });
						}
					}
					for (const calendar of known.keys()) {
						tx.delete(calendars, { account, calendar });
						dropEvents(tx, account, calendar);
					}
					return null;
				}, ctx),
			setShown: ({ account, calendar, shown }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(calendars, { account, calendar });
					if (row === undefined || row.shown === shown) return null;
					tx.put(calendars, { ...row, shown, ...NOT_SYNCED });
					if (!shown) dropEvents(tx, account, calendar);
					return null;
				}, ctx),
			setEvents: ({ account, calendar, syncToken, full, events: changed, gone }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(calendars, { account, calendar });
					if (row === undefined || !row.shown) return null;
					const range = full ?? row;
					if (full !== null) dropEvents(tx, account, calendar);
					for (const event of gone) tx.delete(events, { account, calendar, event });
					for (const event of changed) {
						// A change may be of a time outside the synced months, or move one out of them.
						if (event.start < range.to && event.end >= range.from) tx.put(events, event);
						else if (full === null) tx.delete(events, { account, calendar, event: event.event });
					}
					const at = full === null ? {} : { from: full.from, to: full.to, fullAt: epochNow() };
					tx.put(calendars, { ...row, syncToken, ...at });
					return null;
				}, ctx),
			events: ({ account, calendar, from, to }, ctx) =>
				self.tx(async (tx) => {
					const found: CalendarEvent[] = [];
					const rows = query(Events)
						.where((t) =>
							and(
								eq(t.account, account),
								eq(t.calendar, calendar),
								gte(t.end, from as EpochMs),
								lt(t.start, to as EpochMs),
							),
						)
						.orderBy((t) => t.end, "asc");
					for await (const row of tx.rows(events, rows)) found.push(row);
					return found;
				}, ctx),
		};
	});
}
