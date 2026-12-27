// Which answers to notify a person of, from their sessions as their own list shows them.
import type { SessionId } from "@earendil-works/pi-roam/v1";

/** Even "right away" waits this long: a page showing the answer needs a moment to say it was read. */
const GRACE_MS = 3000;
/** An answer older than this is never notified: after a restart, what is new is, not the past. */
export const FRESH_MS = 10 * 60_000;

/** A session as a person sees it: its newest answer, and up to which answer they read (`undefined`: never opened). */
export type Seen = {
	readonly session: SessionId;
	readonly name: string;
	readonly answeredAt: number;
	readonly readAt: number | undefined;
};

/** One device's unread answers and their waits: `rows` after each change, `end` when nobody listens any more. */
export class Waits {
	readonly #notify: (seen: Seen) => void;
	readonly #waiting = new Map<SessionId, { seen: Seen; readonly timer: ReturnType<typeof setTimeout> }>();
	/** The newest answer notified, per session. */
	readonly #done = new Map<SessionId, number>();
	readonly #since: number;
	#delay = GRACE_MS;

	/** `since`: answers up to then were notified before this start. `delay`: seconds an answer may stay unread. */
	constructor(since: number, delay: number, notify: (seen: Seen) => void) {
		this.#since = Math.max(since, Date.now() - FRESH_MS);
		this.#notify = notify;
		this.delay = delay;
	}

	/** Waits under way keep the delay they began with. */
	set delay(seconds: number) {
		this.#delay = Math.max(seconds * 1000, GRACE_MS);
	}

	rows(rows: readonly Seen[]): void {
		const unread = new Map(rows.filter((seen) => this.#isUnread(seen)).map((seen) => [seen.session, seen]));
		for (const [session, { timer }] of this.#waiting) {
			if (unread.has(session)) continue;
			clearTimeout(timer);
			this.#waiting.delete(session);
		}
		for (const [session, seen] of unread) {
			const waiting = this.#waiting.get(session);
			// A newer answer joins the wait under way: a busy agent never puts the notification off.
			if (waiting !== undefined) {
				waiting.seen = seen;
				continue;
			}
			const left = Math.min(Math.max(seen.answeredAt + this.#delay - Date.now(), 0), this.#delay);
			this.#waiting.set(session, { seen, timer: setTimeout(() => this.#ring(session), left) });
		}
	}

	end(): void {
		for (const { timer } of this.#waiting.values()) clearTimeout(timer);
		this.#waiting.clear();
	}

	#isUnread({ session, answeredAt, readAt }: Seen): boolean {
		return answeredAt > Math.max(this.#since, this.#done.get(session) ?? 0, readAt ?? 0);
	}

	#ring(session: SessionId): void {
		const waiting = this.#waiting.get(session);
		if (waiting === undefined) return;
		this.#waiting.delete(session);
		this.#done.set(session, waiting.seen.answeredAt);
		this.#notify(waiting.seen);
	}
}
