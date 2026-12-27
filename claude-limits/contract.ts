// What the plugin shares between the server and the page: the Claude limits object (owners only: the usage is of the
// Claude account signed in on the server's machine), and the app's id. Data only: every facet imports it.
import {
	arr,
	bool,
	EpochMs,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { claudeLimitsPlugin } from "./plugin.ts";

/** The Claude limits page (`archie.claude-limits.app`). */
export const LimitsApp = claudeLimitsPlugin.app("app");

/** One limit: the 5-hour window, the week over all models, or the week of one model (`name`: which). */
export const Limit = obj({
	kind: oneOf("session", "weekly", "model"),
	name: str(),
	/** How much of it is used, 0 to 100 (more once past it). */
	percent: num(),
	resetsAt: union([EpochMs, nul()]),
});
export type Limit = Static<typeof Limit>;

/** A share of this week's usage: `percent` of what was used, not of the limit. */
export const Share = obj({ key: str(), name: str(), percent: num() });
export type Share = Static<typeof Share>;

/** What one read of the usage said. */
export const Usage = obj({
	readAt: EpochMs,
	/** The plan as Claude names it ("pro"), `""` when it doesn't say. */
	plan: str(),
	limits: arr(Limit),
	shares: arr(Share),
	/** Whether usage past the limits goes on, paid by usage credits. */
	credits: bool(),
	/** From which percentages Claude calls a limit close and critical. */
	warnFrom: num(),
	criticalFrom: num(),
});
export type Usage = Static<typeof Usage>;

/** Why the last read gave nothing: no `claude` found, no subscription signed in, or anything else. */
export const Problem = oneOf("missing", "signed-out", "failed");
export type Problem = Static<typeof Problem>;

/** An account's limits as last read: a failed read keeps the numbers before it and says why (`problem`). */
export const Account = obj({
	/** Its config folder's name (".claude-work"). */
	id: str(),
	/** What its folder calls it ("work"), `""` for the usual account. */
	name: str(),
	usage: union([Usage, nul()]),
	problem: union([Problem, nul()]),
});
export type Account = Static<typeof Account>;

/** The limits of every Claude account on the server's machine, for owners; none before the first read. */
export const ClaudeLimits = claudeLimitsPlugin.remote("limits", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { accounts: arr(Account), reading: bool() },
	methods: {
		/** Reads every account's usage now; a read already running is joined. */
		refresh: method(),
	},
});
