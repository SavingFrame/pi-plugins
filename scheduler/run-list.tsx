// A schedule's runs, the newest first: how each went, what it said, and the way on from a failed one.
import { Button } from "@earendil-works/elanor-react";
import { CheckIcon, ErrorIcon, ErrorLine, useAction, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { duration } from "./duration.ts";
import { messages } from "./messages.ts";
import type { Run, Schedule } from "./own.ts";
import styles from "./scheduler.module.css";
import { type HeldScheduler, useRuns } from "./use-scheduler.ts";
import { usesAgent } from "./when.ts";

export function Status({ status }: { readonly status: Run["status"] }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.status} data-status={status}>
			{status === "running" ? <WorkingMark working /> : status === "ok" ? <CheckIcon /> : <ErrorIcon />}
			{t(status)}
		</span>
	);
}

export function Runs({ held, row }: { readonly held: HeldScheduler; readonly row: Schedule }) {
	const { runs, error } = useRuns(held, row.schedule, `${row.last.run}:${row.last.status}`);
	return (
		<>
			<ErrorLine text={error} />
			<ul className={styles.runs}>
				{runs?.map((run) => (
					<RunRow agent={usesAgent(row.action)} held={held} key={run.run} run={run} />
				))}
			</ul>
		</>
	);
}

function RunRow({ held, run, agent }: { readonly held: HeldScheduler; readonly run: Run; readonly agent: boolean }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const action = useAction(held);
	const { session, status, output } = run;
	const ask = async () => {
		const asked = await action.run((ctx) => held.plain.askAgent({ schedule: run.schedule, run: run.run }, ctx));
		if (asked.kind === "done") links.open({ kind: "workspace", workspace: asked.value.session });
	};
	const facts = [
		t("date", run.startedAt),
		run.endedAt !== null && duration(run.endedAt - run.startedAt),
		run.late > 0 && t("late"),
		run.by === "person" && t("byPerson"),
		run.skipped > 0 && t("skipped", run.skipped),
	].filter((each) => each !== false);
	return (
		<li className={styles.run} data-run={run.run} data-status={status}>
			<Status status={status} />
			<div className={styles.runText}>
				{run.summary !== "" && <p className={styles.text}>{run.summary}</p>}
				<p className={styles.quiet}>{facts.join(" · ")}</p>
				<ErrorLine text={action.error} />
				{output !== "" && (
					<details className={styles.output}>
						<summary>{t("output")}</summary>
						<pre className={styles.code}>{output}</pre>
					</details>
				)}
			</div>
			{session !== undefined && (
				<Button
					density="compact"
					hierarchy="tertiary"
					onClick={() => links.open({ kind: "workspace", workspace: session })}
				>
					{t("openSession")}
				</Button>
			)}
			{status === "failed" && !agent && (
				<Button density="compact" hierarchy="tertiary" onClick={ask} pending={action.pending}>
					{t("askAgent")}
				</Button>
			)}
		</li>
	);
}
