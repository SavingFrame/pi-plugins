// The daily briefing's parts on the dashboard: what is worth a look as cards, what is coming up by date, the mail it left
// out, and the sheet a line opens: its mail or event, with the way to ask about it or hear no more of it.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type Context, epochOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	ErrorLine,
	ForumIcon,
	InboxIcon,
	RowSheet,
	useAction,
	useLinks,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { askNext } from "./asking.ts";
import type { EventRef, Shown, ShownLine } from "./briefing-contract.ts";
import { type CalendarEvent, ChatPageKind } from "./contract.ts";
import styles from "./dashboard.module.css";
import { dayAt } from "./days.ts";
import { EventSheet } from "./event-sheet.tsx";
import type { Thread } from "./mail-contract.ts";
import { ThreadRow } from "./mail-page.tsx";
import { ThreadView } from "./mail-thread.tsx";
import { messages } from "./messages.ts";
import type { HeldAgenda } from "./use-agenda.ts";
import type { HeldBriefings } from "./use-briefing.ts";
import { useMail } from "./use-mail.ts";

/** What a press opens: a line with its mail or event, a mail no line is about, or an event of today. */
export type Opened = { readonly line?: ShownLine; readonly thread?: Thread; readonly event?: CalendarEvent };

type Place = { readonly agenda: HeldAgenda; readonly held: HeldBriefings; readonly workspace: WorkspaceId };

const nameOf = ({ title, text }: ShownLine) => title || text;
const opens = ({ thread, event }: ShownLine) => thread !== null || event !== null;

/** Opens the Chat page with a question about the line begun. */
function useAsk(workspace: WorkspaceId): ((line: ShownLine) => void) | undefined {
	const { t } = useMessages(messages);
	const links = useLinks();
	const pages = useThings(workspace, { kind: ChatPageKind });
	const page = pages.kind === "ready" ? pages.rows[0] : undefined;
	if (page === undefined) return undefined;
	return (line) => {
		askNext({ key: line.line, words: t("askWords", nameOf(line)) });
		links.open({ kind: "thing", workspace, thing: page.thing });
	};
}

