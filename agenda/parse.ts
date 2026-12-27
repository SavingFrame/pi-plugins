// An event as Google's API sends it, as the plugin keeps it. Its texts are other people's: plain text only, cut to a
// size, and links only to https pages.
import { epochOf } from "@earendil-works/pi-roam/v1";
import type { Answer, CalendarEvent, Guest } from "./contract.ts";

const DESCRIPTION_CHARS = 4000;
const LINE_CHARS = 500;
const GUESTS = 50;

export function record(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

export const text = (value: unknown): string => (typeof value === "string" ? value : "");
const line = (value: unknown): string => text(value).slice(0, LINE_CHARS);

/** The event, or `null` for one without a time the plugin can read. */
export function eventOf(
	raw: Record<string, unknown>,
	{ account, calendar }: { readonly account: string; readonly calendar: string },
): CalendarEvent | null {
	const event = text(raw.id);
	const start = timeOf(raw.start);
	const end = timeOf(raw.end);
	if (event === "" || start === null || end === null) return null;
	const people = Array.isArray(raw.attendees) ? raw.attendees.map(record) : [];
	const self = people.find((one) => one.self === true);
	return {
		account,
		calendar,
		event,
		title: line(raw.summary),
		allDay: start.allDay,
		start: epochOf(start.at),
		end: epochOf(Math.max(start.at, end.at)),
		location: line(raw.location),
		description: plainText(text(raw.description), DESCRIPTION_CHARS),
		link: httpsOnly(raw.htmlLink),
		call: callOf(raw),
		answer: answerOf(self?.responseStatus),
		tentative: raw.status === "tentative",
		repeats: text(raw.recurringEventId) !== "",
		busy: raw.transparency !== "transparent",
		guests: people
			.filter((one) => one.resource !== true)
			.slice(0, GUESTS)
			.map(guestOf),
	};
}

function timeOf(value: unknown): { at: number; allDay: boolean } | null {
	const { date, dateTime } = record(value);
	const allDay = typeof date === "string";
	// A date alone reads as midnight UTC.
	const at = Date.parse(allDay ? date : text(dateTime));
	return Number.isNaN(at) ? null : { at, allDay };
}

function callOf(raw: Record<string, unknown>): string {
	const { entryPoints } = record(raw.conferenceData);
	const points = Array.isArray(entryPoints) ? entryPoints.map(record) : [];
	return httpsOnly(points.find((point) => point.entryPointType === "video")?.uri) || httpsOnly(raw.hangoutLink);
}

function httpsOnly(value: unknown): string {
	const url = text(value);
	return URL.canParse(url) && new URL(url).protocol === "https:" ? url : "";
}

function guestOf(one: Record<string, unknown>): Guest {
	return { email: line(one.email), name: line(one.displayName), answer: answerOf(one.responseStatus) };
}

function answerOf(status: unknown): Answer {
	if (status === "accepted") return "yes";
	if (status === "tentative") return "maybe";
	return status === "declined" ? "no" : "none";
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

/** `text` with its HTML entities as the characters they mean. */
export function decoded(text: string): string {
	return text
		.replace(/&#(\d{1,6});/g, (_all, code: string) => String.fromCodePoint(Number(code)))
		.replace(/&(amp|lt|gt|quot|nbsp);/g, (_all, name: string) => ENTITIES[name] ?? "");
}

/** The lines and words of `html` without its tags, `chars` at most. Drawn as text, never as HTML. */
export function plainText(html: string, chars: number): string {
	return html
		.slice(0, chars * 8)
		.replace(/<!--[\s\S]*?-->|<(style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
		.replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h\d)>/gi, "\n")
		.replace(/<\/?[a-z][^>]*>/gi, "")
		.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_all, name: string) => ENTITIES[name] ?? "")
		.replace(/[ \t]*\n[ \t]*/g, "\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim()
		.slice(0, chars);
}
