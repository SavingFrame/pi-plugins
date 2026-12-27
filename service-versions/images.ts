// What an image's name, labels and variables say: where its registry is, its version, and its project on GitHub.

/** An image's name taken apart, as registries want it. */
export type Ref = {
	readonly registry: string;
	readonly repository: string;
	readonly tag: string;
	/** Whether the name fixes one exact image (`…@sha256:…`). */
	readonly pinned: boolean;
};

/** `name` taken apart as Docker does; none for an image named by its id only. */
export function parseRef(name: string): Ref | undefined {
	const [tagged = "", digest] = name.split("@");
	if (tagged === "" || tagged.startsWith("sha256:")) return undefined;
	const slash = tagged.indexOf("/");
	const first = tagged.slice(0, Math.max(0, slash));
	const hasRegistry = /[.:]/.test(first) || first === "localhost";
	const rest = hasRegistry ? tagged.slice(slash + 1) : tagged;
	const colon = rest.lastIndexOf(":");
	const path = colon === -1 ? rest : rest.slice(0, colon);
	const hub = !hasRegistry || first === "docker.io";
	return {
		registry: hub ? "registry-1.docker.io" : first,
		repository: hub && !path.includes("/") ? `library/${path}` : path,
		tag: colon === -1 ? "latest" : rest.slice(colon + 1),
		pinned: digest !== undefined,
	};
}

type Labels = Readonly<Record<string, string>> | null | undefined;

/**
 * The version an image names: its version label, or the variable official images carry (`REDIS_VERSION`). `""` when
 * neither is a version: some projects label every image "main", "beta" or with a commit.
 */
export function versionOf(repository: string, labels: Labels, env: readonly string[] | null | undefined): string {
	const label = labels?.["org.opencontainers.image.version"] ?? "";
	if (NUMBERS.test(label)) return label;
	const name = repository.slice(repository.lastIndexOf("/") + 1).toUpperCase();
	const names = [`${name.replaceAll("-", "_")}_VERSION`, ...(name === "POSTGRES" ? ["PG_VERSION"] : []), "VERSION"];
	for (const variable of names) {
		const value = env?.find((one) => one.startsWith(`${variable}=`))?.slice(variable.length + 1) ?? "";
		// Debian's packaging of Postgres: "18.7-1.pgdg13+5" is 18.7.
		if (NUMBERS.test(value)) return value.replace(/-\d+\.pgdg.*$/, "");
	}
	return "";
}

const NUMBERS = /\d+\.\d+/;

/** The image's project on GitHub ("immich-app/immich"), from its source label. */
export function projectOf(labels: Labels): string | undefined {
	const source = labels?.["org.opencontainers.image.source"] ?? "";
	const [, owner, name] = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)/.exec(source) ?? [];
	return owner === undefined || name === undefined ? undefined : `${owner}/${name.replace(/\.git$/, "")}`;
}

/** Whether `tag` stays on some version ("v3", "8"), so that newer ones pass it by; "latest" and "nightly" don't. */
export function isVersionTag(tag: string): boolean {
	return /^v?\d+(\.\d+)*$/.test(tag);
}

/** Whether version `a` is newer than `b`, by their numbers; false when either isn't a plain version. */
export function isNewer(a: string, b: string): boolean {
	const [left, right] = [numbersOf(a), numbersOf(b)];
	if (left === undefined || right === undefined) return false;
	for (let at = 0; at < Math.max(left.length, right.length); at++) {
		const difference = (left[at] ?? 0) - (right[at] ?? 0);
		if (difference !== 0) return difference > 0;
	}
	return false;
}

function numbersOf(version: string): readonly number[] | undefined {
	return /^v?(\d+(?:\.\d+)+)/.exec(version)?.[1]?.split(".").map(Number);
}
