/** A file's size in words, in the reader's number format. */
export function formatBytes(bytes: number): string {
	const [value, unit] =
		bytes >= 1_000_000
			? [bytes / 1_000_000, "megabyte"]
			: bytes >= 1000
				? [bytes / 1000, "kilobyte"]
				: [bytes, "byte"];
	const digits = value < 10 && unit === "megabyte" ? 1 : 0;
	return new Intl.NumberFormat(navigator.language, {
		style: "unit",
		unit,
		unitDisplay: "short",
		maximumFractionDigits: digits,
	}).format(value);
}
