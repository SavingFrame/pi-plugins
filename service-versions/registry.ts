// Asks an image's registry what a tag gives now, and GitHub for a project's latest release. Public images only: a
// registry's anonymous token is all it uses.
import type { Release } from "./contract.ts";
import type { LocalImage } from "./docker.ts";
import { type Ref, versionOf } from "./images.ts";

/** What a tag gives: the image that runs, or another. */
export type Latest =
	| { readonly kind: "same" }
	| { readonly kind: "other"; readonly version: string; readonly created: string | undefined };

const TIMEOUT_MS = 30_000;

const MANIFESTS = [
	"application/vnd.oci.image.index.v1+json",
	"application/vnd.docker.distribution.manifest.list.v2+json",
	"application/vnd.oci.image.manifest.v1+json",
	"application/vnd.docker.distribution.manifest.v2+json",
].join(",");

type Manifest = {
	readonly config?: { readonly digest: string };
	readonly manifests?: readonly {
		readonly digest: string;
		readonly platform?: { readonly os?: string; readonly architecture?: string };
	}[];
};
type Config = {
	readonly created?: string;
	readonly config?: { readonly Labels?: Record<string, string> | null; readonly Env?: string[] | null };
};

/** What `ref`'s tag gives now, compared with the `image` that runs; rejects when the registry doesn't say. */
export async function askLatest(ref: Ref, image: LocalImage, signal: AbortSignal): Promise<Latest> {
	const ask = registryOf(ref, AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]));
	const known = new Set([image.id, ...(image.digests ?? []).map((digest) => digest.slice(digest.indexOf("@") + 1))]);
	// HEAD first: Docker Hub doesn't count it as a pull.
	const digest = (await ask(`manifests/${ref.tag}`, "HEAD")).headers.get("docker-content-digest");
	if (digest !== null && known.has(digest)) return { kind: "same" };
	let manifest = (await (await ask(`manifests/${digest ?? ref.tag}`)).json()) as Manifest;
	if (manifest.manifests !== undefined) {
		const own = manifest.manifests.find(
			({ platform }) => platform?.os === image.os && platform.architecture === image.arch,
		);
		if (own === undefined) throw new Error(`no image for ${image.os}/${image.arch}`);
		if (known.has(own.digest)) return { kind: "same" };
		manifest = (await (await ask(`manifests/${own.digest}`)).json()) as Manifest;
	}
	if (manifest.config === undefined) throw new Error("a manifest without a config");
	// Docker's older image store names an image by its config.
	if (known.has(manifest.config.digest)) return { kind: "same" };
	const { created, config } = (await (await ask(`blobs/${manifest.config.digest}`)).json()) as Config;
	return { kind: "other", version: versionOf(ref.repository, config?.Labels, config?.Env), created };
}

type Ask = (path: string, method?: "GET" | "HEAD") => Promise<Response>;

/** Requests to `ref`'s repository, fetching the anonymous token the registry asks for at the first. */
function registryOf(ref: Ref, signal: AbortSignal): Ask {
	let token: string | undefined;
	const send = (path: string, method: string) =>
		fetch(`https://${ref.registry}/v2/${ref.repository}/${path}`, {
			method,
			signal,
			headers: { accept: MANIFESTS, ...(token !== undefined && { authorization: `Bearer ${token}` }) },
		});
	return async (path, method = "GET") => {
		let response = await send(path, method);
		if (response.status === 401 && token === undefined) {
			token = await anonymousToken(response.headers.get("www-authenticate") ?? "", ref, signal);
			response = await send(path, method);
		}
		if (!response.ok) throw new Error(`${ref.registry} answered ${response.status} for ${ref.repository}`);
		return response;
	};
}

async function anonymousToken(challenge: string, ref: Ref, signal: AbortSignal): Promise<string> {
	const part = (name: string) => new RegExp(`${name}="([^"]*)"`).exec(challenge)?.[1];
	const realm = part("realm");
	if (realm === undefined) throw new Error(`${ref.registry} wants a sign-in`);
	const url = new URL(realm);
	const service = part("service");
	if (service !== undefined) url.searchParams.set("service", service);
	url.searchParams.set("scope", `repository:${ref.repository}:pull`);
	const response = await fetch(url, { signal });
	if (!response.ok) throw new Error(`${url.host} gave no token for ${ref.repository}: ${response.status}`);
	const answer = (await response.json()) as { readonly token?: string; readonly access_token?: string };
	const token = answer.token ?? answer.access_token;
	if (token === undefined) throw new Error(`${url.host} gave no token for ${ref.repository}`);
	return token;
}

/** The latest release of `project` on GitHub (no pre-release); none when it has none. */
export async function askRelease(project: string, signal: AbortSignal): Promise<Release | undefined> {
	const response = await fetch(`https://api.github.com/repos/${project}/releases/latest`, {
		headers: { accept: "application/vnd.github+json", "user-agent": "archie.service-versions" },
		signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
	});
	if (response.status === 404) return undefined;
	if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${project}`);
	const { tag_name, html_url } = (await response.json()) as { readonly tag_name: string; readonly html_url: string };
	return { version: tag_name, url: html_url };
}
