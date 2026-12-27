// The texts: output as plain lines, what a read selects, and what the agent is told of an end.
import assert from "node:assert/strict";
import { it } from "node:test";
import { duration } from "../duration.ts";
import { lastLine, plainText, selectLines } from "../log-text.ts";
import { owes } from "../store.ts";

it("reads terminal output as plain lines, a progress line as it ended", () => {
	assert.equal(plainText("\x1b[32mok\x1b[0m\r\n10%\r50%\r100%\r\ndone\r\n"), "ok\n100%\ndone");
});

it("selects the last lines, of those that match, and says when there were more", () => {
	const text = "one\nError: two\nthree\nerror four";
	assert.deepEqual(selectLines(text, { lines: 2 }), { output: "three\nerror four", cut: true });
	assert.deepEqual(selectLines(text, { lines: 9, search: ["ERROR"] }), {
		output: "Error: two\nerror four",
		cut: false,
	});
	assert.deepEqual(selectLines("", { lines: 1 }), { output: "", cut: false });
});

it("finds the last line that says something", () => {
	assert.equal(lastLine("one\n  two \r\n\n  \n"), "two");
	assert.equal(lastLine(""), "");
});

it("says how long in words", () => {
	assert.deepEqual([8_000, 200_000, 7_500_000].map(duration), ["8s", "3m 20s", "2h 5m"]);
});

it("owes the agent a message by what it asked for, never of a stop", () => {
	assert.equal(owes({ notify: "exit" }, 0), true);
	assert.equal(owes({ notify: "failure" }, 0), false);
	assert.equal(owes({ notify: "failure" }, 1), true);
	assert.equal(owes({ notify: "failure" }, null), true);
	assert.equal(owes({ notify: "never" }, 1), false);
	assert.equal(owes({ notify: "exit", stopped: "person" }, 143), false);
});
