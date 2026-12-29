// The Calendar page: the days it shows, the ways to draw them, and what needs the owner (an account to sign in again).
import { Button, Heading, IconButton, Notice, SegmentedControl, Text } from "@earendil-works/elanor-react";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	GroupIcon,
	RefreshIcon,
	useAction,
	useMessages,
	useNarrowViewport,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { AccountsSheet } from "./accounts-sheet.tsx";
import styles from "./calendar.module.css";
import type { CalendarEvent, Problem } from "./contract.ts";
import { dayAt, daysOf, firstDayOf, step, VIEWS, type View } from "./days.ts";
import { EventSheet } from "./event-sheet.tsx";
import { messages } from "./messages.ts";
import { Setup, SignIn } from "./sign-in.tsx";
import { type HeldAgenda, useAgenda, useEvents, useNow, useOwner, useSyncing } from "./use-agenda.ts";
import { ListView, MonthView, WeekView } from "./views.tsx";

export function CalendarPage() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useAgenda();
	const ready = owner && hold.kind === "ready" ? hold.held : undefined;
	return (
		<div className={styles.scroll}>
			<div className={styles.page}>
				{ready !== undefined && ready.data.accounts.length > 0 ? (
					<Calendar held={ready} />
				) : (
					<>
						<Heading level={1} size={2}>
							{t("title")}
						</Heading>
						{ready !== undefined ? (
							<Setup held={ready} />
						) : !owner ? (
							<Text>{t("ownersOnly")}</Text>
						) : hold.kind === "failed" ? (
							<ErrorLine text={hold.error} />
						) : (
							<Text>{t("loading")}</Text>
						)}
					</>
				)}
			</div>
		</div>
	);
}

const LABELS = { month: "viewMonth", week: "viewWeek", list: "viewList" } as const satisfies Record<View, string>;
const KEPT = "archie.agenda.view";
const ACCOUNTS = "accounts";
const EVENT = "event";

/** The view this browser showed last; else the list on a phone and the month elsewhere. */
function firstView(narrow: boolean): View {
	const kept = localStorage.getItem(KEPT);
	return VIEWS.find((view) => view === kept) ?? (narrow ? "list" : "month");
}

function Calendar({ held }: { readonly held: HeldAgenda }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const [view, setView] = useState(() => firstView(narrow));
	const [at, setAt] = useState(() => dayAt(Date.now()));
	const [opened, setOpened] = useState<CalendarEvent>();
	const now = useNow();
	const sheet = useSheet();
	const action = useAction(held);
	const syncing = useSyncing();
	const days = useMemo(() => daysOf(view, at, firstDayOf(navigator.language)), [view, at]);
	const first = days[0] ?? at;
	const last = days.at(-1) ?? at;
	const { events, partial, loaded, error } = useEvents(held, first, last);
	const colors = new Map(held.data.accounts.map(({ account, color }) => [account, color]));
	const show = (next: View) => {
		localStorage.setItem(KEPT, next);
		setView(next);
	};
	const shared = {
		days,
		events,
		now,
		colorOf: ({ account }: CalendarEvent) => colors.get(account) ?? 0,
		onOpen: (event: CalendarEvent) => {
			setOpened(event);
			sheet.open(EVENT);
		},
	};
	return (
		<>
			<header className={styles.head}>
				<Heading level={1} size={2}>
					{view === "month" ? t("month", at) : t("range", first, last)}
				</Heading>
				<div className={styles.tools}>
					<Button hierarchy="secondary" onClick={() => setAt(dayAt(Date.now()))}>
						{t("today")}
					</Button>
					<IconButton aria-label={t("previous")} density="default" onClick={() => setAt(step(view, at, -1))}>
						<ChevronLeftIcon />
					</IconButton>
					<IconButton aria-label={t("next")} density="default" onClick={() => setAt(step(view, at, 1))}>
						<ChevronRightIcon />
					</IconButton>
					<SegmentedControl.Root
						aria-label={t("viewLabel")}
						onValueChange={([next]) => {
							if (next !== undefined) show(next as View);
						}}
						value={[view]}
					>
						{VIEWS.map((one) => (
							<SegmentedControl.Item key={one} value={one}>
								{t(LABELS[one])}
							</SegmentedControl.Item>
						))}
					</SegmentedControl.Root>
					<IconButton
						aria-busy={syncing}
						aria-label={t("refresh")}
						density="default"
						disabled={syncing || action.pending}
						onClick={() => action.run((ctx) => held.plain.sync(ctx))}
					>
						<RefreshIcon />
					</IconButton>
					<IconButton
						aria-label={t("accounts")}
						data-agenda-accounts
						density="default"
						onClick={() => sheet.open(ACCOUNTS)}
					>
						<GroupIcon />
					</IconButton>
				</div>
			</header>
			<Problems held={held} />
			<ErrorLine text={error ?? action.error} />
			{partial && <p className={styles.quiet}>{t("partial")}</p>}
			{view === "month" ? (
				<MonthView
					{...shared}
					month={at}
					onDay={(day) => {
						setAt(day);
						show("list");
					}}
				/>
			) : view === "week" ? (
				<WeekView {...shared} />
			) : (
				<ListView {...shared} failed={error !== undefined} loaded={loaded} />
			)}
			{sheet.isOpen(ACCOUNTS) && <AccountsSheet held={held} onClose={() => sheet.close()} />}
			{sheet.isOpen(EVENT) && opened !== undefined && (
				<EventSheet event={opened} held={held} onClose={() => sheet.close()} />
			)}
		</>
	);
}

const PROBLEMS = {
	"sign-in": "problemSignIn",
	client: "problemClient",
	"api-off": "problemApi",
	failed: "problemFailed",
} as const satisfies Record<Problem, string>;

/** What keeps an account from syncing, with the way to mend it. */
function Problems({ held }: { readonly held: HeldAgenda }) {
	const { t } = useMessages(messages);
	return held.data.accounts.map(
		({ account, email, problem }) =>
			problem !== null && (
				<div className={styles.problem} data-agenda-problem={problem} key={account}>
					<Notice.Root semantic="warning">
						<Notice.Icon />
						<Notice.Title>{t(PROBLEMS[problem], email)}</Notice.Title>
					</Notice.Root>
					{problem === "sign-in" && <SignIn email={email} held={held} />}
				</div>
			),
	);
}
