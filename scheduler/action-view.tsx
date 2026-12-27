// What a schedule does, in full and as stored: an owner approves exactly this.
import { CodeText, useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import type { Action, Rule, Step } from "./own.ts";
import styles from "./scheduler.module.css";

const SIGNS = { is: "is", not: "is not", above: "above", below: "below" } as const;

function ruleText({ path, op, value }: Rule): string {
	return `${path.join(".")} ${SIGNS[op]} ${String(value)}`;
}

export function ActionView({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	switch (action.kind) {
		case "bash":
			return (
				<div className={styles.action}>
					<p className={styles.quiet}>
						{t("bash", action.machineName, action.location.folder)}. {t("stopsAfter", action.minutes)}
					</p>
					<pre className={styles.code}>
						<CodeText code={action.command} language="bash" />
					</pre>
				</div>
			);
		case "plugin":
			return (
				<div className={styles.action}>
					<ol className={styles.steps}>
						{action.steps.map((step, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a schedule's steps never change.
							<li key={index}>
								<StepText step={step} />
							</li>
						))}
					</ol>
					{action.failIf.map((rule) => (
						<RuleText key={`fail:${rule.label}`} rule={rule} text={t("failIf", rule.label)} />
					))}
					{action.summary.map((rule) => (
						<RuleText key={`count:${rule.label}`} rule={rule} text={t("counted", rule.label)} />
					))}
				</div>
			);
		case "message":
		case "session": {
			const where =
				action.kind === "message"
					? t("message", action.name)
					: t("session", action.project?.name ?? t("scheduled"));
			const folder = action.kind === "session" ? action.location?.folder : undefined;
			const model = action.kind === "session" ? action.model?.model : undefined;
			return (
				<div className={styles.action}>
					<p className={styles.quiet}>{[where, folder, model].filter((each) => each !== undefined).join(" · ")}</p>
					<pre className={styles.code}>{action.prompt}</pre>
				</div>
			);
		}
	}
}

function StepText({ step }: { readonly step: Step }) {
	const { t } = useMessages(messages);
	switch (step.kind) {
		case "call":
			return (
				<>
					{t("call", step.name, step.method)}
					{step.args !== undefined && <code className={styles.args}>{step.args}</code>}
				</>
			);
		case "wait":
			return t("wait", ruleText(step.until), step.seconds);
		case "read":
			return t("read", step.name, step.state);
	}
}

/** A rule in words, with what it really compares under it. */
function RuleText({ text, rule }: { readonly text: string; readonly rule: Rule }) {
	return (
		<p className={styles.text}>
			{text}
			<code className={styles.args}>{ruleText(rule)}</code>
		</p>
	);
}
