// What the briefing's tools answer: what one is written from, and the finished one resolved to the conversations and
// events it names; and the briefing as it still holds, for the page and for the agents people chat with.
import { randomUUID } from "node:crypto";
import {
	type Ctx,
	type EpochMs,
	epochNow,
	epochOf,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { idOf, iso, listEvents, oneEvent, timeOf } from "./agent-calendar.ts";
import { accountsOn, listed, type MailRefs, named, nameOf } from "./agent-mail.ts";
import type { Gathered, Line, MailRef, PublishArgs, Shown } from "./briefing-contract.ts";
import type { BriefingStore } from "./briefing-store.ts";
import { dayAt, timesOf } from "./days.ts";
import type { BriefingRead, Thread } from "./mail-contract.ts";

const DAY_MS = 86_400_000;
const NEW_MOST = 100;
const WAITING_MOST = 40;
/** How far back something is looked for that was perhaps overlooked. */
const WAITING_DAYS = 30;
/** The days whose events a briefing knows, today with them. */
const EVENT_DAYS = 8;
const OTHERS_MOST = 200;
const OTHERS_TOLD = 50;

export type BriefingRefs = MailRefs & { readonly briefings: Reference<typeof BriefingStore> };
type ServerCtx = Ctx<PiRoamPrincipal>;

/** Whether the owner wants to hear no more of a conversation as it is at `at`. */
async function quietIn(refs: BriefingRefs, ctx: ServerCtx) {
	const quiet = await refs.briefings.quiet({}, ctx);
	const mail = new Map(quiet.map(({ account, about, upTo }) => [`${account} ${about}`, upTo]));
	return {
		thread: ({ account, thread, at }: MailRef) => (mail.get(`${account} ${thread}`) ?? -1) >= at,
		events: quiet.filter(({ account }) => account === "").map(({ about }) => about),
	};
}

async function runOf(refs: BriefingRefs, ctx: ServerCtx) {
	const run = await refs.briefings.run({}, ctx);
	if (run === null) throw invalid("args", "agenda: no briefing is being written");
	return run;
}

/** The new conversations of the run: somebody else wrote last, after `since` and before it began. */
async function newMail(refs: BriefingRefs, { since, at }: { since: EpochMs; at: EpochMs }, ctx: ServerCtx) {
	const accounts = [...accountsOn(refs).keys()];
	const found = await refs.store.recent({ accounts, after: since, upTo: at }, ctx);
	return found.filter(({ last }) => !last.mine);
}

export async function gather(refs: BriefingRefs, ctx: ServerCtx): Promise<Gathered> {
	const run = await runOf(refs, ctx);
	const on = accountsOn(refs);
	const quiet = await quietIn(refs, ctx);
	const told = ({ thread, last }: { thread: Thread; last: Parameters<typeof listed>[2] }) =>
		listed(thread, on.get(thread.account) ?? "", last);
	const fresh = (await newMail(refs, run, ctx)).filter(({ thread }) => !quiet.thread(thread));
	const after = epochOf(run.at - WAITING_DAYS * DAY_MS);
	const older = await refs.store.recent({ accounts: [...on.keys()], after, upTo: run.since }, ctx);
	const waiting = older.filter(
		({ thread, last }) => !last.mine && !last.bulk && (last.direct || thread.unread) && !quiet.thread(thread),
	);
	const today = iso(run.at).slice(0, 10);
	const until = iso(dayAt(run.at, EVENT_DAYS - 1)).slice(0, 10);
	const { events, zone, partial, accountsOff } = await listEvents(refs.agenda, { from: today, to: until }, ctx);
	const last = await refs.briefings.briefing({}, ctx);
	return {
		now: iso(epochNow()),
		zone,
		since: iso(run.since),
		newMail: fresh.slice(0, NEW_MOST).map(told),
		moreMail: Math.max(0, fresh.length - NEW_MOST),
		waiting: waiting.slice(0, WAITING_MOST).map(told),
		events,
		quietEvents: quiet.events,
		partial,
		mailOff: refs.agenda.now.value.accounts.length - on.size,
		calendarsOff: accountsOff,
		// One written again on the same day is written anew.
		last:
			last === null || dayAt(last.at) === dayAt(run.at)
				? null
				: { at: iso(last.at), headline: last.headline, lines: last.lines.map(lineTold) },
	};
}

function lineTold({ section, title, text, when, mail, event }: Line) {
	return {
		section,
		title,
		text,
		...(when === null ? {} : { when: iso(when) }),
		...(mail === null ? {} : { conversation: nameOf(mail.account, mail.at, mail.thread) }),
		...(event === null ? {} : { event: event.id }),
	};
}

/** Puts a briefing on the dashboard, in place of the one before. */
export async function publish(
	refs: BriefingRefs,
	{ headline, lines }: Static<typeof PublishArgs>,
	ctx: ServerCtx,
): Promise<{ at: string }> {
	const run = await runOf(refs, ctx);
	const now = epochNow();
	const made: Line[] = [];
	for (const { section, title, text, when: about, conversation, event: id, until: stops } of lines) {
		let mail: MailRef | null = null;
		if (conversation !== undefined) {
			const { account, thread, upTo } = named(refs, conversation);
			if ((await refs.store.last({ account, thread }, ctx)) === null) {
				throw invalid("args", `agenda: there is no conversation "${conversation}"`);
			}
			mail = { account, thread, at: upTo };
		}
		const found = id === undefined ? undefined : await oneEvent(refs.agenda, id, ctx);
		const ends = [
			...(stops === undefined ? [] : [timeOf(stops, "end")]),
			...(found === undefined ? [] : [timesOf(found).end]),
		];
		const until = ends.length === 0 ? null : epochOf(Math.min(...ends));
		if (until !== null && until <= now) throw invalid("args", `agenda: this line is over already: "${title}"`);
		const event =
			found === undefined
				? null
				: {
						account: found.account,
						calendar: found.calendar,
						event: found.event,
						id: idOf(found),
						start: found.start,
						end: found.end,
					};
		const when = about !== undefined ? epochOf(timeOf(about, "start")) : found ? epochOf(timesOf(found).start) : null;
		made.push({ line: randomUUID(), section, title, text, when, mail, event, until });
	}
	const about = new Set(made.map(({ mail }) => mail && `${mail.account} ${mail.thread}`));
	const others = (await newMail(refs, run, ctx))
		.map(({ thread: { account, thread, at } }) => ({ account, thread, at }))
		.filter(({ account, thread }) => !about.has(`${account} ${thread}`))
		.slice(0, OTHERS_MOST);
	await refs.briefings.setBriefing({ at: now, since: run.since, upTo: run.at, headline, lines: made, others }, ctx);
	await refs.sync.changed(ctx);
	return { at: iso(now) };
}

/** The lines that still matter: not over, not answered, and their conversation neither archived nor deleted. */
async function holding(
	refs: Pick<BriefingRefs, "store">,
	lines: readonly Line[],
	ctx: ServerCtx,
): Promise<{ line: Line; thread: Thread | null }[]> {
	const now = Date.now();
	const open = lines.filter(({ until }) => until === null || until > now);
	const mails = open.flatMap(({ mail }) => mail ?? []);
	const states = await refs.store.states({ threads: mails }, ctx);
	const stateOf = new Map(mails.map((mail, at) => [mail, states[at] ?? null]));
	return open.flatMap((line): { line: Line; thread: Thread | null }[] => {
		if (line.mail === null) return [{ line, thread: null }];
		const state = stateOf.get(line.mail) ?? null;
		return state === null || state.answered || !state.thread.inbox ? [] : [{ line, thread: state.thread }];
	});
}

/** The briefing for the page. */
export async function shownBriefing(
	refs: Pick<BriefingRefs, "store" | "briefings">,
	ctx: ServerCtx,
): Promise<Shown | null> {
	const briefing = await refs.briefings.briefing({}, ctx);
	if (briefing === null) return null;
	const held = await holding(refs, briefing.lines, ctx);
	const others = await refs.store.states({ threads: briefing.others }, ctx);
	return {
		at: briefing.at,
		headline: briefing.headline,
		lines: held.map(({ line: { mail: _mail, until: _until, ...line }, thread }) => ({ ...line, thread })),
		others: others.flatMap((state) => state?.thread ?? []),
	};
}

/** The briefing for an agent a person asks about it, without what is kept from agents by now. */
export async function readBriefing(refs: BriefingRefs, ctx: ServerCtx): Promise<BriefingRead> {
	const briefing = await refs.briefings.briefing({}, ctx);
	if (briefing === null) return { briefing: null };
	const mailOn = accountsOn(refs);
	const calendarsOn = new Set(refs.agenda.now.value.accounts.filter(({ agents }) => agents).map((one) => one.account));
	// The headline tells of every account at once.
	const all = refs.agenda.now.value.accounts.every(({ account }) => mailOn.has(account) || calendarsOn.has(account));
	const lines = (await holding(refs, briefing.lines, ctx))
		.map(({ line }) => line)
		.filter(({ mail }) => mail === null || mailOn.has(mail.account))
		.filter(({ event }) => event === null || calendarsOn.has(event.account));
	const left = briefing.others.filter(({ account }) => mailOn.has(account));
	const states = await refs.store.states({ threads: left.slice(0, OTHERS_TOLD) }, ctx);
	return {
		briefing: {
			at: iso(briefing.at),
			headline: all ? briefing.headline : "",
			lines: lines.map(lineTold),
			notMentioned: states.flatMap((state) => {
				if (state === null) return [];
				const { account, at, thread, people, subject } = state.thread;
				return [{ conversation: nameOf(account, at, thread), from: people.map((one) => one || "me"), subject }];
			}),
			more: Math.max(0, left.length - OTHERS_TOLD),
		},
	};
}
