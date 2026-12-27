// A conversation in full. Text is drawn as text; HTML in a sandboxed frame of the mail route, its pictures from the web
// only once asked for.
import { Button, Heading, Text } from "@earendil-works/elanor-react";
import { DownloadIcon, ErrorLine, OpenInNewIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import calendar from "./calendar.module.css";
import { formatBytes } from "./format.ts";
import styles from "./mail.module.css";
import type { Message, Person, Thread } from "./mail-contract.ts";
import { messages } from "./messages.ts";
import { type HeldMail, useConversation, useFrame } from "./use-mail.ts";

/** A message higher than this scrolls in its frame. */
const HEIGHT_MAX = 20_000;

export function ThreadView({
	held,
	thread,
	email,
	onClose,
}: {
	readonly held: HeldMail;
	readonly thread: Thread;
	/** Leaves the conversation: once it is marked as unread. */
	readonly onClose: () => void;
	/** The account's own address. */
	readonly email: string;
}) {
	const { t } = useMessages(messages);
	const { value, error } = useConversation(held, thread);
	const last = value?.messages.at(-1)?.message;
	const { account } = thread;
	const write = held.data.boxes.some((box) => box.account === account && box.write);
	const action = useAction(held);
	// Shown is read: once for what was fetched, so a message marked as unread again stays so.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a conversation fetched anew has new ones.
	useEffect(() => {
		if (!write || value === undefined || value.unread.length === 0) return;
		action.run((ctx) => held.plain.setUnread({ account, messages: value.unread, unread: false }, ctx));
	}, [value]);
	const markUnread = () =>
		action.run(async (ctx) => {
			if (last === undefined) return;
			await held.plain.setUnread({ account, messages: [last], unread: true }, ctx);
			onClose();
		});
	return (
		<article className={styles.thread} data-agenda-thread={thread.thread}>
			<header>
				<Heading level={2} size={4}>
					{thread.subject || t("noSubject")}
				</Heading>
				<div className={calendar.links}>
					<span className={calendar.quiet}>{email}</span>
					<a
						className={calendar.link}
						href={gmailOf(email, thread.thread)}
						rel="noopener noreferrer"
						target="_blank"
					>
						{t("openGmail")} <OpenInNewIcon />
					</a>
					{write && last !== undefined && (
						<Button hierarchy="tertiary" onClick={markUnread} pending={action.pending}>
							{t("markUnread")}
						</Button>
					)}
				</div>
			</header>
			<ErrorLine text={action.error ?? error} />
			{value === undefined && error === undefined && <Text>{t("loading")}</Text>}
			{value !== undefined && value.earlier > 0 && (
				<p className={calendar.quiet}>{t("earlierMessages", value.earlier)}</p>
			)}
			{value?.messages.map((message) => (
				<OneMessage
					account={thread.account}
					email={email}
					held={held}
					key={message.message}
					message={message}
					open={message.message === last || message.unread}
				/>
			))}
		</article>
	);
}

function OneMessage({
	held,
	account,
	email,
	message,
	open: first,
}: {
	readonly held: HeldMail;
	readonly account: string;
	readonly email: string;
	readonly message: Message;
	readonly open: boolean;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(first);
	const { from, to, cc, at, attachments } = message;
	const names = (people: readonly Person[]) =>
		people
			.map((one) => (one.email.toLowerCase() === email.toLowerCase() ? t("me") : one.name || one.email))
			.join(", ");
	return (
		<section className={styles.message} data-agenda-message={message.message}>
			<button aria-expanded={open} className={styles.from} onClick={() => setOpen(!open)} type="button">
				<span className={styles.sender}>
					<strong>{from.name || from.email}</strong>
					{from.name !== "" && <span className={calendar.quiet}>{from.email}</span>}
				</span>
				<span className={calendar.quiet}>{`${t("date", at)}, ${t("clock", at)}`}</span>
			</button>
			{open && (
				<>
					<p className={calendar.quiet}>
						{t("to", names(to))}
						{cc.length > 0 && ` · ${t("cc", names(cc))}`}
					</p>
					{message.html ? (
						<HtmlBody account={account} held={held} message={message} />
					) : (
						<p className={calendar.description}>{message.text}</p>
					)}
					{message.cut && <p className={calendar.quiet}>{t("cutText")}</p>}
					{attachments.length > 0 && <Attachments account={account} held={held} message={message} />}
				</>
			)}
		</section>
	);
}

type Part = { readonly held: HeldMail; readonly account: string; readonly message: Message };

function HtmlBody({ held, account, message }: Part) {
	const { t } = useMessages(messages);
	const [images, setImages] = useState(false);
	const [height, setHeight] = useState(120);
	const frame = useRef<HTMLIFrameElement>(null);
	const { value: url, error } = useFrame(held, account, message.message, images);
	useEffect(() => {
		const told = ({ source, data }: MessageEvent) => {
			// The frame has an origin of its own: known by its window alone, and only a number is taken from it.
			if (source === null || source !== frame.current?.contentWindow) return;
			const high: unknown = typeof data === "object" && data !== null ? data.mailHeight : undefined;
			if (typeof high === "number" && Number.isFinite(high)) setHeight(Math.min(HEIGHT_MAX, Math.max(40, high)));
		};
		addEventListener("message", told);
		return () => removeEventListener("message", told);
	}, []);
	return (
		<>
			{message.remote && !images && (
				<div className={calendar.signIn}>
					<span className={calendar.quiet}>{t("images")}</span>
					<Button hierarchy="secondary" onClick={() => setImages(true)}>
						{t("showImages")}
					</Button>
				</div>
			)}
			<ErrorLine text={error} />
			{url !== undefined && (
				<iframe
					className={styles.frame}
					data-agenda-frame
					key={url}
					ref={frame}
					referrerPolicy="no-referrer"
					sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
					src={url}
					style={{ blockSize: height }}
					title={message.from.name || message.from.email}
				/>
			)}
		</>
	);
}

function Attachments({ held, account, message }: Part) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const save = (part: string) =>
		action.run(async (ctx) => {
			const link = document.createElement("a");
			link.href = await held.plain.download({ account, message: message.message, part }, ctx);
			link.download = "";
			link.click();
		});
	return (
		<section>
			<h3 className={calendar.label}>{t("attachments")}</h3>
			<div className={styles.files}>
				{message.attachments.map(({ part, name, size }) => (
					<Button
						aria-label={t("downloadFile", name)}
						disabled={action.pending}
						hierarchy="secondary"
						iconStart={<DownloadIcon />}
						key={part}
						onClick={() => save(part)}
					>
						{`${name} · ${formatBytes(size)}`}
					</Button>
				))}
			</div>
			<ErrorLine text={action.error} />
		</section>
	);
}

const gmailOf = (email: string, thread: string) =>
	`https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#all/${encodeURIComponent(thread)}`;
