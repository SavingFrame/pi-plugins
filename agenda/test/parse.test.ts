// What is read of an event as Google sends it: other people's text as plain text, links only to https pages.
import assert from "node:assert/strict";
import { it } from "node:test";
import { eventOf } from "../parse.ts";

const of = { account: "a", calendar: "c" };

it("reads an event's text without its HTML, its call and the owner's answer", () => {
	const event = eventOf(
		{
			id: "1",
			summary: "Review",
			start: { dateTime: "2026-01-05T10:00:00+02:00" },
			end: { dateTime: "2026-01-05T11:00:00+02:00" },
			description: "Hi<br><b>all</b> &lt;script&gt; a < b<script>x</script>",
			htmlLink: "javascript:alert(1)",
			conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/abc" }] },
			attendees: [{ email: "me@example.com", self: true, responseStatus: "declined" }, { resource: true }],
		},
		of,
	);
	assert.equal(event?.start, Date.UTC(2026, 0, 5, 8));
	assert.equal(event?.description, "Hi\nall <script> a < b");
	assert.deepEqual([event?.link, event?.call, event?.answer], ["", "https://meet.google.com/abc", "no"]);
	assert.equal(event?.guests.length, 1);
});

it("keeps an all-day event's dates, and skips one without a time", () => {
	const event = eventOf({ id: "1", start: { date: "2026-01-05" }, end: { date: "2026-01-06" } }, of);
	assert.deepEqual([event?.allDay, event?.start, event?.title], [true, Date.UTC(2026, 0, 5), ""]);
	assert.equal(eventOf({ id: "1", start: {}, end: {} }, of), null);
});
