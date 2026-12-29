// The Mail page: the inbox of every account together, by date, or of one; a search in all of the mail; and beside the
// list (or over it, on a narrow page) the conversation picked.
import { Button, Heading, IconButton, Notice, Text } from "@earendil-works/elanor-react";
import {
	ArrowBackIcon,
	ErrorLine,
	GroupIcon,
	RefreshIcon,
	SearchField,
	useAction,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { AccountsSheet } from "./accounts-sheet.tsx";
import calendar from "./calendar.module.css";
import { dayAt } from "./days.ts";
import styles from "./mail.module.css";
import type { Thread } from "./mail-contract.ts";
import { ThreadView } from "./mail-thread.tsx";
import { messages } from "./messages.ts";
import { Setup, SignIn } from "./sign-in.tsx";
import { type HeldAgenda, useAgenda, useNow, useOwner } from "./use-agenda.ts";
import { type HeldMail, useMail, useMailSyncing, useSearch, useThreads } from "./use-mail.ts";

export function MailPage() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const agenda = useAgenda();
	const mail = useMail();
	const ready = owner && agenda.kind === "ready" && mail.kind === "ready";
	const error = agenda.kind === "failed" ? agenda.error : mail.kind === "failed" ? mail.error : undefined;
	return (
		<div className={`${calendar.scroll} ${styles.scroll}`}>
			<div className={`${calendar.page} ${styles.page}`} data-agenda-mail>
				{ready && agenda.held.data.accounts.length > 0 ? (
					<Mailboxes agenda={agenda.held} held={mail.held} />
				) : (
					<>
						<Heading level={1} size={2}>
							{t("mail")}
						</Heading>
						{!owner ? (
							<Text>{t("mailOwnersOnly")}</Text>
						) : ready ? (
							<Setup held={agenda.held} />
						) : error !== undefined ? (
							<ErrorLine text={error} />
						) : (
							<Text>{t("loading")}</Text>
						)}
					</>
				)}
			</div>
		</div>
	);
}

const ACCOUNTS = "accounts";
const THREAD = "thread";

function Mailboxes({ agenda, held }: { readonly agenda: HeldAgenda; readonly held: HeldMail }) {
	const { t } = useMessages(messages);
	const [picked, setPicked] = useState("");
	const [typed, setTyped] = useState("");
	const [searched, setSearched] = useState("");
	const [opened, setOpened] = useState<Thread>();
	const sheet = useSheet();
	const action = useAction(held);
	const syncing = useMailSyncing();
	const { accounts } = agenda.data;
	const boxes = new Set(held.data.boxes.map(({ account }) => account));
	// An account removed meanwhile is no filter.
	const account = boxes.has(picked) ? picked : "";
	const reading = sheet.isOpen(THREAD) ? opened : undefined;
	const list = {
		held,
		account,
		colors: new Map(accounts.map((one) => [one.account, one.color])),
		reading,
		onOpen: (thread: Thread) => {
			setOpened(thread);
			if (!sheet.isOpen(THREAD)) sheet.open(THREAD);
		},
	};
	return (
		<>
			<header className={calendar.head}>
				<Heading level={1} size={2}>
					{t("mail")}
				</Heading>
				<div className={calendar.tools}>
					<IconButton
						aria-busy={syncing}
						aria-label={t("refresh")}
						density="default"
						disabled={syncing || action.pending}
						onClick={() => action.run((ctx) => held.plain.sync(ctx))}
					>
						<RefreshIcon />
					</IconButton>
					<IconButton aria-label={t("accounts")} density="default" onClick={() => sheet.open(ACCOUNTS)}>
						<GroupIcon />
					</IconButton>
				</div>
			</header>
			<State agenda={agenda} held={held} />
			<ErrorLine text={action.error} />
			{boxes.size > 0 && (
				<div className={styles.panes} data-reading={reading !== undefined || undefined}>
					<div className={styles.list}>
						<form
							onSubmit={(event) => {
								event.preventDefault();
								setSearched(typed.trim());
							}}
						>
							<SearchField
								autoFocus={false}
								onChange={(text) => {
									setTyped(text);
									if (text === "") setSearched("");
								}}
								placeholder={t("searchMail")}
								value={typed}
							/>
						</form>
						{boxes.size > 1 && (
							<fieldset className={styles.filter}>
								<legend className={calendar.hidden}>{t("accountLabel")}</legend>
								{["", ...boxes].map((one) => (
									<button
										aria-pressed={one === account}
										className={styles.chip}
										data-color={list.colors.get(one)}
										key={one}
										onClick={() => setPicked(one)}
										type="button"
									>
										{one === "" ? t("allAccounts") : accounts.find((row) => row.account === one)?.email}
									</button>
								))}
							</fieldset>
						)}
						<div className={styles.rows} key={`${searched} ${account}`}>
							{searched === "" ? <Threads {...list} /> : <Results {...list} text={searched} />}
						</div>
					</div>
					<div className={styles.reading} key={reading && `${reading.account} ${reading.thread}`}>
						{reading === undefined ? (
							<p className={calendar.quiet}>{t("pickThread")}</p>
						) : (
							<>
								<div className={styles.back}>
									<Button hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={() => sheet.close()}>
										{t("back")}
									</Button>
								</div>
								<ThreadView
									email={accounts.find((one) => one.account === reading.account)?.email ?? ""}
									held={held}
									onClose={() => sheet.close()}
									thread={reading}
								/>
							</>
						)}
					</div>
				</div>
			)}
			{sheet.isOpen(ACCOUNTS) && <AccountsSheet held={agenda} onClose={() => sheet.close()} />}
		</>
	);
}

