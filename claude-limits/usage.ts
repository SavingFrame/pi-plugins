// Reads what Claude Code answers to `get_usage`. The answer is undocumented and changes between versions: every field is
// checked here, and one that isn't what it was is left out rather than shown wrong.
import { epochOf } from "@earendil-works/pi-roam/v1";
import type { Limit, Share, Usage } from "./contract.ts";

/** Claude's own marks for a limit close to its end, used when an answer names none. */
const WARN_FROM = 75;
const CRITICAL_FROM = 90;

type Fields = Readonly<Record<string, unknown>>;

/** The usage in `answer`, read at `now`; what is wrong with the answer when it holds no limits. */
export function usageOf(answer: unknown, now: number): Usage | "signed-out" | "failed" {
	const root = fields(answer);
	if (root === undefined) return "failed";
	const rates = fields(root.rate_limits);
	if (rates === undefined) return root.rate_limits_available === false ? "signed-out" : "failed";
	const limits = [
		...windowOf("session", "", rates.five_hour),
		...windowOf("weekly", "", rates.seven_day),
		...modelLimits(rates),
	];
	if (limits.length === 0) return "failed";
	const meter = fields(rates.meter);
	return {
		readAt: epochOf(now),
		plan: text(root.subscription_type) ?? "",
		limits,
		shares: sharesOf(fields(rates.seven_day_breakdown)?.rows),
		credits: paysPast(fields(rates.extra_usage)),
		warnFrom: finite(meter?.warning) ?? WARN_FROM,
		criticalFrom: finite(meter?.critical) ?? CRITICAL_FROM,
	};
}

/** The weekly limits of single models, from the first of the places Claude Code has put them that names any. */
function modelLimits(rates: Fields): readonly Limit[] {
	const scoped = list(rates.limits).flatMap((row) =>
		row.kind === "weekly_scoped" ? windowOf("model", nameOf(row), row) : [],
	);
	if (scoped.length > 0) return scoped;
	const listed = list(rates.model_scoped).flatMap((row) => windowOf("model", nameOf(row), row));
	if (listed.length > 0) return listed;
	return [...windowOf("model", "Opus", rates.seven_day_opus), ...windowOf("model", "Sonnet", rates.seven_day_sonnet)];
}

/** One window as a limit; none when it isn't there, says no percentage, or is a model's and doesn't name it. */
function windowOf(kind: Limit["kind"], name: string | undefined, value: unknown): readonly Limit[] {
	const window = fields(value);
	if (window === undefined || name === undefined) return [];
	const percent =
		finite(window.utilization_precise) ??
		finite(window.percent_precise) ??
		finite(window.utilization) ??
		finite(window.percent);
	if (percent === undefined) return [];
	const resets = Date.parse(text(window.resets_at) ?? "");
	return [{ kind, name, percent: Math.max(0, percent), resetsAt: Number.isNaN(resets) ? null : epochOf(resets) }];
}

/** Whether usage credits pay past the limits: switched on, and not capped at nothing (a team's default). */
function paysPast(extra: Fields | undefined): boolean {
	return extra?.is_enabled === true && extra.monthly_limit !== 0 && extra.credits_can_pay !== "no";
}

/** The model a row is about: its own name, or its scope's. */
function nameOf(row: Fields): string | undefined {
	const scope = fields(row.scope);
	const model = fields(scope?.model);
	return text(row.display_name) ?? text(model?.display_name) ?? text(scope?.display_name);
}

function sharesOf(rows: unknown): Share[] {
	return list(rows).flatMap((row) => {
		const key = text(row.key);
		const name = text(row.display_name);
		const percent = finite(row.percent);
		return key === undefined || name === undefined || percent === undefined ? [] : [{ key, name, percent }];
	});
}

function fields(value: unknown): Fields | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : undefined;
}

function list(value: unknown): readonly Fields[] {
	return Array.isArray(value) ? value.map(fields).filter((item) => item !== undefined) : [];
}

function text(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

function finite(value: unknown): number | undefined {
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}
