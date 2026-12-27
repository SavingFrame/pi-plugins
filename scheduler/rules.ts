// Rules over what a plugin action read: when the run failed, when a wait is over, and what the summary counts.
import type { Counted, Rule } from "./own.ts";

/** Every value at `path` in `value`: a name or an index per step, `*` for each one there. */
export function valuesAt(value: unknown, path: readonly string[]): unknown[] {
	const [step, ...rest] = path;
	if (step === undefined) return [value];
	if (typeof value !== "object" || value === null) return [];
	if (step === "*") return Object.values(value).flatMap((each) => valuesAt(each, rest));
	return Object.hasOwn(value, step) ? valuesAt((value as Record<string, unknown>)[step], rest) : [];
}

function holds(found: unknown, { op, value }: Rule): boolean {
	if (op === "is") return found === value;
	if (op === "not") return found !== value;
	if (typeof found !== "number" || typeof value !== "number") return false;
	return op === "above" ? found > value : found < value;
}

/** How many values `rule` holds for in `value`. */
export function countOf(value: unknown, rule: Rule): number {
	return valuesAt(value, rule.path).filter((found) => holds(found, rule)).length;
}

/** "machines.*.failed is true". */
export function ruleWords({ path, op, value }: Rule): string {
	return `${path.join(".")} ${op} ${JSON.stringify(value)}`;
}

/** What the reads said, by the state's name: which rules say the run failed, and the counts in words. */
export function judge(
	reads: Readonly<Record<string, unknown>>,
	failIf: readonly Counted[],
	summary: readonly Counted[],
): { readonly failed: boolean; readonly summary: string } {
	const counts = (rules: readonly Counted[]) =>
		rules.map(({ label, ...rule }) => ({ label, count: countOf(reads, rule) }));
	const wrong = counts(failIf).filter(({ count }) => count > 0);
	const words = [...counts(summary), ...wrong].map(({ label, count }) => `${count} ${label}`);
	return { failed: wrong.length > 0, summary: [...new Set(words)].join(", ") };
}
