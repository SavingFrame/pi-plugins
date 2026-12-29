// Which sessions are active, and which of a project's sessions show. Plain functions, no page code.
import type { SelectionRow } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";

const MINUTE = 60_000;
/** A session stays active this long after its last message. */
export const RECENT = 30 * MINUTE;
/** A failure stays active this long, so an old one doesn't stand at the top for good. */
export const FAILED_FOR = 24 * 60 * MINUTE;
/** How many sessions an open project shows. */
export const LATEST = 5;

/** What a session's state is read from: a `SelectionRow` and a present rail row's presence both are one. */
export type Facts = Pick<SelectionRow, "touchedAt" | "attention" | "summary" | "marks">;

/** Why a session is active, the most pressing first. */
const STATES = ["asks", "failed", "unread", "working", "recent"] as const;
export type State = (typeof STATES)[number];

/** Why the session is active at `now`; `undefined`: it isn't. `asks`: it has an open request for the reader. */
export function stateOf(facts: Facts, asks: boolean, now: number): State | undefined {
	if (asks || facts.attention === "needs-you") return "asks";
	const age = now - facts.touchedAt;
	if (facts.attention === "working") return "working";
	const read = facts.marks[ReadAt.name];
	const answered = facts.summary?.answeredAt;
	const unread = typeof read === "number" && typeof answered === "number" && read < answered;
	if (facts.attention === "failed" && (unread || age < FAILED_FOR)) return "failed";
	if (unread) return "unread";
	return age < RECENT ? "recent" : undefined;
}

/** Orders active sessions: the most pressing state first, then the newest activity. */
export function byUrgency(
	a: { readonly state: State; readonly touchedAt: number },
	b: { readonly state: State; readonly touchedAt: number },
): number {
	return STATES.indexOf(a.state) - STATES.indexOf(b.state) || b.touchedAt - a.touchedAt;
}

/**
 * The sessions a project shows of `sessions` (newest first): folded its active ones, open also the latest few, or all.
 */
export function shownOf<S>(
	sessions: readonly S[],
	isActive: (session: S) => boolean,
	how: "folded" | "latest" | "all",
): readonly S[] {
	if (how === "all") return sessions;
	return sessions.filter((session, at) => (how === "latest" && at < LATEST) || isActive(session));
}
