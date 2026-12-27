// What the server and the page share: the calendar item, and the owners' object with the accounts and their events.
import {
	admin,
	agentTool,
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { agendaPlugin } from "./plugin.ts";

/** The Calendar page, and the same page as the view of the Calendar item. */
export const CalendarApp = agendaPlugin.app("calendar");
export const CalendarView = agendaPlugin.view("calendar");

/** The dashboard: the Personal project's own view. */
export const DashboardView = agendaPlugin.view("dashboard");

/**
 * The Personal project: a place for sessions whose agents may read the calendar, opening on the dashboard. Made once
 * for the Pi's owner, or by an owner from + New: with its session defaults, the calendar's page and its tools.
 */
export const Personal = agendaPlugin.workspace("personal", {
	leaf: false,
	make: { atLeast: admin, for: "people" },
	input: obj({}),
});

/** The calendar as an item of the Personal project, opening the Calendar page. Only the plugin makes one. */
export const CalendarPageKind = agendaPlugin.thing("page", {
	version: 1,
	input: obj({}),
	state: {},
	methods: {},
	ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: viewer } },
});

/** The Chat page as an item of the Personal project: where a session there starts. Only the plugin makes one. */
export const ChatPageKind = agendaPlugin.thing("chat-page", {
	version: 1,
	input: obj({}),
	state: {},
	methods: {},
	ticks: { read: { label: messages.message("tickChat"), gives: [], atLeast: viewer } },
});
export const ChatView = agendaPlugin.view("chat");

/**
 * What the Google sign-ins are kept for: one in Pi. It holds nothing itself; the page asks `Agenda`, which lets in
 * owners only.
 */
export const CalendarKind = agendaPlugin.thing("calendar", {
	version: 1,
	seed: { name: "Calendar", input: {} },
	input: obj({}),
	state: {},
	methods: {},
	ticks: { read: { label: messages.message("tickRead"), gives: [], atLeast: admin } },
});

/** How many account colors there are (`data-color`, calendar.module.css). */
export const COLORS = 8;

/** Why an account's last sync failed: sign in again, the OAuth client is wrong, the API is off, or anything else. */
export const Problem = oneOf("sign-in", "client", "api-off", "failed");
export type Problem = Static<typeof Problem>;

/** A signed-in Google account; `account` is Google's id of it. */
export const Account = obj({
	account: str(),
	email: str(),
	color: int(),
	syncedAt: union([EpochMs, nul()]),
	problem: union([Problem, nul()]),
	/** Whether agents may read its events with the calendar tools. */
	agents: bool(),
});
export type Account = Static<typeof Account>;

/** One calendar of an account; only a `shown` one is synced. */
export const Calendar = obj({
	account: str(),
	calendar: str(),
	name: str(),
	primary: bool(),
	shown: bool(),
});
export type Calendar = Static<typeof Calendar>;

/** Someone's answer to an invitation; `none`: not answered yet, or nobody was asked. */
export const Answer = oneOf("yes", "maybe", "no", "none");
export type Answer = Static<typeof Answer>;

export const Guest = obj({ email: str(), name: str(), answer: Answer });
export type Guest = Static<typeof Guest>;

/**
 * An event, or one time of a repeating one. An all-day event's `start` and `end` are its dates at midnight UTC, `end`
 * the day after its last.
 */
export const CalendarEvent = obj({
	account: str(),
	calendar: str(),
	event: str(),
	title: str(),
	allDay: bool(),
	start: EpochMs,
	end: EpochMs,
	location: str(),
	description: str(),
	/** Its page at Google, and its video call: https addresses, `""` when there is none. */
	link: str(),
	call: str(),
	/** The owner's own answer. */
	answer: Answer,
	tentative: bool(),
	repeats: bool(),
	/** Whether it takes up its time: Google's "Busy", not "Free". */
	busy: bool(),
	guests: arr(Guest),
});
export type CalendarEvent = Static<typeof CalendarEvent>;

/** The sign-in under way: waiting for the browser to come back, or why the last one failed. */
export const Connecting = union([
	nul(),
	obj({ state: oneOf("waiting", "denied", "no-calendar", "no-mail", "no-token", "client", "failed") }),
]);
export type Connecting = Static<typeof Connecting>;

const OneCalendar = { account: str({ max: 200 }), calendar: str({ max: 1000 }) };

