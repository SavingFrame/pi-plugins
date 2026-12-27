// The synced mail as stored: each message's headers and first words, never its body, and the conversations made of
// them. It checks no caller: the owners' object does.
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	gte,
	int,
	json,
	lt,
	lte,
	map,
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
} from "@earendil-works/pi-roam/v1";
import { Problem } from "./contract.ts";
import { MAILBOX, Thread } from "./mail-contract.ts";
import { Head, threadOf } from "./mail-parse.ts";
import { agendaPlugin } from "./plugin.ts";

/** A mailbox with how far it is synced; `position` `""`: not read in full yet. */
export const Kept = obj({
	...MAILBOX,
	position: str(),
	openedAt: EpochMs,
	/** Whether its Gmail labels were read. */ tagged: bool(),
});
export type Kept = Static<typeof Kept>;
const OneAccount = obj({ account: str() });
const OneThread = obj({ account: str(), thread: str() });

/** A conversation with its last message. */
const Recent = obj({ thread: Thread, last: Head });
/** A conversation now; `answered`: the owner wrote in it since the time asked about. */
const State = obj({ thread: Thread, answered: bool() });

export const MailStore = agendaPlugin.local("mail-store", {
	version: 4,
	params: {},
	members: {
		boxes: method(obj({}), arr(Kept)),
		/** Google lets Pi read the account's mail, and with `write` mark it as read: keeps what is there of it. */
		open: method(obj({ account: str(), write: bool() })),
		/** Forgets the account's mail. */
		drop: method(OneAccount),
		/** The ids of every kept message. */
		ids: method(OneAccount, arr(str())),
		/** The kept ones of these messages. */
		heads: method(obj({ account: str(), messages: arr(str()) }), arr(Head)),
		/** Saves messages and makes their conversations anew; ignored once the mailbox is dropped. */
		save: method(obj({ account: str(), heads: arr(Head), gone: arr(str()) })),
		/** Ends a sync: how far it came (`null`: as before) and why it failed. */
		synced: method(obj({ account: str(), position: union([str(), nul()]), problem: union([Problem, nul()]) })),
		/** Drops the conversations whose last message is before `before`. */
		trim: method(obj({ account: str(), before: EpochMs })),
		/** The inbox's conversations of `accounts` with a message since `since`, the newest first. */
		threads: method(
			obj({ accounts: arr(str()), unread: bool(), since: EpochMs, limit: int() }),
			obj({ threads: arr(Thread), more: bool() }),
		),
		/** The inbox's conversations whose last message came after `after`, up to `upTo`, the newest first. */
		recent: method(obj({ accounts: arr(str()), after: EpochMs, upTo: EpochMs }), arr(Recent)),
		/** The conversations now, each as it was at `at`; `null` for one that isn't kept any more. */
		states: method(
			obj({ threads: arr(obj({ account: str(), thread: str(), at: EpochMs })) }),
			arr(union([State, nul()])),
		),
		/** The conversations with the names of their Gmail labels for the ids. */
		named: method(obj({ threads: arr(Thread) }), arr(Thread)),
		/** The last message of the conversation; `null` for one that isn't kept. */
		last: method(OneThread, union([Head, nul()])),
		/** Keeps the names of the account's Gmail labels, by id. */
		setTags: method(obj({ account: str(), names: map(str()) })),
		setAgents: method(obj({ account: str(), on: bool() })),
	},
});

// Version 1 of the next one and of the conversations: stores and backups hold it, so it stays as it was.
export const BoxesV1 = agendaPlugin.table("mailboxes", {
	version: 1,
	columns: {
		account: str(),
		position: str(),
		openedAt: EpochMs,
		syncedAt: json(union([EpochMs, nul()]), { version: 1 }),
		problem: json(union([Problem, nul()]), { version: 1 }),
	},
	key: ["account"],
});

const MessagesV1 = agendaPlugin.table("mail-messages", {
	version: 1,
	columns: {
		account: str(),
		message: str(),
		thread: str(),
		at: EpochMs,
		from: str(),
		name: str(),
		subject: str(),
		snippet: str(),
		mine: bool(),
		direct: bool(),
		bulk: bool(),
		inbox: bool(),
		unread: bool(),
	},
	key: ["account", "message"],
	indexes: { by_thread: ["account", "thread"] },
});

export const ThreadsV1 = agendaPlugin.table("mail-threads", {
	version: 1,
	columns: {
		account: str(),
		thread: str(),
		at: EpochMs,
		subject: str(),
		snippet: str(),
		people: json(arr(str()), { version: 1 }),
		count: int(),
		/** `unread` or `read` in the inbox, `""` elsewhere; and `reply` for one that needs an answer. */
		box: str(),
		reply: str(),
	},
	key: ["account", "thread"],
	indexes: { by_box: ["account", "box", "at"], by_reply: ["account", "reply", "at"], by_at: ["account", "at"] },
});

