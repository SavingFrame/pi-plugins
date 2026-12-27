// The owner's hold of the daily briefing, asked again as it or the mail changes.
import { type Held, type Hold, useHeld } from "@earendil-works/pi-roam/v1/web";
import { Briefings } from "./briefing-contract.ts";
import { useOwner } from "./use-agenda.ts";
import { useAsked } from "./use-mail.ts";

const READ = ["checked", "revision"] as const;
export type HeldBriefings = Held<typeof Briefings, typeof READ>;

/** For an owner; loading for anyone else (nothing asked). */
export function useBriefings(): Hold<typeof Briefings, typeof READ> {
	return useHeld(Briefings, useOwner() ? {} : undefined, READ);
}

export function useBriefing(held: HeldBriefings) {
	return useAsked(String(held.data.revision), true, (ctx) => held.plain.now({}, ctx));
}

/** The settings, asked again as `saved` rises. */
export function useSettings(held: HeldBriefings, saved: number) {
	return useAsked(String(saved), true, (ctx) => held.plain.settings({}, ctx));
}
