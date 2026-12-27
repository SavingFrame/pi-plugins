// The meters in the title bar on every page, for owners: each account's 5-hour and weekly limit, a link to the page.
import { ButtonLink } from "@earendil-works/elanor-react";
import { homePath, MonitoringIcon, useLinkHref, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { type Account, type Limit, LimitsApp, type Usage } from "./contract.ts";
import styles from "./limits.module.css";
import { messages } from "./messages.ts";
import { accountName, isStale, type Level, levelOf, useLimits, useNow } from "./use-limits.ts";

/** The page hold: a meter per account that has numbers, so a Pi without Claude Code gets no empty one. */
export function LimitsChip() {
	const limits = useLimits();
	const accounts = limits.kind === "ready" ? limits.held.data.accounts : [];
	return accounts.map(
		(account) =>
			account.usage !== null && (
				// An item each: a narrow bar folds them one by one.
				<TitleBarItem id={`archie.claude-limits:${account.id}`} key={account.id}>
					<Chip account={account} named={accounts.length > 1} usage={account.usage} />
				</TitleBarItem>
			),
	);
}

/** An account's meter, told apart by the account's name when there are several (`named`). */
function Chip({
	account,
	named,
	usage,
}: {
	readonly account: Account;
	readonly named: boolean;
	readonly usage: Usage;
}) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const stale = isStale(usage, useNow());
	const shown = (kind: Limit["kind"]) => {
		const limit = usage.limits.find((one) => one.kind === kind);
		return limit === undefined ? t("unknown") : t("percent", limit.percent);
	};
	const name = accountName(account, t);
	const limits = t("chipLabel", shown("session"), shown("weekly"));
	const label = named ? t("chipOf", name, limits) : limits;
	return (
		<ButtonLink
			aria-label={stale ? t("chipStale", label) : label}
			className={styles.chip}
			data-claude-limits-chip={worst(usage)}
			data-stale={stale ? "" : undefined}
			hierarchy="tertiary"
			href={linkHref(homePath([], LimitsApp))}
			title={stale ? t("chipStale", label) : label}
		>
			{named ? <span>{name}</span> : <MonitoringIcon />}
			<span>{t("chip", shown("session"), shown("weekly"))}</span>
		</ButtonLink>
	);
}

const ORDER: readonly Level[] = ["fine", "close", "critical", "reached"];

/** The fullest limit's level, a model's too: the color says to look, the page says at which. */
function worst(usage: Usage): Level {
	return ORDER[Math.max(0, ...usage.limits.map((limit) => ORDER.indexOf(levelOf(limit, usage))))] ?? "fine";
}
