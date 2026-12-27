// Gmail's HTTP API: the messages of a time, what changed since, and conversations in full; and the one change the
// plugin makes at Google, whether messages are read. It keeps nothing, and an error never holds what an answer said.
import { bodyOf, type Fetch, GoogleError, limit, refusal } from "./google.ts";
import { record, text } from "./parse.ts";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
export const MAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
/** Google's narrowest permission that can mark mail as read; it allows more, which nothing here asks for. */
export const MAIL_WRITE_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const CHANGED_AT_ONCE = 1000;
const MAX_PAGES = 200;
const OWN_LABELS = 1000;
const NAME_CHARS = 200;
const AT_ONCE = 5;
const TRIES = 6;
/** The headers lists need. */
const HEADERS = ["From", "To", "Subject", "List-Unsubscribe", "List-Id", "Precedence", "Auto-Submitted"];

type Raw = Record<string, unknown>;

export class Gmail {
	readonly #fetch: Fetch;
	readonly #pause: number;
	/** `pause`: the first wait after Google says it is asked too often; each next one is twice as long. */
	constructor(fetch: Fetch, pause = 1000) {
		this.#fetch = fetch;
		this.#pause = pause;
	}

	/** Where the mailbox's history is now: what `changes` asks from later. */
	async position(access: string, signal: AbortSignal): Promise<string> {
		return text((await this.#get("/profile", {}, access, signal)).historyId);
	}

	/** The owner's own labels: their names by id. */
	async labels(access: string, signal: AbortSignal): Promise<Record<string, string>> {
		const all = records((await this.#get("/labels", {}, access, signal)).labels);
		const own = all.filter(({ type }) => type === "user").slice(0, OWN_LABELS);
		return Object.fromEntries(own.map(({ id, name }) => [text(id), text(name).slice(0, NAME_CHARS)]));
	}

	/** The ids of the messages `search` (Gmail's own search language) finds, the newest first. */
	async ids(search: string, access: string, signal: AbortSignal): Promise<string[]> {
		const ids: string[] = [];
		for await (const answer of this.#pages("/messages", { q: search, maxResults: "500" }, access, signal)) {
			ids.push(...records(answer.messages).map((one) => text(one.id)));
		}
		return ids;
	}

	/** What changed since `since`: messages new or labelled anew, and deleted ones. A `gone` error: too long ago. */
	async changes(since: string, access: string, signal: AbortSignal) {
		const changed = new Set<string>();
		const gone = new Set<string>();
		let position = since;
		for await (const answer of this.#pages(
			"/history",
			{ startHistoryId: since, maxResults: "500" },
			access,
			signal,
		)) {
			position = text(answer.historyId) || position;
			for (const entry of records(answer.history)) {
				for (const kind of ["messagesAdded", "labelsAdded", "labelsRemoved"]) {
					for (const one of records(entry[kind])) changed.add(text(record(one.message).id));
				}
				for (const one of records(entry.messagesDeleted)) gone.add(text(record(one.message).id));
			}
		}
		for (const id of gone) changed.delete(id);
		return { changed: [...changed], gone: [...gone], position };
	}

	/** The messages' headers and labels, no bodies; one deleted meanwhile is left out. */
	async heads(ids: readonly string[], access: string, signal: AbortSignal): Promise<Raw[]> {
		const query = [["format", "metadata"], ...HEADERS.map((name) => ["metadataHeaders", name])] as [string, string][];
		return this.#each(ids, (id) => this.#get(`/messages/${encodeURIComponent(id)}`, query, access, signal));
	}

	/** The conversations `search` finds, 25 at most, their messages with headers and labels only. */
	async search(search: string, access: string, signal: AbortSignal): Promise<Raw[][]> {
		const answer = await this.#get("/threads", { q: search, maxResults: "25" }, access, signal);
		const ids = records(answer.threads).map((one) => text(one.id));
		const query = [["format", "metadata"], ...HEADERS.map((name) => ["metadataHeaders", name])] as [string, string][];
		const threads = await this.#each(ids, (id) =>
			this.#get(`/threads/${encodeURIComponent(id)}`, query, access, signal),
		);
		return threads.map((thread) => records(thread.messages));
	}

	async thread(id: string, access: string, signal: AbortSignal): Promise<Raw[]> {
		const answer = await this.#get(`/threads/${encodeURIComponent(id)}`, { format: "full" }, access, signal);
		return records(answer.messages);
	}

	async message(id: string, access: string, signal: AbortSignal): Promise<Raw> {
		return this.#get(`/messages/${encodeURIComponent(id)}`, { format: "full" }, access, signal);
	}

	async attachment(message: string, id: string, access: string, signal: AbortSignal): Promise<Buffer> {
		const path = `/messages/${encodeURIComponent(message)}/attachments/${encodeURIComponent(id)}`;
		return Buffer.from(text((await this.#get(path, {}, access, signal)).data), "base64url");
	}

	/** Marks messages as read or unread: the only change there is. */
	async setUnread(ids: readonly string[], unread: boolean, access: string, signal: AbortSignal): Promise<void> {
		const change = unread ? { addLabelIds: ["UNREAD"] } : { removeLabelIds: ["UNREAD"] };
		for (let at = 0; at < ids.length; at += CHANGED_AT_ONCE) {
			const body = JSON.stringify({ ids: ids.slice(at, at + CHANGED_AT_ONCE), ...change });
			await this.#ask("/messages/batchModify", { method: "POST", body }, access, signal);
		}
	}

	/** `ask` for each id, a few at once, in their order; what Google no longer has is left out. */
	async #each(ids: readonly string[], ask: (id: string) => Promise<Raw>): Promise<Raw[]> {
		const found: (Raw | undefined)[] = [];
		let next = 0;
		const work = async () => {
			while (next < ids.length) {
				const at = next++;
				found[at] = await ask(ids[at] ?? "").catch((error: unknown) => {
					if (error instanceof GoogleError && error.problem === "gone") return undefined;
					throw error;
				});
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, work));
		return found.filter((one) => one !== undefined);
	}

	async *#pages(path: string, query: Record<string, string>, access: string, signal: AbortSignal) {
		let page = "";
		for (let read = 0; read < MAX_PAGES; read++) {
			const answer = await this.#get(path, page === "" ? query : { ...query, pageToken: page }, access, signal);
			yield answer;
			page = text(answer.nextPageToken);
			if (page === "") return;
		}
		throw new GoogleError("failed", "a list from Gmail is too long");
	}

	#get(
		path: string,
		query: Record<string, string> | [string, string][],
		access: string,
		signal: AbortSignal,
	): Promise<Raw> {
		return this.#ask(`${path}?${new URLSearchParams(query)}`, { method: "GET" }, access, signal);
	}

	async #ask(
		path: string,
		request: { readonly method: "GET" } | { readonly method: "POST"; readonly body: string },
		access: string,
		signal: AbortSignal,
	): Promise<Raw> {
		const headers = {
			Authorization: `Bearer ${access}`,
			...(request.method === "POST" ? { "Content-Type": "application/json" } : {}),
		};
		for (let tried = 1; ; tried++) {
			const response = await this.#fetch(`${GMAIL}${path}`, { ...request, headers, signal: limit(signal) });
			const answer = await bodyOf(response);
			if (response.ok) return answer;
			if (tried >= TRIES || !askedTooOften(response.status, answer)) throw refusal(response.status, answer, "Gmail");
			await pause(this.#pause * 2 ** (tried - 1), signal);
		}
	}
}

export const records = (value: unknown): Raw[] => (Array.isArray(value) ? value.map(record) : []);

function askedTooOften(status: number, answer: Raw): boolean {
	if (status === 429 || status === 503) return true;
	const reasons = records(record(answer.error).errors).map(({ reason }) => text(reason));
	return (
		status === 403 && reasons.some((reason) => reason === "rateLimitExceeded" || reason === "userRateLimitExceeded")
	);
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		const ended = () => {
			clearTimeout(timer);
			reject(signal.reason);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener("abort", ended);
			resolve();
		}, ms);
		if (signal.aborted) ended();
		else signal.addEventListener("abort", ended, { once: true });
	});
}
