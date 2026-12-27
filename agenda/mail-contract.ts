// What the server and the page share for mail: the Mail item of the Personal project, and the owners' object with the
// conversations.
import {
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
import { Problem } from "./contract.ts";
import { messages } from "./messages.ts";
import { agendaPlugin } from "./plugin.ts";

export const MailView = agendaPlugin.view("mail");

/** Mail as an item of the Personal project, opening the Mail page. Only the plugin makes one. */
export const MailPageKind = agendaPlugin.thing("mail-page", {
	version: 1,
	input: obj({}),
	state: {},
	methods: {},
	ticks: { read: { label: messages.message("tickMail"), gives: [], atLeast: viewer } },
});

/** An account whose mail Pi may read. `syncedAt` `null`: its first sync hasn't ended. */
export const MAILBOX = {
	account: str(),
	syncedAt: union([EpochMs, nul()]),
	problem: union([Problem, nul()]),
	/** The inbox's unread conversations. */
	unread: int(),
	/** Whether agents may read it with the mail tools. */
	agents: bool(),
	/** Whether opening its mail here marks it as read in Gmail. */
	write: bool(),
};
export const Mailbox = obj(MAILBOX);
export type Mailbox = Static<typeof Mailbox>;

/** A conversation as lists show it. */
export const Thread = obj({
	account: str(),
	thread: str(),
	at: EpochMs,
	subject: str(),
	snippet: str(),
	/** Who wrote in it, the first first; `""` is the owner. */
	people: arr(str()),
	count: int(),
	unread: bool(),
	inbox: bool(),
	/** The names of the owner's Gmail labels on it: set there by hand or by a filter. */
	tags: arr(str()),
});
export type Thread = Static<typeof Thread>;

export const Person = obj({ name: str(), email: str() });
export type Person = Static<typeof Person>;

export const Attachment = obj({ part: str(), name: str(), mime: str(), size: int() });
export type Attachment = Static<typeof Attachment>;

/** One message in full. One with `html` is shown through `frame`; `text` is `""` then. */
export const Message = obj({
	message: str(),
	at: EpochMs,
	from: Person,
	to: arr(Person),
	cc: arr(Person),
	unread: bool(),
	text: str(),
	/** Whether `text` was cut to size. */
	cut: bool(),
	html: bool(),
	/** Whether its HTML asks for pictures from the web, which tell the sender it was opened. */
	remote: bool(),
	attachments: arr(Attachment),
});
export type Message = Static<typeof Message>;

const Id = str({ min: 1, max: 200, pattern: "^[A-Za-z0-9_.-]+$" });
/** One account, or `""` for all. */
const Which = str({ max: 200 });
export const ThreadsArgs = obj({
	account: Which,
	limit: int({ min: 1, max: 1000 }),
});
export const SearchMailArgs = obj({ text: str({ min: 1, max: 500 }), account: Which });
export const OneThread = obj({ account: Id, thread: Id });
/** `earlier`: how many older messages of a very long conversation are left out. */
export const Conversation = obj({
	subject: str(),
	messages: arr(Message),
	earlier: int(),
	/** The unread messages' ids, those left out too. */
	unread: arr(str()),
});
export type Conversation = Static<typeof Conversation>;
export const Found = obj({ threads: arr(Thread), partial: bool() });

/** The mail of the accounts, for owners. All it changes at Google is whether messages are read, where it may. */
export const Mail = agendaPlugin.remote("mail", {
	version: 4,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		boxes: arr(Mailbox),
		syncing: bool(),
		/** Rises when conversations change: the page asks for its lists again. */
		revision: int(),
	},
	methods: {
		threads: method(ThreadsArgs, obj({ threads: arr(Thread), more: bool() })),
		/** Asks Google itself, all of the mail; `partial`: an account couldn't be asked. */
		search: method(SearchMailArgs, Found),
		thread: method(OneThread, Conversation),
		setAgents: method(obj({ account: Id, on: bool() })),
		/** Marks messages as read or unread, in Gmail too; refused for an account Pi may only read. */
		setUnread: method(obj({ account: Id, messages: arr(Id, { max: 1000 }), unread: bool() })),
		/** The address a message's HTML shows from, for one load; `images`: with its pictures from the web. */
		frame: method(obj({ account: Id, message: Id, images: bool() }), str()),
		/** The address an attachment downloads from, once. */
		download: method(obj({ account: Id, message: Id, part: Id }), str()),
		sync: method(),
	},
});

/** A conversation as the agents' tools name it: its account, the time of the last message seen, and its id. */
export const Named = str({ min: 3, max: 420, pattern: "^[A-Za-z0-9_-]+\\.\\d+\\.[A-Za-z0-9_-]+$" });
export const AgentMail = obj({
	/** Names it as it was then. */
	conversation: str(),
	account: str(),
	at: str(),
	from: arr(str()),
	subject: str(),
	snippet: str(),
	messages: int(),
	unread: bool(),
	/** The person's own Gmail labels on it, often set by a filter of theirs. */
	tags: opt(arr(str())),
	/** Hints about the last message: the person wrote it; it names them in To; it is a newsletter, list or automatic. */
	mine: bool(),
	direct: bool(),
	bulk: bool(),
});
export type AgentMail = Static<typeof AgentMail>;
export const MailListArgs = obj({
	/** Only those with something unread. */
	unread: opt(bool()),
	days: opt(int({ min: 1, max: 90 })),
	limit: opt(int({ min: 1, max: 100 })),
});
export const MailListed = obj({
	now: str(),
	accounts: arr(str()),
	/** Accounts whose mail the owner keeps from agents. */
	accountsOff: int(),
	conversations: arr(AgentMail),
	more: bool(),
});
export type MailListed = Static<typeof MailListed>;
export const MailReadArgs = obj({ conversation: Named });
export const MailRead = obj({
	conversation: str(),
	subject: str(),
	/** How many older messages are left out. */
	earlier: int(),
	messages: arr(
		obj({
			from: str(),
			to: str(),
			cc: str(),
			at: str(),
			text: str(),
			cut: bool(),
			attachments: arr(str()),
		}),
	),
});
export type MailRead = Static<typeof MailRead>;
/** The briefing on the dashboard, its lines that still matter; `briefing` `null`: none was written yet. */
export const BriefingRead = obj({
	briefing: union([
		obj({
			at: str(),
			headline: str(),
			lines: arr(
				obj({
					section: oneOf("new", "missed", "soon"),
					title: str(),
					text: str(),
					when: opt(str()),
					conversation: opt(str()),
					event: opt(str()),
				}),
			),
			/** The new mail then that no line is about, and how many more there were. */
			notMentioned: arr(obj({ conversation: str(), from: arr(str()), subject: str() })),
			more: int(),
		}),
		nul(),
	]),
});
export type BriefingRead = Static<typeof BriefingRead>;

/**
 * The mail tools: where one is, the agents of the sessions there and below may read the mail of the accounts their
 * owner turned on, and the briefing. Nothing changes at Google. Only the plugin makes one.
 */
export const MailToolsKind = agendaPlugin.thing("mail-tools", {
	version: 4,
	input: obj({}),
	state: {},
	methods: {
		briefing: method(obj({}), BriefingRead),
		list: method(MailListArgs, MailListed),
		open: method(MailReadArgs, MailRead),
	},
	ticks: {
		read: { label: messages.message("tickMailTools"), gives: [], atLeast: viewer },
		use: {
			label: messages.message("tickMailUse"),
			for: "agents",
			gives: ["read", "briefing", "list", "open"],
			atLeast: viewer,
		},
	},
});
