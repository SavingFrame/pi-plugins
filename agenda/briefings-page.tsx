// The page of the project the briefings are written in: the rules its agents go by, and their
// sessions.
import { Button, Heading, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages, type WorkspaceViewProps } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { RULES_CHARS } from "./briefing-contract.ts";
import styles from "./calendar.module.css";
import type { CHILDREN } from "./dashboard.tsx";
import { messages } from "./messages.ts";
import { Recent } from "./recent.tsx";
import { useOwner } from "./use-agenda.ts";
import { type HeldBriefings, useBriefings, useSettings } from "./use-briefing.ts";

export function BriefingsPage({ held }: WorkspaceViewProps<typeof CHILDREN>) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const hold = useBriefings();
	return (
		<div className={styles.scroll}>
			<div className={styles.page} data-agenda-briefings>
				<Heading level={1} size={2}>
					{t("briefings")}
				</Heading>
				<p className={styles.quiet}>{t("briefingsText")}</p>
				{!owner && <p className={styles.quiet}>{t("ownersOnly")}</p>}
				{hold.kind === "ready" && <SettingsForm held={hold.held} />}
				<Recent count={5} rows={held.data.children.rows} />
			</div>
		</div>
	);
}

function SettingsForm({ held }: { readonly held: HeldBriefings }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [saved, setSaved] = useState(0);
	const [rules, setRules] = useState<string>();
	const { value, error } = useSettings(held, saved);
	if (value === undefined) {
		return error === undefined ? <p className={styles.quiet}>{t("loading")}</p> : <ErrorLine text={error} />;
	}
	const save = (next: string) =>
		action.run(async (ctx) => {
			await held.plain.setSettings({ rules: next }, ctx);
			setRules(undefined);
			setSaved((times) => times + 1);
		});
	return (
		<section className={styles.setup}>
			<h2 className={styles.label}>{t("rules")}</h2>
			<TextArea
				aria-label={t("rules")}
				maxLength={RULES_CHARS}
				onChange={(event) => setRules(event.target.value)}
				rows={14}
				value={rules ?? value.rules}
			/>
			<ErrorLine text={action.error ?? error} />
			<div className={styles.links}>
				<Button
					disabled={rules === undefined || rules.trim() === "" || rules === value.rules}
					hierarchy="secondary"
					onClick={() => rules !== undefined && save(rules)}
					pending={action.pending}
				>
					{t("save")}
				</Button>
				<Button disabled={action.pending} hierarchy="tertiary" onClick={() => save("")}>
					{t("firstRules")}
				</Button>
			</div>
		</section>
	);
}
