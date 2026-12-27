// What the mail tools answer: conversations of the accounts their owner turned on for agents, short in a list and as
// plain words one at a time. Nothing changes at Google.
import {
	type Ctx,
	epochNow,
	epochOf,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { iso } from "./agent-calendar.ts";
import type { AgentMail, MailListArgs, MailListed, MailRead, Person, Thread } from "./mail-contract.ts";
import type { MailStore } from "./mail-store.ts";
import type { MailSync } from "./mail-sync.ts";
import type { AgendaSync } from "./sync.ts";

const DAYS = 7;
const LISTED = 50;
const DAY_MS = 86_400_000;
/** What an agent gets of a conversation: its last messages, and so much text of each and of all. */
const MESSAGES = 10;
const MESSAGE_CHARS = 8000;
const ALL_CHARS = 30_000;

/** What the tools read through. */
export type MailRefs = {
	readonly agenda: Reference<typeof AgendaSync>;
	readonly sync: Reference<typeof MailSync>;
	readonly store: Reference<typeof MailStore>;
};
type ServerCtx = Ctx<PiRoamPrincipal>;

/** The accounts whose mail agents may read, with their addresses. */
export function accountsOn({ agenda, sync }: MailRefs): Map<string, string> {
	const on = new Set(sync.boxes.value.filter(({ agents }) => agents).map(({ account }) => account));
	const { accounts } = agenda.now.value;
	return new Map(accounts.filter(({ account }) => on.has(account)).map(({ account, email }) => [account, email]));
}

export async function listMail(
	refs: MailRefs,
	{ unread = false, days = DAYS, limit = LISTED }: Static<typeof MailListArgs>,
	ctx: ServerCtx,
): Promise<MailListed> {
	const on = accountsOn(refs);
	const { threads, more } = await refs.store.threads(
		{
			accounts: [...on.keys()],
			unread,
			since: epochOf(Date.now() - days * DAY_MS),
			limit,
		},
		ctx,
	);
	const conversations = await Promise.all(
		threads.map(async (thread) => {
			const last = await refs.store.last({ account: thread.account, thread: thread.thread }, ctx);
			return listed(thread, on.get(thread.account) ?? "", last);
		}),
	);
	return {
		now: iso(epochNow()),
		accounts: [...on.values()],
		accountsOff: refs.agenda.now.value.accounts.length - on.size,
		conversations,
		more,
	};
}

export function listed(
	thread: Thread,
	account: string,
	last: { readonly mine: boolean; readonly direct: boolean; readonly bulk: boolean } | null,
): AgentMail {
	const { at, people, subject, snippet, count, unread, tags } = thread;
	return {
		conversation: nameOf(thread.account, at, thread.thread),
		account,
		at: iso(at),
		from: people.map((name) => name || "me"),
		subject,
		snippet,
		messages: count,
		unread,
		...(tags.length === 0 ? {} : { tags }),
		mine: last?.mine ?? false,
		direct: last?.direct ?? false,
		bulk: last?.bulk ?? false,
	};
}

export async function readMail(refs: MailRefs, conversation: string, ctx: ServerCtx): Promise<MailRead> {
	const { account, thread } = named(refs, conversation);
	const { subject, at, earlier, messages } = await refs.sync.words({ account, thread }, ctx);
	const last = messages.slice(-MESSAGES);
	let left = ALL_CHARS;
	// The newest get their text first.
	const read = last
		.toReversed()
		.map(({ words, from, to, cc, at: sent, attachments }) => {
			const text = words.slice(0, Math.min(MESSAGE_CHARS, left));
			left -= text.length;
			return {
				from: people([from]),
				to: people(to),
				cc: people(cc),
				at: iso(sent),
				text,
				cut: text.length < words.length,
				attachments: attachments.map(({ name }) => name),
			};
		})
		.reverse();
	return {
		conversation: nameOf(account, at, thread),
		subject,
		earlier: earlier + messages.length - last.length,
		messages: read,
	};
}

export const nameOf = (account: string, at: number, thread: string) => `${account}.${at}.${thread}`;

/** The conversation `name` names, refused when agents may not read its account. */
export function named(refs: MailRefs, name: string) {
	const [account = "", at = "", thread = ""] = name.split(".");
	if (!accountsOn(refs).has(account)) throw forbidden("agenda: this account's mail is off for agents");
	return { account, thread, upTo: epochOf(Number(at)) };
}

const people = (all: readonly Person[]) =>
	all.map(({ name, email }) => (name === "" ? email : `${name} <${email}>`)).join(", ");
