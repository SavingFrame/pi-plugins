// The Claude limits page: per account each limit with its bar and reset, and where this week's usage went.
import { Button, Card, Container, Heading, Meter, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type Held, RefreshIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Account, ClaudeLimits, Limit, Problem, Usage } from "./contract.ts";
import styles from "./limits.module.css";
import { messages } from "./messages.ts";
import { accountName, type LimitsWords, levelOf, SEMANTIC, useLimits, useNow, useOwner } from "./use-limits.ts";

export function LimitsPage() {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const limits = useLimits();
	return (
		<Container>
			<div className={styles.page}>
				{!owner ? (
					<Text>{t("ownersOnly")}</Text>
				) : limits.kind === "ready" ? (
					<Limits held={limits.held} />
				) : limits.kind === "failed" ? (
					<ErrorLine text={limits.error} />
				) : (
					<Text>{t("loading")}</Text>
				)}
			</div>
		</Container>
	);
}

const PROBLEMS = { missing: "missing", "signed-out": "signedOut", failed: "failed" } as const satisfies Record<
	Problem,
	string
>;

function Limits({ held }: { readonly held: Held<typeof ClaudeLimits, readonly ["accounts", "reading"]> }) {
	const { t } = useMessages(messages);
	const { accounts, reading } = held.data;
	const action = useAction(held);
	const now = useNow();
	return (
		<>
			<header className={styles.head}>
				<Heading level={1}>{t("title")}</Heading>
				<Button
					data-claude-limits-refresh
					hierarchy="secondary"
					onClick={() => action.run((ctx) => held.plain.refresh(ctx))}
					pending={reading || action.pending}
				>
					<RefreshIcon />
					{t("refresh")}
				</Button>
			</header>
			<ErrorLine text={action.error} />
			{accounts.length === 0 && <Text>{t("loading")}</Text>}
			{accounts.map((account) => (
				<AccountLimits account={account} key={account.id} named={accounts.length > 1} now={now} />
			))}
		</>
	);
}

/** One account: its name (when there are several), plan and age, its limits, or why there are none. */
function AccountLimits({
	account,
	named,
	now,
}: {
	readonly account: Account;
	readonly named: boolean;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const { usage, problem } = account;
	return (
		<section className={styles.account} data-claude-account={account.id}>
			<div>
				{named && <Heading level={2}>{accountName(account, t)}</Heading>}
				{usage !== null && (
					<p className={styles.quiet}>
						{usage.plan !== "" && `${t("plan", capital(usage.plan))} · `}
						{now - usage.readAt < 60_000 ? t("updatedNow") : t("updated", now - usage.readAt)}
					</p>
				)}
			</div>
			{problem !== null && (
				<output className={styles.problem} data-claude-limits-problem={problem}>
					{t(PROBLEMS[problem])} {usage !== null && t("stale")}
				</output>
			)}
			{usage !== null && (
				<>
					<Card>
						<div className={styles.rows}>
							{usage.limits.map((limit) => (
								<LimitRow key={`${limit.kind}:${limit.name}`} limit={limit} now={now} usage={usage} />
							))}
						</div>
					</Card>
					{usage.shares.length > 0 && <Shares usage={usage} />}
					{usage.credits && <p className={styles.quiet}>{t("creditsOn")}</p>}
				</>
			)}
		</section>
	);
}

/** One limit: its name, how much is used, the bar, and when it resets. */
function LimitRow({ limit, usage, now }: { readonly limit: Limit; readonly usage: Usage; readonly now: number }) {
	const { t } = useMessages(messages);
	const level = levelOf(limit, usage);
	const percent = t("percent", limit.percent);
	return (
		<Meter.Root
			className={styles.limit}
			data-claude-limit={limit.kind}
			data-level={level}
			getAriaValueText={() => percent}
			semantic={SEMANTIC[level]}
			value={Math.min(100, limit.percent)}
		>
			<div className={styles.line}>
				<Meter.Label>{limit.kind === "model" ? t("model", limit.name) : t(limit.kind)}</Meter.Label>
				<Meter.Value>{() => percent}</Meter.Value>
			</div>
			<Meter.Track>
				<Meter.Indicator />
			</Meter.Track>
			<div className={styles.line}>
				<span className={styles.quiet}>{resetText(limit, now, t)}</span>
				{level !== "fine" && <span className={styles.level}>{t(level)}</span>}
			</div>
		</Meter.Root>
	);
}

function resetText({ resetsAt }: Limit, now: number, t: LimitsWords): string {
	if (resetsAt === null) return t("noReset");
	if (resetsAt <= now) return t("resetDue");
	return t("resets", resetsAt - now, resetsAt, new Date(resetsAt).toDateString() === new Date(now).toDateString());
}

/** Where this week's usage went. */
function Shares({ usage }: { readonly usage: Usage }) {
	const { t } = useMessages(messages);
	return (
		<Card>
			<Heading level={3}>{t("shares")}</Heading>
			<dl className={styles.shares}>
				{usage.shares.map((share) => (
					<div className={styles.line} key={share.key}>
						<dt>{share.name}</dt>
						<dd>{t("percent", share.percent)}</dd>
					</div>
				))}
			</dl>
		</Card>
	);
}

/** The plan's name as a name: Claude sends "pro". */
function capital(name: string): string {
	return name.charAt(0).toUpperCase() + name.slice(1);
}
