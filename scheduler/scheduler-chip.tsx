// The count in every page's title bar, for owners: schedules whose last run failed unseen, or that wait for approval.
// Nothing while there is nothing to do.
import { ButtonLink } from "@earendil-works/elanor-react";
import { CalendarMonthIcon, homePath, useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { SchedulerApp } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./scheduler.module.css";
import { useScheduler } from "./use-scheduler.ts";

export function SchedulerChip() {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const hold = useScheduler();
	const rows = hold.kind === "ready" ? hold.held.data.schedules.rows : [];
	const failed = rows.filter(({ unseen }) => unseen > 0).length;
	const waiting = rows.filter(({ state }) => state === "proposed").length;
	if (failed + waiting === 0) return null;
	const text = [failed > 0 && t("chip", failed), waiting > 0 && t("chipWaiting", waiting)].filter(Boolean).join(" · ");
	const label = `${t("title")}: ${text}`;
	return (
		<TitleBarItem id="archie.scheduler:chip">
			<ButtonLink
				aria-label={label}
				className={styles.chip}
				data-scheduler-chip={failed > 0 ? "failed" : "waiting"}
				hierarchy="tertiary"
				href={linkHref(homePath([], SchedulerApp))}
				title={label}
			>
				<CalendarMonthIcon />
				<span>{text}</span>
			</ButtonLink>
		</TitleBarItem>
	);
}
