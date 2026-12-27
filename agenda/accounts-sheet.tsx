// The accounts: each with its color, its calendars to show or hide, and its way out; and the OAuth client.
import { Button, Heading } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	GroupIcon,
	RowList,
	RowSheet,
	SwitchRow,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import styles from "./calendar.module.css";
import { type Account, COLORS } from "./contract.ts";
import { messages } from "./messages.ts";
import { ClientForm, SignIn } from "./sign-in.tsx";
import { type HeldAgenda, useCalendars } from "./use-agenda.ts";
import { type HeldMail, useMail } from "./use-mail.ts";

export function AccountsSheet({ held, onClose }: { readonly held: HeldAgenda; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const [client, setClient] = useState(false);
	return (
		<RowSheet Icon={GroupIcon} line={t("accountsLine")} onClose={onClose} title={t("accounts")}>
			{() => (
				<div className={styles.sheet}>
					{held.data.accounts.map((account) => (
						<OneAccount account={account} held={held} key={account.account} />
					))}
					<SignIn held={held} />
					{client ? (
						<ClientForm held={held} onSaved={() => setClient(false)} />
					) : (
						<div>
							<Button hierarchy="tertiary" onClick={() => setClient(true)}>
								{t("changeClient")}
							</Button>
						</div>
					)}
				</div>
			)}
		</RowSheet>
	);
}

function OneAccount({ account: row, held }: { readonly account: Account; readonly held: HeldAgenda }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [removing, setRemoving] = useState(false);
	const { account, email, color, syncedAt } = row;
	const calendars = (useCalendars() ?? []).filter((one) => one.account === account);
	return (
		<section className={styles.account} data-agenda-account={email} data-color={color}>
			<div>
				<Heading level={3} size={5}>
					{email}
				</Heading>
				<p className={styles.quiet}>{syncedAt === null ? t("notSynced") : t("synced", t("clock", syncedAt))}</p>
			</div>
			<fieldset className={styles.colors}>
				<legend className={styles.hidden}>{t("color")}</legend>
				{Array.from({ length: COLORS }, (_none, at) => at).map((at) => (
					<button
						aria-label={t("colorOf", at + 1)}
						aria-pressed={at === color}
						className={styles.swatch}
						data-color={at}
						key={at}
						onClick={() => action.run((ctx) => held.plain.setColor({ account, color: at }, ctx))}
						type="button"
					/>
				))}
			</fieldset>
			<RowList>
				<SwitchRow
					checked={row.agents}
					data={{ "data-agenda-agents": email }}
					description={t("agentAccessText")}
					disabled={action.pending}
					label={t("agentAccess")}
					onChange={(on) => action.run((ctx) => held.plain.setAgents({ account, on }, ctx))}
				/>
				{calendars.map(({ calendar, name, shown }) => (
					<SwitchRow
						checked={shown}
						disabled={action.pending}
						key={calendar}
						label={name}
						onChange={(on) => action.run((ctx) => held.plain.setShown({ account, calendar, shown: on }, ctx))}
					/>
				))}
			</RowList>
			<MailAccess account={account} agenda={held} email={email} />
			<ErrorLine text={action.error} />
			{removing ? (
				<div className={styles.signIn}>
					<span className={styles.quiet}>{t("removeText")}</span>
					<Button
						onClick={() => action.run((ctx) => held.plain.remove({ account }, ctx))}
						pending={action.pending}
						semantic="negative"
					>
						{t("removeAccount")}
					</Button>
					<Button hierarchy="tertiary" onClick={() => setRemoving(false)}>
						{t("cancel")}
					</Button>
				</div>
			) : (
				<div>
					<Button hierarchy="tertiary" onClick={() => setRemoving(true)} semantic="negative">
						{t("removeAccount")}
					</Button>
				</div>
			)}
		</section>
	);
}

/** Who may do what with the account's mail; nothing while Pi itself may not read it. */
function MailAccess({
	account,
	agenda,
	email,
}: {
	readonly account: string;
	readonly agenda: HeldAgenda;
	readonly email: string;
}) {
	const { t } = useMessages(messages);
	const hold = useMail();
	const box = hold.kind === "ready" ? hold.held.data.boxes.find((one) => one.account === account) : undefined;
	if (hold.kind !== "ready" || box === undefined) return null;
	return (
		<>
			<RowList>
				<MailSwitch account={account} held={hold.held} on={box.agents} />
			</RowList>
			<p className={styles.quiet}>{t(box.write ? "readSynced" : "readNotSynced")}</p>
			<SignIn
				email={email}
				held={agenda}
				hierarchy={box.write ? "tertiary" : "secondary"}
				label={t(box.write ? "stopReadSync" : "startReadSync")}
				write={!box.write}
			/>
		</>
	);
}

function MailSwitch({
	account,
	held,
	on: checked,
}: {
	readonly account: string;
	readonly held: HeldMail;
	readonly on: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	return (
		<SwitchRow
			checked={checked}
			description={action.error ?? t("mailAccessText")}
			disabled={action.pending}
			label={t("mailAccess")}
			onChange={(on) => action.run((ctx) => held.plain.setAgents({ account, on }, ctx))}
		/>
	);
}
