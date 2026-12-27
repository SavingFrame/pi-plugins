// Google's OAuth and Calendar HTTP APIs: only what the plugin asks, each answer checked for what it reads. It keeps
// nothing. An error says which kind it is, never a token or what Google's answer held.
import { createHash, randomBytes } from "node:crypto";
import type { CalendarEvent, Problem } from "./contract.ts";
import { MAIL_SCOPE, MAIL_WRITE_SCOPE } from "./gmail.ts";
import { eventOf, record, text } from "./parse.ts";

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const CALENDAR = "https://www.googleapis.com/calendar/v3";
const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const TIMEOUT_MS = 30_000;
/** Pages of one list read at most: a list longer than this is refused rather than read forever. */
const MAX_PAGES = 40;

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;
export type Client = { readonly id: string; readonly secret: string };
export type Access = { readonly token: string; readonly expiresAt: number };

/** A failed request: `gone` is a sync token Google no longer takes (sync in full again). */
export class GoogleError extends Error {
	readonly problem: Problem | "gone";
	constructor(problem: Problem | "gone", what: string) {
		super(`agenda: ${what}`);
		this.problem = problem;
	}
}

/**
 * Google's sign-in page for the calendar and the mail, read only but, with `write`, for marking mail
 * as read; and what the exchange after it needs.
 */
export function signInPage(client: string, redirect: string, email: string, write: boolean) {
	const state = randomBytes(24).toString("base64url");
	const verifier = randomBytes(48).toString("base64url");
	const url = new URL(AUTH);
	url.search = new URLSearchParams({
		client_id: client,
		redirect_uri: redirect,
		response_type: "code",
		scope: `openid email ${CALENDAR_SCOPE} ${MAIL_SCOPE}${write ? ` ${MAIL_WRITE_SCOPE}` : ""}`,
		access_type: "offline",
		// `consent` has Google send a refresh token also the second time.
		prompt: email === "" ? "select_account consent" : "consent",
		...(email === "" ? {} : { login_hint: email }),
		state,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	}).toString();
	return { url: url.href, state, verifier };
}

export type SignedIn = {
	readonly account: string;
	readonly email: string;
	readonly refresh: string;
	readonly access: Access;
	/** Whether the person let Pi read the mail too. */
	readonly mail: boolean;
	/** Whether Pi may mark it as read. */
	readonly write: boolean;
};

export class Google {
	readonly #fetch: Fetch;
	constructor(fetch: Fetch) {
		this.#fetch = fetch;
	}

