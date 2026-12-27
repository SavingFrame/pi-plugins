// A message as Gmail sends it, as the plugin keeps and shows it, and conversations made of messages. All of it is other
// people's: text is cut to a size, and HTML only ever goes to the page's sandboxed frame (mail-frame.ts).
import { arr, bool, EpochMs, epochOf, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { records } from "./gmail.ts";
import type { Attachment, Message, Person, Thread } from "./mail-contract.ts";
import { decoded, plainText, record, text } from "./parse.ts";

const LINE_CHARS = 500;
const TEXT_CHARS = 50_000;
const PEOPLE = 100;
/** More than an agent gets of one message (agent-mail.ts), so it can say that it was cut. */
const WORDS_CHARS = 30_000;

type Raw = Record<string, unknown>;

/** What is kept of a message: enough to list its conversation, no body. */
export const Head = obj({
	account: str(),
	message: str(),
	thread: str(),
	at: EpochMs,
	from: str(),
	name: str(),
	subject: str(),
	snippet: str(),
	/** The owner wrote it; it names the owner in To; it went to many or was sent by a program. */
	mine: bool(),
	direct: bool(),
	bulk: bool(),
	inbox: bool(),
	unread: bool(),
	/** The ids of the owner's own labels on it; left out: none, or read before they were kept. */
	tags: opt(arr(str())),
});
export type Head = Static<typeof Head>;

const HIDDEN = ["TRASH", "SPAM", "DRAFT", "CHAT"];
/** Gmail's own labels, such as `INBOX` or `YELLOW_STAR`; an owner's has an id such as `Label_12`. */
const GMAILS = /^[A-Z_]+$/;
const BULK_LABELS = ["CATEGORY_PROMOTIONS", "CATEGORY_SOCIAL", "CATEGORY_FORUMS"];
const NO_REPLY =
	/^(?:[^@]*[._+-])?(?:no|do-?not|donot)[._-]?reply(?:[._+-][^@]*)?@|^(?:mailer-daemon|notifications?|bounces?)@/i;

/** The message, or `null` for one lists don't show: a draft, a chat, or one in the bin or in spam. */
export function headOf(
	raw: Raw,
	{ account, email }: { readonly account: string; readonly email: string },
): Head | null {
	const labels = labelsOf(raw);
	const message = text(raw.id);
	if (message === "" || HIDDEN.some((label) => labels.includes(label))) return null;
	const header = headersOf(raw);
	const from = peopleOf(header("from"))[0] ?? { name: "", email: "" };
	const own = email.toLowerCase();
	const automatic = header("auto-submitted").toLowerCase();
	return {
		account,
		message,
		thread: text(raw.threadId) || message,
		at: timeOf(raw),
		from: from.email,
		name: from.name,
		subject: header("subject").slice(0, LINE_CHARS),
		snippet: decoded(text(raw.snippet)).slice(0, LINE_CHARS),
		mine: labels.includes("SENT") || from.email.toLowerCase() === own,
		direct: peopleOf(header("to")).some((one) => one.email.toLowerCase() === own),
		bulk:
			header("list-unsubscribe") !== "" ||
			header("list-id") !== "" ||
			/bulk|list|junk/i.test(header("precedence")) ||
			(automatic !== "" && automatic !== "no") ||
			BULK_LABELS.some((label) => labels.includes(label)) ||
			NO_REPLY.test(from.email),
		inbox: labels.includes("INBOX"),
		unread: labels.includes("UNREAD"),
		tags: labels.map(text).filter((label) => label !== "" && !GMAILS.test(label)),
	};
}

/** The conversation of `heads`, one at least; its `tags` are still ids. */
export function threadOf(heads: readonly Head[]): Thread | null {
	const sorted = heads.toSorted((a, b) => a.at - b.at);
	const [first, last] = [sorted[0], sorted.at(-1)];
	if (first === undefined || last === undefined) return null;
	return {
		account: last.account,
		thread: last.thread,
		at: last.at,
		subject: first.subject,
		snippet: last.snippet,
		people: [...new Set(sorted.map((one) => (one.mine ? "" : one.name || one.from)))],
		count: sorted.length,
		unread: sorted.some((one) => one.unread),
		inbox: sorted.some((one) => one.inbox),
		tags: [...new Set(sorted.flatMap((one) => one.tags ?? []))],
	};
}

/** A message in full: what the page gets, its HTML apart, and where its attachments are at Google. */
export type Full = {
	readonly message: Message;
	readonly subject: string;
	readonly html: string;
	/** Its words alone, for agents. */
	readonly words: string;
	/** Each attachment's id at Google, or its bytes when the message holds them, by its part. */
	readonly files: ReadonlyMap<string, { readonly id: string; readonly data: string }>;
	readonly hidden: boolean;
};

export function fullOf(raw: Raw): Full {
	const header = headersOf(raw);
	const parts = partsOf(record(raw.payload));
	const body = (mime: string) => {
		const part = parts.find((one) => text(one.mimeType) === mime && text(one.filename) === "");
		return part === undefined ? "" : Buffer.from(text(record(part.body).data), "base64url").toString("utf8");
	};
	const html = body("text/html");
	const written = body("text/plain");
	const plain = html === "" ? written : "";
	const files = new Map<string, { id: string; data: string }>();
	const attachments: Attachment[] = [];
	for (const part of parts) {
		const name = text(part.filename);
		const at = text(part.partId);
		if (name === "" || at === "") continue;
		const { attachmentId, data, size } = record(part.body);
		files.set(at, { id: text(attachmentId), data: text(data) });
		attachments.push({
			part: at,
			name: name.slice(0, LINE_CHARS),
			mime: text(part.mimeType),
			size: typeof size === "number" ? size : 0,
		});
	}
	const labels = labelsOf(raw);
	return {
		subject: header("subject").slice(0, LINE_CHARS),
		html,
		words: written.trim() !== "" ? written.trim() : plainText(html, WORDS_CHARS),
		files,
		hidden: labels.includes("DRAFT") || labels.includes("TRASH"),
		message: {
			message: text(raw.id),
			at: timeOf(raw),
			from: peopleOf(header("from"))[0] ?? { name: "", email: "" },
			to: peopleOf(header("to")).slice(0, PEOPLE),
			cc: peopleOf(header("cc")).slice(0, PEOPLE),
			unread: labels.includes("UNREAD"),
			text: plain.slice(0, TEXT_CHARS),
			cut: plain.length > TEXT_CHARS,
			html: html !== "",
			remote: REMOTE.test(html),
			attachments,
		},
	};
}

const REMOTE = /\b(?:src|srcset|background|poster)\s*=\s*["']?\s*(?:https?:)?\/\/|url\(\s*["']?\s*(?:https?:)?\/\//i;

/** The people of an address header: `"Lee, Ann" <ann@example.com>, bob@example.com`. */
export function peopleOf(header: string): Person[] {
	const found: Person[] = [];
	for (const [one] of header.matchAll(/(?:"(?:\\.|[^"\\])*"|<[^>]*>|[^,"<])+/g)) {
		const angled = /<([^>]*)>\s*$/.exec(one);
		const email = (angled?.[1] ?? one).trim();
		if (email === "") continue;
		const name = angled === null ? "" : one.slice(0, angled.index).trim();
		const plain = name.replace(/^"(.*)"$/s, "$1").replace(/\\(.)/g, "$1");
		found.push({ name: plain.slice(0, LINE_CHARS), email: email.slice(0, LINE_CHARS) });
	}
	return found;
}

function partsOf(part: Raw): Raw[] {
	return [part, ...records(part.parts).flatMap(partsOf)];
}

function headersOf(raw: Raw): (name: string) => string {
	const all = records(record(raw.payload).headers);
	return (name) => text(all.find((one) => text(one.name).toLowerCase() === name)?.value);
}

function labelsOf(raw: Raw): readonly unknown[] {
	return Array.isArray(raw.labelIds) ? raw.labelIds : [];
}

function timeOf(raw: Raw): EpochMs {
	const at = Number(text(raw.internalDate));
	return epochOf(Number.isSafeInteger(at) && at > 0 ? at : 0);
}
