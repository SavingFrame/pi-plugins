// A command's raw output as plain lines, without escape sequences.
import { stripVTControlCharacters } from "node:util";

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

/** The last line of `text` that says something, short. */
export function lastLine(text: string): string {
	const line = text.split("\n").findLast((each) => each.trim() !== "") ?? "";
	return line.trim().slice(0, 200);
}
