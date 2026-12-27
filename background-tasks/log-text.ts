// A task's raw output as the agents and the pane read it: plain lines, without escape sequences.
import { stripVTControlCharacters } from "node:util";
import type { LogQuery } from "./own.ts";

/** The most characters one read answers. */
const MAX_CHARS = 30_000;

/** `raw` as plain text: a progress line keeps its last state, other control characters go. */
export function plainText(raw: string): string {
	return stripVTControlCharacters(raw)
		.split("\n")
		.map((line) => {
			const drawn = line.replace(/\r+$/, "");
			// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
			return drawn.slice(drawn.lastIndexOf("\r") + 1).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
		})
		.join("\n")
		.trimEnd();
}

/** The last `lines` of `text`, of those holding one of `search` (any case); `cut`: some were left out. */
export function selectLines(text: string, { lines, search }: LogQuery): { output: string; cut: boolean } {
	if (text === "") return { output: "", cut: false };
	const wanted = search?.map((each) => each.toLowerCase());
	const found = text
		.split("\n")
		.filter((line) => wanted === undefined || wanted.some((each) => line.toLowerCase().includes(each)));
	const output = found.slice(-lines).join("\n");
	return { output: output.slice(-MAX_CHARS), cut: found.length > lines || output.length > MAX_CHARS };
}

/** The last line of `raw` that says something. */
export function lastLine(raw: string): string {
	return (
		plainText(raw)
			.split("\n")
			.findLast((line) => line.trim() !== "") ?? ""
	)
		.trim()
		.slice(0, 300);
}
