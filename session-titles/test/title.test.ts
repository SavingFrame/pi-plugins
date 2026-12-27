// The words of a title: what is kept of a model's answer, and the plain name a session has before.
import assert from "node:assert/strict";
import { it } from "node:test";
import { MESSAGE_MAX, plainName, TITLE_MAX, titleFrom, titleRequest } from "../title.ts";

it("keeps the title of an answer, without what models put around it", () => {
	assert.equal(titleFrom("Fix login redirect loop"), "Fix login redirect loop");
	assert.equal(titleFrom('\n\n"Fix login redirect loop."\nIt is about a loop.'), "Fix login redirect loop");
	assert.equal(titleFrom("Title: **Compare gist and OpenCode**"), "Compare gist and OpenCode");
	assert.equal(titleFrom("# Rename `plugin.ts`"), "Rename `plugin.ts`");
	assert.equal(titleFrom("Wait for it..."), "Wait for it...");
	assert.equal(titleFrom(" \n "), "");
});

it("cuts a long title, never inside a character", () => {
	const long = titleFrom("😀".repeat(100));
	assert.ok(long.length <= TITLE_MAX);
	assert.match(long, /^(😀)+…$/u);
});

it("knows the name Pi gives a session itself", () => {
	assert.equal(plainName("  fix\n\tthe   login "), "fix the login");
	assert.equal(plainName("a".repeat(300)).length, 100);
	assert.equal(plainName(`${"a".repeat(99)}😀`), "a".repeat(99));
});

it("sends only the start of a long message", () => {
	assert.ok(titleRequest("x".repeat(100_000)).length < MESSAGE_MAX + 200);
});
