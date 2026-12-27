// A stand-in for Google: two people's calendars behind its token, calendar list and events addresses, as `fetch`.
import assert from "node:assert/strict";

type Raw = Record<string, unknown>;

export type FakeMail = {
	readonly id: string;
	readonly thread?: string;
	readonly from: string;
	readonly to: string;
	readonly subject?: string;
	readonly text?: string;
	readonly html?: string;
	readonly labels?: readonly string[];
	readonly headers?: Record<string, string>;
	readonly file?: { readonly name: string; readonly data: string };
	readonly at?: number;
};

export class FakeGoogle {
	/** Events by account and calendar, and those to answer the next change request with. */
	readonly events = new Map<string, Raw[]>();
	changes: Raw[] = [];
	scope =
		"openid email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/gmail.readonly";
	/** Whether refresh tokens and sync tokens are refused, as Google does for old ones. */
	signedOut = false;
	expired = false;
	/** Mail by account, and the history to answer the next change request with; `null`: too old a position. */
	readonly mail = new Map<string, FakeMail[]>();
	history: Raw[] | null = [];
	/** The owners' own Gmail labels, their names by id. */
	labels: Record<string, string> = {};
	/** How many of the next Gmail requests are refused as too many. */
	busy = 0;
	/** What Gmail was asked to change. */
	readonly changed: Raw[] = [];
	readonly methods = new Set<string>();
	readonly asked: string[] = [];
	readonly revoked: string[] = [];

	readonly fetch = async (address: string, init: RequestInit): Promise<Response> => {
		const url = new URL(address);
		const body = new URLSearchParams(init.body as URLSearchParams | undefined);
		if (url.pathname === "/revoke") {
			this.revoked.push(body.get("token") ?? "");
			return Response.json({});
		}
		if (url.pathname === "/token") return this.#token(body);
		const who = new Headers(init.headers).get("Authorization")?.replace("Bearer access-", "");
		assert.ok(who !== undefined);
		if (url.hostname === "gmail.googleapis.com") {
			this.methods.add(init.method ?? "GET");
			if (url.pathname.endsWith("/batchModify")) {
				const { ids, addLabelIds = [], removeLabelIds = [] } = JSON.parse(String(init.body));
				this.changed.push({ ids, addLabelIds, removeLabelIds });
				const change = (one: FakeMail) => {
					const kept = (one.labels ?? ["INBOX"]).filter((label) => !removeLabelIds.includes(label));
					return ids.includes(one.id) ? { ...one, labels: [...kept, ...addLabelIds] } : one;
				};
				this.mail.set(who, (this.mail.get(who) ?? []).map(change));
				return new Response(null, { status: 204 });
			}
			return this.#gmail(who, url.pathname.replace("/gmail/v1/users/me", ""), url.searchParams);
		}
		if (url.pathname.endsWith("/calendarList")) {
			return Response.json({
				items: [
					{ id: `${who}@example.com`, summary: `${who}@example.com`, primary: true, selected: true },
					{ id: "holidays", summary: "Holidays" },
				],
			});
		}
		const calendar = decodeURIComponent(url.pathname.split("/").at(-2) ?? "");
		const since = url.searchParams.get("syncToken");
		this.asked.push(`${who} ${calendar} ${since === null ? "full" : "changes"}`);
		if (since !== null && this.expired) return Response.json({ error: { code: 410 } }, { status: 410 });
		if (since !== null) return Response.json({ items: this.changes, nextSyncToken: "next" });
		const all = this.events.get(`${who} ${calendar}`) ?? [];
		// Two pages: the first holds the first event only.
		if (all.length > 1 && !url.searchParams.has("pageToken")) {
			return Response.json({ items: all.slice(0, 1), nextPageToken: "2" });
		}
		return Response.json({ items: all.length > 1 ? all.slice(1) : all, nextSyncToken: "first" });
	};

