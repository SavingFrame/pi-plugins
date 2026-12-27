// Setting the OAuth client, and signing a Google account in: Google's page opens in a tab of its own and comes back to
// Pi's callback, which the page sees as the account appearing.

import { Button, CopyButton, Heading, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	ErrorLine,
	InputRow,
	OpenInNewIcon,
	RowList,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import styles from "./calendar.module.css";
import type { Connecting } from "./contract.ts";
import { messages } from "./messages.ts";
import { type HeldAgenda, useClient, useConnecting } from "./use-agenda.ts";

/** The OAuth client's form, with the redirect address Google must know. */
export function ClientForm({ held, onSaved }: { readonly held: HeldAgenda; readonly onSaved?: () => void }) {
	const { t } = useMessages(messages);
	const [id, setId] = useState("");
	const [secret, setSecret] = useState("");
	const [redirect, setRedirect] = useState("");
	const [failed, setFailed] = useState<string>();
	const save = useAction(held);
	const { plain } = held;
	useEffect(() => {
		const ended = new AbortController();
		plain.redirect({}, withAbortSignal(ended.signal, BACKGROUND_CONTEXT)).then(setRedirect, (error: unknown) => {
			if (!ended.signal.aborted) setFailed(error instanceof Error ? error.message : String(error));
		});
		return () => ended.abort();
	}, [plain]);
	const submit = () =>
		save.run(async (ctx) => {
			await held.plain.setClient({ id: id.trim(), secret: secret.trim() }, ctx);
			setSecret("");
			onSaved?.();
		});
	return (
		<div className={styles.form}>
			<p className={styles.quiet}>{t("setupText")}</p>
			{redirect !== "" && (
				<div className={styles.address}>
					<code data-agenda-redirect>{redirect}</code>
					<CopyButton value={redirect} />
				</div>
			)}
			<RowList>
				<InputRow data={{ "data-agenda-client-id": "" }} label={t("clientId")} onChange={setId} value={id} />
				<InputRow
					data={{ "data-agenda-client-secret": "" }}
					label={t("clientSecret")}
					onChange={setSecret}
					onSubmit={submit}
					secret
					value={secret}
				/>
			</RowList>
			<p className={styles.quiet}>{t("setupStored")}</p>
			<ErrorLine text={save.error ?? failed} />
			<div>
				<Button
					disabled={id.trim() === "" || secret.trim() === ""}
					hierarchy="primary"
					onClick={submit}
					pending={save.pending}
				>
					{t("save")}
				</Button>
			</div>
		</div>
	);
}

const ENDED = {
	denied: "denied",
	"no-calendar": "noCalendar",
	"no-mail": "noMail",
	"no-token": "noToken",
	client: "clientWrong",
	failed: "signInFailed",
} as const satisfies Record<Exclude<NonNullable<Connecting>["state"], "waiting">, string>;

/** The press that signs an account in (`email`: a known one again), and how the sign-in goes. */
export function SignIn({
	held,
	email = "",
	hierarchy = "secondary",
	write,
	label,
}: {
	readonly held: HeldAgenda;
	readonly email?: string;
	readonly hierarchy?: "primary" | "secondary" | "tertiary";
	/** Whether Pi may mark the account's mail as read; as before when left out. */
	readonly write?: boolean;
	readonly label?: string;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [url, setUrl] = useState("");
	const connecting = useConnecting() ?? null;
	const start = () => {
		// Opened in the press itself, or the browser blocks it; pointed at Google once Pi knows where.
		const tab = window.open("about:blank", "_blank");
		if (tab !== null) tab.opener = null;
		action.run(async (ctx) => {
			try {
				const page = await held.plain.connect({ email, ...(write === undefined ? {} : { write }) }, ctx);
				setUrl(page);
				if (tab !== null && !tab.closed) tab.location.href = page;
			} catch (error) {
				tab?.close();
				throw error;
			}
		});
	};
	if (connecting?.state === "waiting" && url !== "") {
		return (
			<div className={styles.signIn}>
				<span className={styles.quiet}>{t("waiting")}</span>
				<a className={styles.link} href={url} rel="noopener noreferrer" target="_blank">
					{t("openGoogle")} <OpenInNewIcon />
				</a>
				<Button hierarchy="tertiary" onClick={() => action.run((ctx) => held.plain.cancelConnect(ctx))}>
					{t("cancel")}
				</Button>
			</div>
		);
	}
	return (
		<div className={styles.signIn}>
			<Button
				data-agenda-add={email}
				hierarchy={hierarchy}
				iconStart={email === "" ? <AddIcon /> : undefined}
				onClick={start}
				pending={action.pending}
			>
				{label ?? (email === "" ? t("addAccount") : t("signInAgain"))}
			</Button>
			<ErrorLine
				text={
					action.error ??
					(connecting !== null && connecting.state !== "waiting" ? t(ENDED[connecting.state]) : undefined)
				}
			/>
		</div>
	);
}

/** What the page shows before there is anything to show: the client's form, then the first account's sign-in. */
export function Setup({ held }: { readonly held: HeldAgenda }) {
	const { t } = useMessages(messages);
	const client = useClient();
	if (client === undefined) return <Text>{t("loading")}</Text>;
	const first = client !== "";
	return (
		<section className={styles.setup}>
			<Heading level={2} size={4}>
				{first ? t("firstTitle") : t("setupTitle")}
			</Heading>
			{first ? (
				<>
					<p className={styles.quiet}>{t("firstText")}</p>
					<SignIn held={held} hierarchy="primary" />
				</>
			) : (
				<ClientForm held={held} />
			)}
		</section>
	);
}