/** The accounts and their events, for owners. */
export const Agenda = agendaPlugin.remote("agenda", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The OAuth client's id, `""` while none is set. */
		client: str(),
		accounts: arr(Account),
		calendars: arr(Calendar),
		connecting: Connecting,
		syncing: bool(),
		/** Rises when events change: the page asks for its events again. */
		revision: int(),
	},
	methods: {
		/** The events from `from` to `to`; `partial`: a calendar outside its synced months could not be asked. */
		events: method(obj({ from: EpochMs, to: EpochMs }), obj({ events: arr(CalendarEvent), partial: bool() })),
		/** The redirect address the OAuth client needs for a page opened as the caller's is. */
		redirect: method(obj({}), str()),
		setClient: method(
			obj({
				id: str({ min: 1, max: 500, pattern: "^\\S+$" }),
				secret: str({ min: 1, max: 500, pattern: "^\\S+$" }),
			}),
		),
		/**
		 * Starts signing in an account (a known one again, by its `email`); answers Google's page to open.
		 * `write`: whether Pi may mark its mail as read; as before when left out.
		 */
		connect: method(obj({ email: str({ max: 500 }), write: opt(bool()) }), str()),
		cancelConnect: method(),
		setColor: method(obj({ account: OneCalendar.account, color: int({ min: 0, max: COLORS - 1 }) })),
		setAgents: method(obj({ account: OneCalendar.account, on: bool() })),
		setShown: method(obj({ ...OneCalendar, shown: bool() })),
		/** Forgets an account: its events, its sign-in, and Google's grant. */
		remove: method(obj({ account: OneCalendar.account })),
		/** Syncs every account now; a sync already running is joined. */
		sync: method(),
	},
});

const LISTED = {
	event: str(),
	title: str(),
	start: str(),
	end: str(),
	allDay: bool(),
	account: str(),
	location: opt(str()),
	/** Only when it is not a plain accepted one. */
	answer: opt(Answer),
};
/** An event as the agents' tools list it: short, its times in the server's zone. */
export const ListedEvent = obj(LISTED);
export type ListedEvent = Static<typeof ListedEvent>;

/** What every answer to an agent says: whose events these are, and what may be missing. */
const ANSWERED = {
	/** The server's time zone, and the time there now. */
	zone: str(),
	now: str(),
	accounts: arr(str()),
	/** Accounts the owner keeps from agents: their events are left out. */
	accountsOff: int(),
};
export const Listed = obj({ ...ANSWERED, events: arr(ListedEvent), more: int(), partial: bool() });
export type Listed = Static<typeof Listed>;
export const Detail = obj({
	...LISTED,
	calendar: str(),
	description: str(),
	call: str(),
	link: str(),
	repeats: bool(),
	guests: arr(Guest),
});
export type Detail = Static<typeof Detail>;
export const Slot = obj({ start: str(), end: str(), minutes: int() });
export const FreeTime = obj({ ...ANSWERED, free: arr(Slot), more: int(), partial: bool() });
export type FreeTime = Static<typeof FreeTime>;

/** A day ("2026-01-31") or a time ("2026-01-31T09:00", with or without an offset), in the server's zone. */
export const When = str({ min: 10, max: 40 });
const Clock = str({ pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" });
export const ListArgs = obj({ from: When, to: When });
export const SearchArgs = obj({ text: str({ min: 1, max: 200 }), from: opt(When), to: opt(When) });
export const EventId = str({ min: 1, max: 100 });
export const EventArgs = obj({ event: EventId });
export const FreeArgs = obj({
	from: When,
	to: When,
	minutes: opt(int({ min: 5, max: 1440 })),
	dayStart: opt(Clock),
	dayEnd: opt(Clock),
});

/**
 * The calendar tools: where one is, the agents of the sessions there and below may read the calendars of the accounts
 * their owner turned on. Only the plugin makes one, with the Personal project, so no one else gives agents an owner's
 * calendar.
 */
export const CalendarToolsKind = agendaPlugin.thing("tools", {
	version: 1,
	input: obj({}),
	state: {},
	methods: {
		list: method(ListArgs, Listed),
		search: method(SearchArgs, Listed),
		event: method(EventArgs, Detail),
		free: method(FreeArgs, FreeTime),
	},
	ticks: {
		read: { label: messages.message("tickTools"), gives: [], atLeast: viewer },
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "list", "search", "event", "free"],
			atLeast: viewer,
		},
	},
});
/** A tool's name as agents see it. */
export const calendarTool = (name: string) => agentTool(CalendarToolsKind.name, name);