	#gmail(who: string, path: string, query: URLSearchParams): Response {
		if (this.busy > 0) {
			this.busy -= 1;
			return Response.json({ error: { errors: [{ reason: "rateLimitExceeded" }] } }, { status: 403 });
		}
		const mail = this.mail.get(who) ?? [];
		const missing = () => Response.json({ error: { code: 404 } }, { status: 404 });
		const full = query.get("format") === "full";
		const [, kind = "", id = "", , attachment] = path.split("/");
		if (kind === "profile") return Response.json({ historyId: "10" });
		if (kind === "labels") {
			const own = Object.entries(this.labels).map(([id, name]) => ({ id, name, type: "user" }));
			return Response.json({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }, ...own] });
		}
		if (kind === "history") {
			this.asked.push(`${who} mail changes`);
			return this.history === null ? missing() : Response.json({ history: this.history, historyId: "11" });
		}
		const threadOf = (one: FakeMail) => one.thread ?? one.id;
		if (kind === "messages" && id === "") {
			this.asked.push(`${who} mail full`);
			return Response.json({ messages: mail.map((one) => ({ id: one.id })) });
		}
		if (kind === "threads" && id === "") {
			const found = mail.filter((one) => JSON.stringify(one).includes(query.get("q") ?? ""));
			return Response.json({ threads: [...new Set(found.map(threadOf))].map((one) => ({ id: one })) });
		}
		if (kind === "threads") {
			return Response.json({
				messages: mail.filter((one) => threadOf(one) === id).map((one) => rawMail(one, full)),
			});
		}
		const one = mail.find((message) => message.id === id);
		if (one === undefined) return missing();
		if (attachment !== undefined) return Response.json({ data: base64(one.file?.data ?? "") });
		return Response.json(rawMail(one, full));
	}

	/** `real`, but for Google's addresses, which this answers. */
	around(real: typeof fetch): typeof fetch {
		return ((url: string, init: RequestInit) =>
			new URL(url).hostname.endsWith("googleapis.com") ? this.fetch(url, init) : real(url, init)) as typeof fetch;
	}

	#token(body: URLSearchParams): Response {
		if (body.get("client_secret") !== "secret") return Response.json({ error: "invalid_client" }, { status: 401 });
		// A code or a refresh token names its person here.
		const who = (body.get("code") ?? body.get("refresh_token") ?? "").replace("refresh-", "");
		if (body.has("refresh_token") && this.signedOut)
			return Response.json({ error: "invalid_grant" }, { status: 400 });
		const claims = Buffer.from(JSON.stringify({ sub: who, email: `${who}@example.com` })).toString("base64url");
		return Response.json({
			access_token: `access-${who}`,
			expires_in: 3600,
			scope: this.scope,
			...(body.has("code") ? { refresh_token: `refresh-${who}`, id_token: `x.${claims}.x` } : {}),
		});
	}
}

const base64 = (text: string) => Buffer.from(text).toString("base64url");

/** The message as Gmail sends it, with its body only when asked for in full. */
function rawMail(mail: FakeMail, full: boolean): Raw {
	const { id, thread = id, from, to, subject = id, text = "", html, labels = ["INBOX"], file, at = Date.now() } = mail;
	const headers = Object.entries({ From: from, To: to, Subject: subject, ...mail.headers });
	const part = (mimeType: string, body: string) => ({ mimeType, filename: "", body: { data: base64(body) } });
	const parts = [
		part("text/plain", text),
		...(html === undefined ? [] : [part("text/html", html)]),
		...(file === undefined
			? []
			: [
					{
						partId: "2",
						mimeType: "application/pdf",
						filename: file.name,
						body: { attachmentId: "file", size: 9 },
					},
				]),
	];
	return {
		id,
		threadId: thread,
		labelIds: labels,
		snippet: text.replaceAll("'", "&#39;"),
		internalDate: String(at),
		payload: {
			mimeType: "multipart/mixed",
			headers: headers.map(([name, value]) => ({ name, value })),
			...(full ? { parts } : {}),
		},
	};
}
