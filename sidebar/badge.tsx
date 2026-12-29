// A project's badge: the emoji its name starts with, else its initials on a colour its name always gets.
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import type { CSSProperties } from "react";
import styles from "./sidebar.module.css";

const EMOJI = /^\p{RGI_Emoji}$/v;

/** `name` split into the emoji it starts with, if any, and the rest. */
export function splitEmoji(name: string): { readonly emoji: string | undefined; readonly rest: string } {
	const first = [...new Intl.Segmenter().segment(name)][0]?.segment ?? "";
	// Some pickers leave out the character that asks for the colour picture.
	const isEmoji = EMOJI.test(first) || EMOJI.test(`${first}\u{FE0F}`);
	const rest = name.slice(first.length).trim();
	return isEmoji && rest !== "" ? { emoji: first, rest } : { emoji: undefined, rest: name };
}

function initials(name: string): string {
	const [first = "", second] = name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== "");
	return (second === undefined ? first.slice(0, 2) : `${first.slice(0, 1)}${second.slice(0, 1)}`).toUpperCase();
}

function hue(name: string): number {
	let hash = 0;
	for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
	return hash % 360;
}

export function Badge({ name }: { readonly name: string }) {
	const { emoji } = splitEmoji(name);
	if (emoji !== undefined)
		return (
			<span aria-hidden className={styles.emoji}>
				{emoji}
			</span>
		);
	return (
		<span aria-hidden className={styles.badge} style={{ "--project-hue": hue(name) } as CSSProperties}>
			{initials(name)}
		</span>
	);
}

/** The full name of each row drawn without its emoji (`projects.tsx`), as the badge needs it. */
export const fullNames = new WeakMap<RailRow, string>();

/** A project row's icon in the rail. */
export function ProjectIcon({ row }: { readonly row: RailRow }) {
	return <Badge name={fullNames.get(row) ?? row.name} />;
}