/** What is new or was perhaps missed, a card each, and the mail no line is about. */
export function Cards({
	agenda,
	held,
	workspace,
	shown,
	now,
	onOpen,
}: Place & { readonly shown: Shown; readonly now: number; readonly onOpen: (opened: Opened) => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const ask = useAsk(workspace);
	const dayOf = useDayOf(now);
	const [all, setAll] = useState(false);
	const sourceOf = ({ thread, event }: ShownLine) =>
		thread !== null
			? t("fromMail", thread.people.find((name) => name !== "") ?? "")
			: event !== null
				? t("fromCalendar")
				: "";
	const lines = shown.lines.filter(({ section }) => section !== "soon");
	const colors = new Map(agenda.data.accounts.map((one) => [one.account, one.color]));
	const cards = useRef<HTMLUListElement>(null);
	const dropped = useRef<{ readonly line: string; readonly at: number }>(undefined);
	// A dropped card takes the focus with it: on to the card in its place, unless the person moved it.
	useEffect(() => {
		const was = dropped.current;
		if (was === undefined || action.pending) return;
		if (action.error === undefined && shown.lines.some(({ line }) => line === was.line)) return;
		dropped.current = undefined;
		const at = document.activeElement;
		if (action.error !== undefined || (at !== null && !at.contains(cards.current))) return;
		const all = cards.current?.querySelectorAll<HTMLElement>("[data-agenda-dismiss]") ?? [];
		all[Math.min(was.at, all.length - 1)]?.focus();
	}, [shown, action.pending, action.error]);
	return (
		<section data-agenda-cards>
			<h2 className={styles.label}>{t("worthLook")}</h2>
			<ErrorLine text={action.error} />
			{lines.length === 0 && <p className={styles.quiet}>{t("allGone")}</p>}
			<ul className={styles.cards} ref={cards}>
				{lines.map((line, at) => (
					<li
						className={styles.card}
						data-agenda-card={line.section}
						data-plain={opens(line) ? undefined : ""}
						key={line.line}
					>
						{line.section === "missed" && <span className={styles.missed}>{t("mayHaveMissed")}</span>}
						{opens(line) ? (
							<button className={styles.cardTitle} onClick={() => onOpen({ line })} type="button">
								{nameOf(line)}
							</button>
						) : (
							<h3 className={styles.cardTitle}>{nameOf(line)}</h3>
						)}
						{line.title !== "" && line.text !== "" && <p className={styles.cardText}>{line.text}</p>}
						<div className={styles.cardFoot}>
							<span className={styles.quiet}>
								{[sourceOf(line), line.when === null ? "" : dayOf(line.when)]
									.filter((one) => one !== "")
									.join(" · ")}
							</span>
							<span className={styles.cardActions}>
								{ask !== undefined && (
									<Button
										aria-label={t("askAbout", nameOf(line))}
										hierarchy="tertiary"
										onClick={() => ask(line)}
									>
										{t("ask")}
									</Button>
								)}
								<IconButton
									aria-label={t("dismissLine", nameOf(line))}
									data-agenda-dismiss
									density="default"
									disabled={action.pending}
									onClick={() => {
										dropped.current = { line: line.line, at };
										action.run((ctx) => held.plain.dismiss({ line: line.line }, ctx));
									}}
									title={t("dismiss")}
								>
									<CloseIcon />
								</IconButton>
							</span>
						</div>
					</li>
				))}
			</ul>
			{shown.others.length > 0 && (
				<div className={styles.others} data-agenda-others>
					<Button aria-expanded={all} hierarchy="tertiary" onClick={() => setAll(!all)}>
						{t("others", shown.others.length)}
					</Button>
					{all &&
						shown.others.map((thread) => (
							<ThreadRow
								colors={colors}
								key={`${thread.account} ${thread.thread}`}
								onOpen={() => onOpen({ thread })}
								thread={thread}
							/>
						))}
				</div>
			)}
		</section>
	);
}

/** The day a line is about, with its time if it has one. */
function useDayOf(now: number): (when: number) => string {
	const { t } = useMessages(messages);
	const today = dayAt(now);
	return (when) => {
		const day = dayAt(when);
		const name = day === today ? t("today") : day === dayAt(today, 1) ? t("tomorrow") : t("shortDay", when);
		return when === day ? name : `${name}, ${t("clock", when)}`;
	};
}

/** What is coming up, the soonest first; what has no day last. */
export function Soon({
	shown,
	now,
	onOpen,
}: Pick<Place, "agenda"> & {
	readonly shown: Shown;
	readonly now: number;
	readonly onOpen: (opened: Opened) => void;
}) {
	const { t } = useMessages(messages);
	const dayOf = useDayOf(now);
	const lines = shown.lines
		.filter(({ section }) => section === "soon")
		.toSorted((a, b) => (a.when ?? Number.POSITIVE_INFINITY) - (b.when ?? Number.POSITIVE_INFINITY));
	if (lines.length === 0) return null;
	return (
		<section className={styles.panel} data-agenda-soon>
			<h2 className={styles.label}>{t("comingUp")}</h2>
			<ul className={styles.list}>
				{lines.map((line) => (
					<li key={line.line}>
						<button className={styles.item} onClick={() => onOpen({ line })} type="button">
							<span className={styles.quiet}>{line.when === null ? t("someDay") : dayOf(line.when)}</span>
							<span>{nameOf(line)}</span>
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}

/** The sheet of what was opened. */
export function Source({
	agenda,
	held,
	workspace,
	opened,
	onClose,
}: Place & { readonly opened: Opened; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const { line, event } = opened;
	const thread = opened.thread ?? line?.thread ?? undefined;
	const actions = line && <Actions held={held} line={line} onClose={onClose} workspace={workspace} />;
	if (event !== undefined) return <EventSheet actions={actions} event={event} held={agenda} onClose={onClose} />;
	const email = agenda.data.accounts.find((one) => one.account === thread?.account)?.email ?? "";
	return (
		<RowSheet Icon={InboxIcon} line={email} onClose={onClose} title={t(thread === undefined ? "comingUp" : "mail")}>
			{() => (
				<div className={styles.sheet}>
					{thread === undefined && line !== undefined && (
						<p>
							{nameOf(line)}
							{line.title !== "" && line.text !== "" && <span className={styles.more}>{line.text}</span>}
						</p>
					)}
					{actions}
					{thread !== undefined && <Mail email={email} onClose={onClose} thread={thread} />}
				</div>
			)}
		</RowSheet>
	);
}

/** Apart, so that only an opened mail holds the mailboxes. */
function Mail(props: { readonly email: string; readonly thread: Thread; readonly onClose: () => void }) {
	const mail = useMail();
	const { t } = useMessages(messages);
	if (mail.kind === "failed") return <ErrorLine text={mail.error} />;
	return mail.kind === "ready" ? (
		<ThreadView {...props} held={mail.held} />
	) : (
		<p className={styles.quiet}>{t("loading")}</p>
	);
}

function Actions({
	held,
	line,
	workspace,
	onClose,
}: Omit<Place, "agenda"> & { readonly line: ShownLine; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const ask = useAsk(workspace);
	return (
		<div className={styles.links}>
			{ask !== undefined && (
				<Button hierarchy="secondary" iconStart={<ForumIcon />} onClick={() => ask(line)}>
					{t("askThis")}
				</Button>
			)}
			<Button
				hierarchy="tertiary"
				onClick={() =>
					action.run(async (ctx) => {
						await held.plain.dismiss({ line: line.line }, ctx);
						onClose();
					})
				}
				pending={action.pending}
			>
				{t("dismiss")}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The event a line is about, as the calendar has it now; `undefined` once it is gone. */
export async function eventOf(
	agenda: HeldAgenda,
	ref: EventRef,
	ctx: Context | undefined,
): Promise<CalendarEvent | undefined> {
	// A day more on both sides: all-day events are kept at midnight UTC.
	const range = { from: epochOf(dayAt(ref.start, -1)), to: epochOf(dayAt(ref.end, 2)) };
	const { events } = await agenda.plain.events(range, ctx ?? BACKGROUND_CONTEXT);
	return events.find((one) => one.account === ref.account && one.calendar === ref.calendar && one.event === ref.event);
}
