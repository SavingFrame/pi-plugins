// Cron expressions of five fields (minute, hour, day of month, month, day of week) in a time zone.

type Cron = {
	readonly minutes: readonly number[];
	readonly hours: readonly number[];
	readonly days: ReadonlySet<number>;
	readonly months: ReadonlySet<number>;
	readonly weekdays: ReadonlySet<number>;
	/** Both the day of month and the day of week are restricted: either matching is enough, as in cron. */
	readonly eitherDay: boolean;
};

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** The numbers field `text` names between `min` and `max`; throws for anything else. */
function field(text: string, min: number, max: number, names: readonly string[] = [], first = 0): number[] {
	const numberOf = (word: string): number => {
		const named = names.indexOf(word.toLowerCase());
		const value = named >= 0 ? named + first : /^\d+$/.test(word) ? Number(word) : Number.NaN;
		if (!(value >= min && value <= max)) throw new Error(`"${word}" is not between ${min} and ${max}`);
		return value;
	};
	const found = new Set<number>();
	for (const part of text.split(",")) {
		const [range = "", step, extra] = part.split("/");
		const by = step === undefined ? 1 : Number(step);
		if (extra !== undefined || !Number.isInteger(by) || by < 1) throw new Error(`"${part}" has no valid step`);
		const [from = "", to, more] = range.split("-");
		if (more !== undefined) throw new Error(`"${range}" is no range`);
		const start = range === "*" ? min : numberOf(from);
		const end = range === "*" ? max : to !== undefined ? numberOf(to) : step === undefined ? start : max;
		if (end < start) throw new Error(`"${range}" ends before it starts`);
		for (let value = start; value <= end; value += by) found.add(value);
	}
	return [...found].sort((a, b) => a - b);
}

/** Reads `text`; throws an error saying what is wrong with it. */
export function parseCron(text: string): Cron {
	const parts = text.trim().split(/\s+/);
	if (parts.length !== 5) throw new Error("a cron expression has five fields: minute hour day month weekday");
	const [minute = "", hour = "", day = "", month = "", weekday = ""] = parts;
	return {
		minutes: field(minute, 0, 59),
		hours: field(hour, 0, 23),
		days: new Set(field(day, 1, 31)),
		months: new Set(field(month, 1, 12, MONTHS, 1)),
		// Sunday is 0 and 7.
		weekdays: new Set(field(weekday, 0, 7, WEEKDAYS).map((value) => value % 7)),
		eitherDay: !day.startsWith("*") && !weekday.startsWith("*"),
	};
}

const DAY_MS = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

/** The wall clock in `zone` at `at`, as if it were UTC. Throws for an unknown zone. */
function wallClock(at: number, zone: string): number {
	let format = formats.get(zone);
	if (format === undefined) {
		format = new Intl.DateTimeFormat("en-US", {
			timeZone: zone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
			second: "numeric",
		});
		formats.set(zone, format);
	}
	const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
	const { year = 0, month = 1, day = 1, hour = 0, minute = 0, second = 0 } = parts;
	return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** When the wall clock in `zone` shows `wall`: the first time when it does twice, moved on when it skips it. */
function instantOf(wall: number, zone: string): number {
	const at = [wall - DAY_MS, wall + DAY_MS].map((near) => wall - (wallClock(near, zone) - near));
	const real = at.filter((candidate) => wallClock(candidate, zone) === wall);
	return real.length > 0 ? Math.min(...real) : (at[0] as number);
}

/** Leap days are the rarest match: eight years apart at most. */
const DAYS_AHEAD = 366 * 8;

/** The first time after `after` that `text` names in `zone`; `null` when it never does. */
export function nextCron(text: string, zone: string, after: number): number | null {
	const cron = parseCron(text);
	const today = Math.floor(wallClock(after, zone) / DAY_MS) * DAY_MS;
	for (let ahead = 0; ahead <= DAYS_AHEAD; ahead++) {
		const day = today + ahead * DAY_MS;
		const date = new Date(day);
		if (!cron.months.has(date.getUTCMonth() + 1)) continue;
		const byDate = cron.days.has(date.getUTCDate());
		const byWeekday = cron.weekdays.has(date.getUTCDay());
		if (cron.eitherDay ? !(byDate || byWeekday) : !(byDate && byWeekday)) continue;
		for (const hour of cron.hours) {
			for (const minute of cron.minutes) {
				const at = instantOf(day + (hour * 60 + minute) * 60_000, zone);
				if (at > after) return at;
			}
		}
	}
	return null;
}