// Version 2: which mailboxes agents may read, and no more fixed rule for what needs a reply.
export const BoxesV2 = evolveTable(BoxesV1, (t) => t.add("agents", bool({ default: false })));
// Version 3: which mailboxes Pi may mark as read.
const Boxes = evolveTable(BoxesV2, (t) => t.add("write", bool({ default: false })));
const ThreadsV2 = evolveTable(ThreadsV1, (t) => t.dropIndex("by_reply").drop("reply"));
// Then the ids of the Gmail labels; absent on what was read before.
const Threads = evolveTable(ThreadsV2, (t) => t.add("tags", opt(json(arr(str()), { version: 1 }))));
const Messages = evolveTable(MessagesV1, (t) => t.add("tags", opt(json(arr(str()), { version: 1 }))));

/** The names of each account's own Gmail labels, by id; no row until they were read once. */
const Tags = agendaPlugin.table("mail-tags", {
	version: 1,
	columns: { account: str(), names: json(map(str()), { version: 1 }) },
	key: ["account"],
});

/** Marks of version 0.3.0, which nothing reads any more: they go with their conversations. */
const Marks = agendaPlugin.table("mail-marks", {
	version: 1,
	columns: { account: str(), thread: str(), upTo: EpochMs, label: str(), note: str() },
	key: ["account", "thread"],
});

