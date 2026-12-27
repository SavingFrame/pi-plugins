// The owner's hold of the mail, its lists asked again as they change, and one conversation.
import { BACKGROUND_CONTEXT, type Context, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type Held, type Hold, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type Conversation, Mail, type Thread } from "./mail-contract.ts";
import { useOwner } from "./use-agenda.ts";

const BOXES = ["boxes"] as const;
const SYNCING = ["syncing"] as const;
const REVISION = ["revision"] as const;

export type HeldMail = Held<typeof Mail, typeof BOXES>;

/** The mail with its mailboxes, for an owner; loading for anyone else (nothing asked). */
export function useMail(): Hold<typeof Mail, typeof BOXES> {
	return useHeld(Mail, useOwner() ? {} : undefined, BOXES);
}

export function useMailSyncing(): boolean {
	const hold = useHeld(Mail, {}, SYNCING);
	return hold.kind === "ready" && hold.held.data.syncing;
}

function useRevision(): number | undefined {
	const changes = useHeld(Mail, {}, REVISION);
	return changes.kind === "ready" ? changes.held.data.revision : undefined;
}

export type Asked<T> = { readonly value: T | undefined; readonly error: string | undefined };

/** What `ask` answers, asked again when `key` changes (`undefined`: not yet); the answer before stays when `keep`. */
export function useAsked<T>(key: string | undefined, keep: boolean, ask: (ctx: Context) => Promise<T>): Asked<T> {
	const [found, setFound] = useState<Asked<T>>({ value: undefined, error: undefined });
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` holds everything `ask` asks for.
	useEffect(() => {
		if (!keep) setFound({ value: undefined, error: undefined });
		if (key === undefined) return;
		const ended = new AbortController();
		ask(withAbortSignal(ended.signal, BACKGROUND_CONTEXT)).then(
			(value) => {
				if (!ended.signal.aborted) setFound({ value, error: undefined });
			},
			(error: unknown) => {
				if (ended.signal.aborted) return;
				setFound((before) => ({ ...before, error: error instanceof Error ? error.message : String(error) }));
			},
		);
		return () => ended.abort();
	}, [key]);
	return found;
}

/** The newest `limit` conversations of the inbox, of one account or (`""`) all. */
export function useThreads(held: HeldMail, account: string, limit: number) {
	const revision = useRevision();
	const key = revision === undefined ? undefined : JSON.stringify([account, limit, revision]);
	return useAsked(key, true, (ctx) => held.plain.threads({ account, limit }, ctx));
}

/** What Gmail finds for `text`; nothing asked for `""`. */
export function useSearch(held: HeldMail, text: string, account: string) {
	const key = text === "" ? undefined : JSON.stringify([text, account]);
	return useAsked(key, false, (ctx) => held.plain.search({ text, account }, ctx));
}

/** The conversation in full, asked again when a message comes in. */
export function useConversation(held: HeldMail, { account, thread, at }: Thread): Asked<Conversation> {
	return useAsked(JSON.stringify([account, thread, at]), true, (ctx) => held.plain.thread({ account, thread }, ctx));
}

/** The address a message's HTML shows from; each works for one load. */
export function useFrame(held: HeldMail, account: string, message: string, images: boolean): Asked<string> {
	return useAsked(JSON.stringify([account, message, images]), true, (ctx) =>
		held.plain.frame({ account, message, images }, ctx),
	);
}