/** Which accounts have no mail here yet, or couldn't be synced, with the way to mend it. */
function State({ agenda, held }: { readonly agenda: HeldAgenda; readonly held: HeldMail }) {
	const { t } = useMessages(messages);
	const boxes = new Map(held.data.boxes.map((box) => [box.account, box]));
	return agenda.data.accounts.map(({ account, email }) => {
		const box = boxes.get(account);
		const problem = box === undefined ? "missing" : box.problem;
		if (problem === null) {
			if (box?.syncedAt !== null) return null;
			return (
				<p className={calendar.quiet} key={account}>
					{t("mailFirst", email)}
				</p>
			);
		}
		const text = {
			missing: "mailMissing",
			"sign-in": "problemSignIn",
			client: "problemClient",
			"api-off": "mailProblemApi",
			failed: "problemFailed",
		} as const;
		return (
			<div className={calendar.problem} data-agenda-mail-problem={problem} key={account}>
				<Notice.Root semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t(text[problem], email)}</Notice.Title>
				</Notice.Root>
				{(problem === "missing" || problem === "sign-in") && <SignIn email={email} held={agenda} />}
			</div>
		);
	});
}

type ListProps = {
	readonly held: HeldMail;
	readonly account: string;
	readonly colors: ReadonlyMap<string, number>;
	readonly reading: Thread | undefined;
	readonly onOpen: (thread: Thread) => void;
};

const STEP = 50;
const MOST = 1000;

function Threads(list: ListProps) {
	const { t } = useMessages(messages);
	const [limit, setLimit] = useState(STEP);
	const { value, error } = useThreads(list.held, list.account, limit);
	return (
		<section className={styles.box} data-agenda-inbox>
			<ErrorLine text={error} />
			{value === undefined && error === undefined && <p className={calendar.quiet}>{t("loading")}</p>}
			{value?.threads.length === 0 && <p className={calendar.quiet}>{t("noMailHere")}</p>}
			{value?.threads.map((thread) => (
				<ThreadRow {...list} key={`${thread.account} ${thread.thread}`} thread={thread} />
			))}
			{value?.more === true && limit < MOST && (
				<div>
					<Button hierarchy="tertiary" onClick={() => setLimit(Math.min(MOST, limit + STEP * 2))}>
						{t("showMore")}
					</Button>
				</div>
			)}
		</section>
	);
}

function Results({ text, ...list }: ListProps & { readonly text: string }) {
	const { t } = useMessages(messages);
	const { value, error } = useSearch(list.held, text, list.account);
	return (
		<section className={styles.box} data-agenda-results>
			<h2 className={calendar.label}>{t("results")}</h2>
			<ErrorLine text={error} />
			{value === undefined && error === undefined && <p className={calendar.quiet}>{t("searching")}</p>}
			{value?.partial === true && <p className={calendar.quiet}>{t("searchPartial")}</p>}
			{value?.threads.length === 0 && <p className={calendar.quiet}>{t("noResults")}</p>}
			{value?.threads.map((thread) => (
				<ThreadRow {...list} key={`${thread.account} ${thread.thread}`} thread={thread} />
			))}
		</section>
	);
}

/** A conversation as a row of a list. */
export function ThreadRow({
	thread,
	colors,
	reading,
	onOpen,
}: Pick<ListProps, "colors" | "onOpen"> & { readonly thread: Thread; readonly reading?: Thread | undefined }) {
	const { t } = useMessages(messages);
	const today = dayAt(useNow());
	const { at, count, people, subject, snippet, unread, tags } = thread;
	return (
		<button
			aria-current={reading?.thread === thread.thread && reading.account === thread.account ? true : undefined}
			className={styles.row}
			data-agenda-thread-row={thread.thread}
			data-color={colors.get(thread.account) ?? 0}
			data-unread={unread || undefined}
			onClick={() => onOpen(thread)}
			type="button"
		>
			<span className={styles.top}>
				<span className={styles.people}>
					{people.map((name) => name || t("me")).join(", ")}
					{count > 1 && (
						<span aria-label={t("messageCount", count)} className={calendar.quiet} role="img">
							{` ${count}`}
						</span>
					)}
				</span>
				<span className={styles.when}>{at >= today ? t("clock", at) : t("date", at)}</span>
			</span>
			<span className={styles.subject}>{subject || t("noSubject")}</span>
			<span className={styles.bottom}>
				{tags.map((tag) => (
					<span className={styles.gmailTag} key={tag} title={tag}>
						{tag}
					</span>
				))}
				<span className={styles.snippet}>{snippet}</span>
			</span>
		</button>
	);
}
