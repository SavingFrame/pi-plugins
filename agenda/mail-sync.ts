// Keeps the last 90 days of mail in step with Gmail: one object for the whole Pi. The first time it reads every
// message's headers, then every two minutes only what changed. Bodies and attachments are asked from Google as they are
// opened and not kept. It changes one thing at Google: whether
// messages are read, for an account that lets it.
import {
	arr,
	bool,
	type Context,
	type Ctx,
	contribute,
	EpochMs,
	epochOf,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import type { Problem } from "./contract.ts";
import { Gmail } from "./gmail.ts";
import { type Fetch, GoogleError } from "./google.ts";
import {
	Attachment,
	Conversation,
	Found,
	Mailbox,
	OneThread,
	Person,
	SearchMailArgs,
	Thread,
	ThreadsArgs,
} from "./mail-contract.ts";
import { type Full, fullOf, type Head, headOf, threadOf } from "./mail-parse.ts";
import { type Kept, MailStore } from "./mail-store.ts";
import { agendaPlugin } from "./plugin.ts";
import { AgendaSync } from "./sync.ts";

const EVERY_MS = 2 * 60_000;
const DAYS = 90;
const DAY_MS = 86_400_000;
/** Messages read and saved at a time: the newest show while the rest is still read. */
const CHUNK = 100;
/** What a conversation's answer holds at most: a call's answer has a bound of its own. */
const MESSAGES = 50;
const ANSWER_CHARS = 250_000;
/** Opened messages held in memory, for their frame and attachments. */
const HELD = 60;

const ONE = { account: str(), message: str() };

const Words = obj({
	subject: str(),
	at: EpochMs,
	earlier: int(),
	messages: arr(
		obj({ at: EpochMs, from: Person, to: arr(Person), cc: arr(Person), words: str(), attachments: arr(Attachment) }),
	),
});

export const MailSync = agendaPlugin.local("mail-sync", {
	version: 3,
	params: {},
	members: {
		boxes: arr(Mailbox),
		syncing: bool(),
		revision: int(),
		/** Shows what was changed beside a sync: the briefing, which mailboxes agents may read. */
		changed: method(),
		/** The conversation's words, for an agent: `at` is its last message's time. */
		words: method(OneThread, Words),
		threads: method(ThreadsArgs, obj({ threads: arr(Thread), more: bool() })),
		search: method(SearchMailArgs, Found),
		thread: method(OneThread, Conversation),
		/** Marks messages as read or unread in Gmail, then here. */
		setUnread: method(obj({ account: str(), messages: arr(str()), unread: bool() })),
		/** The message's HTML. */
		html: method(obj(ONE), str()),
		/** An attachment's bytes, in base64. */
		attachment: method(obj({ ...ONE, part: str() }), obj({ name: str(), mime: str(), data: str() })),
		sync: method(),
	},
});

export function serveMailSync(host: FacetHost<PiRoamPrincipal>, fetch: Fetch): void {
	const gmail = new Gmail(fetch);
	host.serve(MailSync, (_params, self) => {
		const store = self.get(MailStore, {});
		const agenda = self.get(AgendaSync, {});
		const boxes = self.writable<Mailbox[]>([]);
		const syncing = self.writable(false);
		const revision = self.writable(0);
		const ended = new AbortController();
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();
		const opened = new Map<string, Full>();
		let timer: NodeJS.Timeout | undefined;
		let running: Promise<void> | undefined;
		let known = "";

		const show = async (ctx: Context): Promise<void> => {
			const kept = await store.boxes({}, ctx);
			boxes.set(
				kept.map(({ account, syncedAt, problem, unread, agents, write }) => ({
					account,
					syncedAt,
					problem,
					unread,
					agents,
					write,
				})),
			);
			revision.set(revision.value + 1);
		};
		const emailOf = (account: string) =>
			agenda.now.value.accounts.find((one) => one.account === account)?.email ?? "";
		/** `use` with the account's access token, once more with a fresh one when Google refuses it. */
		const asked = async <T>(account: string, ctx: Context, use: (token: string) => Promise<T>): Promise<T> => {
			let refused = "";
			for (;;) {
				const { token, problem } = await agenda.token({ account, refused }, ctx);
				if (problem !== null) throw new GoogleError(problem, "no access to the account");
				try {
					return await use(token);
				} catch (error) {
					if (refused !== "" || !(error instanceof GoogleError && error.problem === "sign-in")) throw error;
					refused = token;
				}
			}
		};
		/** Reads and saves the messages, the first ids first. */
		const read = async (account: string, ids: readonly string[], ctx: Context): Promise<void> => {
			const who = { account, email: emailOf(account) };
			const oldest = Date.now() - DAYS * DAY_MS;
			for (let at = 0; at < ids.length; at += CHUNK) {
				const chunk = ids.slice(at, at + CHUNK);
				const raws = await asked(account, ctx, (token) => gmail.heads(chunk, token, ended.signal));
				const heads = raws.map((raw) => headOf(raw, who)).filter((head) => head !== null && head.at >= oldest);
				const there = new Set(heads.map((head) => head?.message));
				await store.save(
					{ account, heads: heads as Head[], gone: chunk.filter((message) => !there.has(message)) },
					ctx,
				);
				if (at + CHUNK < ids.length) await show(ctx);
			}
		};
		/** Brings one mailbox in step; answers its new position. */
		const syncBox = async ({ account, position, tagged }: Kept, ctx: Context): Promise<string> => {
			const names = await asked(account, ctx, (token) => gmail.labels(token, ended.signal));
			// Mail read before its labels were kept is read once more.
			if (position !== "" && tagged) {
				await store.setTags({ account, names }, ctx);
				try {
					const changes = await asked(account, ctx, (token) => gmail.changes(position, token, ended.signal));
					if (changes.gone.length > 0) await store.save({ account, heads: [], gone: changes.gone }, ctx);
					await read(account, changes.changed, ctx);
					return changes.position;
				} catch (error) {
					if (!(error instanceof GoogleError && error.problem === "gone")) throw error;
				}
			}
			// The position first: what changes while the rest is read comes with the next sync.
			const now = await asked(account, ctx, (token) => gmail.position(token, ended.signal));
			const ids = await asked(account, ctx, (token) => gmail.ids(`newer_than:${DAYS}d`, token, ended.signal));
			const listed = new Set(ids);
			const gone = (await store.ids({ account }, ctx)).filter((message) => !listed.has(message));
			await store.save({ account, heads: [], gone }, ctx);
			await read(account, ids, ctx);
			await store.setTags({ account, names }, ctx);
			return now;
		};
		const syncOne = async (box: Kept, ctx: Context): Promise<void> => {
			const { account } = box;
			let position: string | null = null;
			let problem: Problem | null = null;
			try {
				position = await syncBox(box, ctx);
				await store.trim({ account, before: epochOf(Date.now() - DAYS * DAY_MS) }, ctx);
			} catch (error) {
				if (ended.signal.aborted) return;
				problem = error instanceof GoogleError && error.problem !== "gone" ? error.problem : "failed";
				if (problem === "failed") reportError("agenda: a mail sync failed", error, ctx);
			}
			if (ended.signal.aborted) return;
			await store.synced({ account, position, problem }, ctx);
			await show(ctx);
		};
		const syncAll = async (ctx: Context): Promise<void> => {
			clearTimeout(timer);
			syncing.set(true);
			try {
				const kept = await store.boxes({}, ctx);
				known = openedOf(kept);
				await Promise.all(kept.map((box) => syncOne(box, ctx)));
			} catch (error) {
				if (!ended.signal.aborted) reportError("agenda: the mail sync failed", error, ctx);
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
		/** Syncs at once when an account's mail was opened, and shows one that went. */
		const follow = async (ctx: Context): Promise<void> => {
			const now = openedOf(await store.boxes({}, ctx));
			if (now === known) return;
			known = now;
			await show(ctx);
			await running;
			if (!ended.signal.aborted) await sync(ctx);
		};
		const hold = (account: string, full: Full): Full => {
			const key = `${account} ${full.message.message}`;
			opened.delete(key);
			opened.set(key, full);
			for (const old of opened.keys()) {
				if (opened.size <= HELD) break;
				opened.delete(old);
			}
			return full;
		};
		/** `ask`'s answer; Google's refusal as one the page can show. */
		const answered = async <T>(ask: Promise<T>): Promise<T> => {
			try {
				return await ask;
			} catch (error) {
				if (error instanceof GoogleError) throw invalid("args", error.message);
				throw error;
			}
		};
		const messageOf = async (account: string, message: string, ctx: Context): Promise<Full> => {
			const held = opened.get(`${account} ${message}`);
			if (held !== undefined) return held;
			const raw = await answered(asked(account, ctx, (token) => gmail.message(message, token, ended.signal)));
			return hold(account, fullOf(raw));
		};

		const conversationOf = async (account: string, thread: string, ctx: Context) => {
			const raws = await answered(asked(account, ctx, (token) => gmail.thread(thread, token, ended.signal)));
			const all = raws.map(fullOf).filter(({ hidden }) => !hidden);
			return { all, shown: all.slice(-MESSAGES).map((full) => hold(account, full)) };
		};

		self.on(agenda.revision, async () => follow(await live.promise));
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			try {
				await show(ctx);
				void sync(ctx);
				await untilAborted(ctx);
			} finally {
				ended.abort();
				clearTimeout(timer);
			}
		});
		return {
			boxes: self.derive([boxes], ([value]) => value),
			syncing: self.derive([syncing], ([value]) => value),
			revision: self.derive([revision], ([value]) => value),
			changed: async (ctx) => {
				await show(ctx);
				return null;
			},
			words: async ({ account, thread }, ctx) => {
				const { shown, all } = await conversationOf(account, thread, ctx);
				return {
					subject: all[0]?.subject ?? "",
					at: epochOf(Math.max(0, ...all.map(({ message }) => message.at))),
					earlier: all.length - shown.length,
					messages: shown.map(({ message: { at, from, to, cc, attachments }, words }) => ({
						at,
						from,
						to,
						cc,
						words,
						attachments,
					})),
				};
			},
			threads: ({ account, ...args }, ctx) => {
				const accounts = boxes.value.map((box) => box.account).filter((one) => account === "" || one === account);
				return store.threads({ ...args, accounts, unread: false, since: epochOf(0) }, ctx);
			},
			search: async ({ text, account }, ctx) => {
				let partial = false;
				const among = boxes.value.filter((box) => account === "" || box.account === account);
				const found = await Promise.all(
					among.map(async (box): Promise<Thread[]> => {
						const who = { account: box.account, email: emailOf(box.account) };
						try {
							const threads = await asked(box.account, ctx, (token) => gmail.search(text, token, ended.signal));
							return threads.flatMap((raws) => {
								const heads = raws.map((raw) => headOf(raw, who)).filter((head) => head !== null);
								return threadOf(heads) ?? [];
							});
						} catch (error) {
							if (!(error instanceof GoogleError)) throw error;
							partial = true;
							return [];
						}
					}),
				);
				const threads = found.flat().sort((a, b) => b.at - a.at);
				return { threads: await store.named({ threads }, ctx), partial };
			},
			thread: async ({ account, thread }, ctx) => {
				const { shown, all } = await conversationOf(account, thread, ctx);
				let left = ANSWER_CHARS;
				// The newest get their text first.
				const messages = shown
					.toReversed()
					.map(({ message }) => {
						const text = message.text.slice(0, left);
						left -= text.length;
						return { ...message, text, cut: message.cut || text.length < message.text.length };
					})
					.reverse();
				return {
					subject: all[0]?.subject ?? "",
					messages,
					earlier: all.length - shown.length,
					unread: all.filter(({ message }) => message.unread).map(({ message }) => message.message),
				};
			},
			setUnread: async ({ account, messages, unread }, ctx) => {
				if (messages.length === 0) return null;
				if (boxes.value.find((box) => box.account === account)?.write !== true) {
					throw invalid("args", "agenda: Pi may only read this account's mail");
				}
				await answered(asked(account, ctx, (token) => gmail.setUnread(messages, unread, token, ended.signal)));
				const heads = await store.heads({ account, messages: [...messages] }, ctx);
				await store.save({ account, heads: heads.map((head) => ({ ...head, unread })), gone: [] }, ctx);
				await show(ctx);
				return null;
			},
			html: async ({ account, message }, ctx) => (await messageOf(account, message, ctx)).html,
			attachment: async ({ account, message, part }, ctx) => {
				const full = await messageOf(account, message, ctx);
				const file = full.files.get(part);
				const about = full.message.attachments.find((one) => one.part === part);
				if (file === undefined || about === undefined) throw invalid("args", "agenda: no such attachment");
				const { name, mime } = about;
				if (file.id === "") return { name, mime, data: file.data };
				const bytes = await answered(
					asked(account, ctx, (token) => gmail.attachment(message, file.id, token, ended.signal)),
				);
				return { name, mime, data: bytes.toString("base64url") };
			},
			sync: async () => {
				await sync(await live.promise);
				return null;
			},
		};
	});
	// Held for the plugin's life, so it syncs with no page open.
	contribute(host, agendaPlugin.id("mail-sync-held"), (self) => void self.get(MailSync, {}));
}

/** Which mailboxes there are, and when each was opened: a new sign-in changes it. */
const openedOf = (kept: readonly Kept[]) => kept.map(({ account, openedAt }) => `${account} ${openedAt}`).join("\n");