	/** Trades the browser's `code` for the account's tokens; `no-calendar`: the person left the permission unticked. */
	async exchange(
		client: Client,
		{ code, verifier, redirect }: { readonly code: string; readonly verifier: string; readonly redirect: string },
		signal: AbortSignal,
	): Promise<SignedIn | "no-calendar" | "no-token"> {
		const answer = await this.#token(
			client,
			{ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirect },
			signal,
		);
		const scopes = text(answer.scope).split(" ");
		if (!scopes.includes(CALENDAR_SCOPE)) return "no-calendar";
		const refresh = text(answer.refresh_token);
		if (refresh === "") return "no-token";
		// Straight from Google over TLS: its signature needs no check.
		const claims = record(JSON.parse(Buffer.from(text(answer.id_token).split(".")[1] ?? "", "base64url").toString()));
		const account = text(claims.sub);
		if (account === "") throw new GoogleError("failed", "Google named no account");
		const write = scopes.includes(MAIL_WRITE_SCOPE);
		const mail = write || scopes.includes(MAIL_SCOPE);
		return { account, email: text(claims.email), refresh, access: accessOf(answer), mail, write };
	}

	async refresh(client: Client, refresh: string, signal: AbortSignal): Promise<Access> {
		return accessOf(await this.#token(client, { grant_type: "refresh_token", refresh_token: refresh }, signal));
	}

	/** Takes back Google's grant. */
	async revoke(refresh: string, signal: AbortSignal): Promise<void> {
		await this.#fetch(REVOKE, {
			method: "POST",
			body: new URLSearchParams({ token: refresh }),
			signal: limit(signal),
		});
	}

	/** The account's calendars, `shown` as Google Calendar itself shows them. */
	async calendars(access: string, signal: AbortSignal) {
		const { items } = await this.#list(`${CALENDAR}/users/me/calendarList`, { maxResults: "250" }, access, signal);
		return items.flatMap((item) => {
			const calendar = text(item.id);
			if (calendar === "" || item.deleted === true) return [];
			const name = text(item.summaryOverride) || text(item.summary) || calendar;
			return [
				{ calendar, name, primary: item.primary === true, shown: item.selected === true || item.primary === true },
			];
		});
	}

	/**
	 * A calendar's events: all of `range`, or what changed since `since`, each time of a repeating event by itself.
	 * `gone`: the ids of cancelled ones.
	 */
	async events(
		of: { readonly account: string; readonly calendar: string },
		ask: { readonly range: readonly [number, number] } | { readonly since: string },
		access: string,
		signal: AbortSignal,
	): Promise<{ events: CalendarEvent[]; gone: string[]; syncToken: string }> {
		const what: Record<string, string> =
			"since" in ask
				? { syncToken: ask.since }
				: { timeMin: new Date(ask.range[0]).toISOString(), timeMax: new Date(ask.range[1]).toISOString() };
		const url = `${CALENDAR}/calendars/${encodeURIComponent(of.calendar)}/events`;
		const { items, syncToken } = await this.#list(
			url,
			{ singleEvents: "true", maxResults: "2500", ...what },
			access,
			signal,
		);
		const events: CalendarEvent[] = [];
		const gone: string[] = [];
		for (const item of items) {
			if (item.status === "cancelled") gone.push(text(item.id));
			else {
				const event = eventOf(item, of);
				if (event !== null) events.push(event);
			}
		}
		return { events, gone, syncToken };
	}

	/** Every page of a list. */
	async #list(url: string, query: Record<string, string>, access: string, signal: AbortSignal) {
		const items: Record<string, unknown>[] = [];
		let page = "";
		for (let read = 0; read < MAX_PAGES; read++) {
			const search = new URLSearchParams(page === "" ? query : { ...query, pageToken: page });
			const response = await this.#fetch(`${url}?${search}`, {
				headers: { Authorization: `Bearer ${access}` },
				signal: limit(signal),
			});
			const answer = await bodyOf(response);
			if (!response.ok) throw refusal(response.status, answer, "Google Calendar");
			if (Array.isArray(answer.items)) items.push(...answer.items.map(record));
			page = text(answer.nextPageToken);
			if (page === "") return { items, syncToken: text(answer.nextSyncToken) };
		}
		throw new GoogleError("failed", "a list from Google is too long");
	}

	async #token(client: Client, grant: Record<string, string>, signal: AbortSignal) {
		const response = await this.#fetch(TOKEN, {
			method: "POST",
			body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, ...grant }),
			signal: limit(signal),
		});
		const answer = await bodyOf(response);
		if (response.ok) return answer;
		const code = text(answer.error);
		if (code === "invalid_client") throw new GoogleError("client", "Google refused the OAuth client");
		// A refresh token belongs to the client it was made for.
		if (code === "invalid_grant" || code === "unauthorized_client") {
			throw new GoogleError("sign-in", "Google no longer takes this sign-in");
		}
		throw new GoogleError("failed", `Google's token endpoint answered ${response.status}`);
	}
}

/** What an API's refusal means; Calendar says 410 and Gmail 404 for what is no longer there. */
export function refusal(status: number, answer: Record<string, unknown>, api: string): GoogleError {
	const error = record(answer.error);
	const reasons = [
		...(Array.isArray(error.errors) ? error.errors.map((one) => text(record(one).reason)) : []),
		...(Array.isArray(error.details) ? error.details.map((one) => text(record(one).reason)) : []),
	];
	if (status === 410 || (status === 404 && api === "Gmail")) return new GoogleError("gone", `${api} no longer has it`);
	if (status === 401) return new GoogleError("sign-in", "Google no longer takes this sign-in");
	if (reasons.includes("accessNotConfigured") || reasons.includes("SERVICE_DISABLED")) {
		return new GoogleError("api-off", `the ${api} API is off in the OAuth client's project`);
	}
	if (reasons.includes("insufficientPermissions") || reasons.includes("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) {
		return new GoogleError("sign-in", `the sign-in doesn't cover ${api}`);
	}
	return new GoogleError("failed", `${api} answered ${status}`);
}

function accessOf(answer: Record<string, unknown>): Access {
	const token = text(answer.access_token);
	if (token === "") throw new GoogleError("failed", "Google sent no access token");
	const seconds = typeof answer.expires_in === "number" ? answer.expires_in : 3600;
	return { token, expiresAt: Date.now() + (seconds - 120) * 1000 };
}

export async function bodyOf(response: Response): Promise<Record<string, unknown>> {
	try {
		return record(await response.json());
	} catch {
		return {};
	}
}

export const limit = (signal: AbortSignal) => AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]);
