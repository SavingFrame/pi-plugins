// A project's last sessions, on the Chat page and the briefings' page.
import type { ChildRow } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./dashboard.module.css";
import { dayAt } from "./days.ts";
import { messages } from "./messages.ts";
import { useNow } from "./use-agenda.ts";

/** The last `count` sessions among `rows`, what is below the project. */
export function Recent({ rows, count }: { readonly rows: readonly ChildRow[]; readonly count: number }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const today = dayAt(useNow());
	const sessions = rows
		.filter((row) => row.kind === SessionWorkspace.name && row.presence.kind === "present")
		.toSorted((a, b) => touched(b) - touched(a))
		.slice(0, count);
	if (sessions.length === 0) return null;
	return (
		<section>
			<h2 className={styles.label}>{t("recent")}</h2>
			<ul className={styles.recent}>
				{sessions.map((row) => (
					<li key={row.workspace}>
						<a className={styles.recentRow} href={links.href({ kind: "workspace", workspace: row.workspace })}>
							<span className={styles.recentName}>{row.name}</span>
							<span className={styles.quiet}>
								{touched(row) >= today ? t("clock", touched(row)) : t("date", touched(row))}
							</span>
						</a>
					</li>
				))}
			</ul>
		</section>
	);
}

const touched = ({ presence }: ChildRow) => (presence.kind === "present" ? presence.touchedAt : 0);
