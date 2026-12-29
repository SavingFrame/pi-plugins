// What the page's parts share: the owner's hold of the agenda, the events of the days shown, and the time.
import {
	BACKGROUND_CONTEXT,
	epochOf,
	type MessagesOf,
	type Translator,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type Held, type Hold, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { Agenda, type Calendar, type CalendarEvent, type Connecting } from "./contract.ts";
import { dayAt } from "./days.ts";
import type { messages } from "./messages.ts";

const READ = ["accounts"] as const;

/** The plugin's texts in the reader's language. */
export type AgendaWords = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;
export type HeldAgenda = Held<typeof Agenda, typeof READ>;

export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** The agenda with its accounts, for an owner; the parts below read the rest themselves. Loading for anyone else (nothing asked). */
export function useAgenda(): Hold<typeof Agenda, typeof READ> {
	return useHeld(Agenda, useOwner() ? {} : undefined, READ);
}

// Each part reads only what it draws, so a change redraws no other. For an owner's page only.
const CLIENT = ["client"] as const;
const CALENDARS = ["calendars"] as const;
const CONNECTING = ["connecting"] as const;
const SYNCING = ["syncing"] as const;
const REVISION = ["revision"] as const;

/** The OAuth client's id, `""` for none; `undefined` while it loads, as for each of these. */
export function useClient(): string | undefined {
	const hold = useHeld(Agenda, {}, CLIENT);
	return hold.kind === "ready" ? hold.held.data.client : undefined;
}

export function useCalendars(): readonly Calendar[] | undefined {
	const hold = useHeld(Agenda, {}, CALENDARS);
	return hold.kind === "ready" ? hold.held.data.calendars : undefined;
}

export function useConnecting(): Connecting | undefined {
	const hold = useHeld(Agenda, {}, CONNECTING);
	return hold.kind === "ready" ? hold.held.data.connecting : undefined;
}

export function useSyncing(): boolean {
	const hold = useHeld(Agenda, {}, SYNCING);
	return hold.kind === "ready" && hold.held.data.syncing;
}

type Found = { readonly events: readonly CalendarEvent[]; readonly partial: boolean; readonly days: string };
const NONE: Found = { events: [], partial: false, days: "" };

/**
 * The events of the days from `first` to `last`, asked again when they change; the ones before stay meanwhile. Until
 * `loaded`, none on a day doesn't mean the day is free.
 */
export function useEvents(held: HeldAgenda, first: number, last: number) {
	const { plain } = held;
	const changes = useHeld(Agenda, {}, REVISION);
	const revision = changes.kind === "ready" ? changes.held.data.revision : undefined;
	const [found, setFound] = useState(NONE);
	const days = `${first} ${last}`;
	const [error, setError] = useState<string>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `revision` says when to ask anew.
	useEffect(() => {
		if (revision === undefined) return;
		const ended = new AbortController();
		// A day more on both sides: all-day events are kept at midnight UTC.
		const range = { from: epochOf(dayAt(first, -1)), to: epochOf(dayAt(last, 2)) };
		plain.events(range, withAbortSignal(ended.signal, BACKGROUND_CONTEXT)).then(
			(answer) => {
				if (ended.signal.aborted) return;
				setFound({ ...answer, days });
				setError(undefined);
			},
			(failure: unknown) => {
				if (!ended.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure));
			},
		);
		return () => ended.abort();
	}, [first, last, revision]);
	return { events: found.events, partial: found.partial, loaded: found.days === days, error };
}

/** The time now, moving twice a minute. */
export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}