export function serveMailStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MailStore, (_params, self) => {
		const boxes = self.table(Boxes);
		const messages = self.table(Messages);
		const threads = self.table(Threads);
		const marks = self.table(Marks);
		const tagNames = self.table(Tags);
		/** The conversation with the names of its Gmail labels for the ids. */
		const named = async (tx: Tx, thread: Thread): Promise<Thread> => {
			const names = (await tx.get(tagNames, { account: thread.account }))?.names ?? {};
			return { ...thread, tags: thread.tags.flatMap((id) => names[id] ?? []) };
		};
		const boxRows = async (tx: Tx) => {
			const found = [];
			for await (const row of tx.rows(boxes, query(Boxes))) found.push(row);
			return found;
		};
		const headsOf = async (tx: Tx, account: string, thread: string) => {
			const found = new Map<string, Head>();
			const own = query(Messages).where((t) => and(eq(t.account, account), eq(t.thread, thread)));
			for await (const row of tx.rows(messages, own)) found.set(row.message, row);
			return found;
		};
		const drop = (tx: Tx, account: string) => {
			tx.delete(boxes, { account });
			tx.delete(tagNames, { account });
			tx.deleteWhere(messages, (t) => eq(t.account, account));
			tx.deleteWhere(threads, (t) => eq(t.account, account));
			tx.deleteWhere(marks, (t) => eq(t.account, account));
		};
		return {
			boxes: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: Kept[] = [];
					for (const row of await boxRows(tx)) {
						let unread = 0;
						const own = query(Threads).where((t) => and(eq(t.account, row.account), eq(t.box, "unread")));
						for await (const _one of tx.rows(threads, own)) unread += 1;
						const tagged = (await tx.get(tagNames, { account: row.account })) !== undefined;
						found.push({ ...row, unread, tagged });
					}
					return found;
				}, ctx),
			open: ({ account, write }, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(boxes, { account });
					const kept = there ?? { account, position: "", syncedAt: null, agents: false };
					tx.put(boxes, { ...kept, write, openedAt: epochNow(), problem: null });
					return null;
				}, ctx),
			drop: ({ account }, ctx) =>
				self.tx(async (tx) => {
					drop(tx, account);
					return null;
				}, ctx),
			ids: ({ account }, ctx) =>
				self.tx(async (tx) => {
					const found: string[] = [];
					const own = query(Messages).where((t) => eq(t.account, account));
					for await (const { message } of tx.rows(messages, own)) found.push(message);
					return found;
				}, ctx),
			heads: ({ account, messages: asked }, ctx) =>
				self.tx(async (tx) => {
					const found = await Promise.all(asked.map((message) => tx.get(messages, { account, message })));
					return found.filter((head) => head !== undefined);
				}, ctx),
			save: ({ account, heads, gone }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(boxes, { account })) === undefined) return null;
					// Each touched conversation's messages, read before anything is written: a query doesn't see this
					// transaction's own writes.
					const touched = new Map<string, Map<string, Head>>();
					const touch = async (thread: string) => {
						const there = touched.get(thread) ?? (await headsOf(tx, account, thread));
						touched.set(thread, there);
						return there;
					};
					for (const message of gone) {
						const there = await tx.get(messages, { account, message });
						if (there !== undefined) (await touch(there.thread)).delete(message);
					}
					for (const head of heads) (await touch(head.thread)).set(head.message, head);
					for (const message of gone) tx.delete(messages, { account, message });
					for (const head of heads) tx.put(messages, head);
					for (const [thread, kept] of touched) {
						const made = threadOf([...kept.values()]);
						if (made === null) {
							tx.delete(threads, { account, thread });
							tx.delete(marks, { account, thread });
							continue;
						}
						const { unread, inbox, ...rest } = made;
						const box = inbox ? (unread ? "unread" : "read") : "";
						tx.put(threads, { ...rest, box });
					}
					return null;
				}, ctx),
			synced: ({ account, position, problem }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(boxes, { account });
					if (row === undefined) return null;
					const syncedAt = problem === null ? epochNow() : row.syncedAt;
					tx.put(boxes, { ...row, position: position ?? row.position, problem, syncedAt });
					return null;
				}, ctx),
			trim: ({ account, before }, ctx) =>
				self.tx(async (tx) => {
					const old = query(Threads).where((t) => and(eq(t.account, account), lt(t.at, before)));
					const found: string[] = [];
					for await (const { thread } of tx.rows(threads, old)) found.push(thread);
					for (const thread of found) {
						tx.deleteWhere(messages, (t) => and(eq(t.account, account), eq(t.thread, thread)));
						tx.delete(threads, { account, thread });
						tx.delete(marks, { account, thread });
					}
					return null;
				}, ctx),
			threads: ({ accounts, unread, since, limit }, ctx) =>
				self.tx(async (tx) => {
					const found: Thread[] = [];
					for (const account of accounts) {
						for (const box of unread ? ["unread"] : ["unread", "read"]) {
							const own = query(Threads)
								.where((t) => and(eq(t.account, account), eq(t.box, box), gte(t.at, since)))
								.orderBy((t) => t.at, "desc");
							let read = 0;
							for await (const { box: _box, tags = [], ...row } of tx.rows(threads, own)) {
								found.push(await named(tx, { ...row, tags, unread: box === "unread", inbox: true }));
								read += 1;
								// One more than asked says whether there are more.
								if (read > limit) break;
							}
						}
					}
					found.sort((a, b) => b.at - a.at);
					return { threads: found.slice(0, limit), more: found.length > limit };
				}, ctx),
			recent: ({ accounts, after, upTo }, ctx) =>
				self.tx(async (tx) => {
					const found: Static<typeof Recent>[] = [];
					for (const account of accounts) {
						for (const box of ["unread", "read"]) {
							const own = query(Threads).where((t) =>
								and(eq(t.account, account), eq(t.box, box), gt(t.at, after), lte(t.at, upTo)),
							);
							for await (const { box: _box, tags = [], ...row } of tx.rows(threads, own)) {
								const last = lastOf(await headsOf(tx, account, row.thread));
								if (last === null) continue;
								const thread = await named(tx, { ...row, tags, unread: box === "unread", inbox: true });
								found.push({ thread, last });
							}
						}
					}
					return found.sort((a, b) => b.thread.at - a.thread.at);
				}, ctx),
			states: ({ threads: asked }, ctx) =>
				self.tx(async (tx) => {
					const found: (Static<typeof State> | null)[] = [];
					for (const { account, thread, at } of asked) {
						const row = await tx.get(threads, { account, thread });
						if (row === undefined) {
							found.push(null);
							continue;
						}
						const { box, tags = [], ...rest } = row;
						const heads = [...(await headsOf(tx, account, thread)).values()];
						found.push({
							thread: await named(tx, { ...rest, tags, unread: box === "unread", inbox: box !== "" }),
							answered: heads.some((head) => head.mine && head.at > at),
						});
					}
					return found;
				}, ctx),
			named: ({ threads: all }, ctx) => self.tx((tx) => Promise.all(all.map((one) => named(tx, one))), ctx),
			last: ({ account, thread }, ctx) =>
				self.tx(async (tx) => {
					return lastOf(await headsOf(tx, account, thread));
				}, ctx),
			setTags: ({ account, names }, ctx) =>
				self.tx(async (tx) => {
					const same = JSON.stringify((await tx.get(tagNames, { account }))?.names) === JSON.stringify(names);
					if (!same && (await tx.get(boxes, { account })) !== undefined) tx.put(tagNames, { account, names });
					return null;
				}, ctx),
			setAgents: ({ account, on }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(boxes, { account })) !== undefined) tx.update(boxes, { account }, { agents: on });
					return null;
				}, ctx),
		};
	});
}

const lastOf = (heads: ReadonlyMap<string, Head>): Head | null =>
	[...heads.values()].toSorted((a, b) => b.at - a.at)[0] ?? null;
