// What the server, the page and the agents share for the daily briefing: what it says, the owners' object with it, the
// tools of the agents that write it, and the project they run in.
import {
	admin,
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
import { Detail, EventArgs, EventId, ListedEvent, When } from "./contract.ts";
import { AgentMail, MailRead, MailReadArgs, Named, Thread } from "./mail-contract.ts";
import { messages } from "./messages.ts";
import { agendaPlugin } from "./plugin.ts";

/** Where a line stands: what came in, what was perhaps overlooked, and what is coming up. */
export const Section = oneOf("new", "missed", "soon");
export type Section = Static<typeof Section>;

/** The conversation a line is about, as it was: `at` is its last message seen. */
export const MailRef = obj({ account: str(), thread: str(), at: EpochMs });
export type MailRef = Static<typeof MailRef>;
export const EventRef = obj({
	account: str(),
	calendar: str(),
	event: str(),
	/** Its id in the calendar tools. */
	id: str(),
	start: EpochMs,
	end: EpochMs,
});
export type EventRef = Static<typeof EventRef>;

export const Line = obj({
	line: str(),
	section: Section,
	/** `""` on lines from before they had one: `text` says it all then. */
	title: str(),
	/** What more there is to say; may be `""`. */
	text: str(),
	/** The day, or the time, it is about; `null`: none. */
	when: union([EpochMs, nul()]),
	mail: union([MailRef, nul()]),
	event: union([EventRef, nul()]),
	/** When it stops mattering; `null`: no such time. */
	until: union([EpochMs, nul()]),
});
export type Line = Static<typeof Line>;

/** A briefing as kept: about the mail that came after `since`, up to `upTo`. */
export const Briefing = obj({
	at: EpochMs,
	since: EpochMs,
	upTo: EpochMs,
	headline: str(),
	lines: arr(Line),
	/** The other new conversations, which no line is about. */
	others: arr(MailRef),
});
export type Briefing = Static<typeof Briefing>;

/** A briefing as shown: only the lines that still matter. */
export const ShownLine = obj({
	line: str(),
	section: Section,
	title: str(),
	text: str(),
	when: union([EpochMs, nul()]),
	thread: union([Thread, nul()]),
	event: union([EventRef, nul()]),
});
export type ShownLine = Static<typeof ShownLine>;
export const Shown = obj({ at: EpochMs, headline: str(), lines: arr(ShownLine), others: arr(Thread) });
export type Shown = Static<typeof Shown>;

/** How the last run went. */
export const Checked = obj({
	at: EpochMs,
	/**
	 * An agent `started`, or one was still `working`; the briefing is `written`, or the agent `left` without it; `off`:
	 * no account's mail or calendars are on for agents.
	 */
	result: oneOf("started", "working", "written", "left", "off"),
	/** Whether a person should look: `left` or `off`. */
	problem: bool(),
});
export type Checked = Static<typeof Checked>;
export const RULES_CHARS = 4000;
export const Settings = obj({ rules: str({ max: RULES_CHARS }) });
export type Settings = Static<typeof Settings>;

/** The daily briefing, for owners. */
export const Briefings = agendaPlugin.remote("briefings", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The last run since Pi started. */
		checked: union([Checked, nul()]),
		/** Rises when the briefing or the mail changes: the page asks for it again. */
		revision: int(),
	},
	methods: {
		now: method(obj({}), union([Shown, nul()])),
		/** Has an agent write it now; answers once that started. */
		write: method(obj({}), Checked),
		/** Takes a line away, and keeps later briefings from telling the same again. */
		dismiss: method(obj({ line: str({ max: 100 }) })),
		settings: method(obj({}), Settings),
		/** What its agents go by, `""` for the first rules. */
		setSettings: method(obj({ rules: str({ max: RULES_CHARS }) })),
	},
});

/** What a briefing is written from. Its mail is as it was when the run began. */
export const Gathered = obj({
	now: str(),
	zone: str(),
	/** The new mail is what came since then. */
	since: str(),
	newMail: arr(AgentMail),
	/** How many more came than `newMail` holds. */
	moreMail: int(),
	/** Older conversations whose last message is somebody else's: perhaps overlooked. */
	waiting: arr(AgentMail),
	/** The events of today and the next days. */
	events: arr(ListedEvent),
	/** Events the person wants no line about. */
	quietEvents: arr(str()),
	/** Whether a calendar couldn't be reached. */
	partial: bool(),
	/** Accounts whose mail, or calendars, the owner keeps from agents. */
	mailOff: int(),
	calendarsOff: int(),
	/** What the briefing of an earlier day said. */
	last: union([
		obj({
			at: str(),
			headline: str(),
			lines: arr(
				obj({
					section: Section,
					title: str(),
					text: str(),
					when: opt(str()),
					conversation: opt(str()),
					event: opt(str()),
				}),
			),
		}),
		nul(),
	]),
});
export type Gathered = Static<typeof Gathered>;
export const PublishArgs = obj({
	headline: str({ min: 1, max: 220 }),
	lines: arr(
		obj({
			section: Section,
			title: str({ min: 1, max: 80 }),
			text: str({ max: 220 }),
			when: opt(When),
			conversation: opt(Named),
			event: opt(EventId),
			until: opt(When),
		}),
		{ max: 12 },
	),
});
export const Published = obj({ at: str() });

/**
 * The tools of the agents that write briefings. With them comes a gate that refuses every other tool (worker.ts): one
 * part gives both, so there is no mail without the gate. Named from when these agents only went through mail.
 */
export const RunToolsKind = agendaPlugin.thing("mail-run-tools", {
	version: 3,
	input: obj({}),
	state: {},
	methods: {
		gather: method(obj({}), Gathered),
		open: method(MailReadArgs, MailRead),
		event: method(EventArgs, Detail),
		publish: method(PublishArgs, Published),
	},
	ticks: {
		read: { label: messages.message("tickRunTools"), gives: [], atLeast: viewer },
		use: {
			label: messages.message("tickRunUse"),
			for: "agents",
			gives: ["read", "gather", "open", "event", "publish"],
			atLeast: viewer,
		},
	},
});

export const RunsView = agendaPlugin.view("mail-runs");

/**
 * The project of the sessions that write briefings, in the Personal one. Quiet: nothing from above reaches its agents
 * but what they can't work without (briefing-runs.ts). Only the plugin makes one.
 */
export const Runs = agendaPlugin.workspace("mail-runs", { leaf: false, input: obj({}), showsThings: false });

/**
 * Writing the briefing, one in Pi, for a schedule to call: `write` answers once it is written, or its agent ended
 * without it (`last.problem`). Named from when it checked for new mail. Only admins see how it went.
 */
export const WriterKind = agendaPlugin.thing("mail-check", {
	version: 2,
	seed: { name: "Mail check", input: {} },
	input: obj({}),
	state: { last: union([Checked, nul()]) },
	methods: { write: method(obj({}), Checked) },
	ticks: {
		read: { label: messages.message("tickWriter"), gives: [], atLeast: viewer },
		run: { label: messages.message("tickWrite"), for: "people", gives: ["read", "last", "write"], atLeast: admin },
	},
});
