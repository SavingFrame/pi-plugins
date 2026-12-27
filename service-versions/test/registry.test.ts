// What a tag gives now, against a registry stood in for `fetch`: the token, the image that runs, and a newer one.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import type { LocalImage } from "../docker.ts";
import { parseRef } from "../images.ts";
import { askLatest } from "../registry.ts";

const image = (more: Partial<LocalImage>): LocalImage => ({
	id: "sha256:old",
	digests: [],
	created: "2026-01-01T00:00:00Z",
	config: null,
	os: "linux",
	arch: "amd64",
	...more,
});
const ref = parseRef("ghcr.io/acme/app:latest");
assert.ok(ref !== undefined);
const signal = new AbortController().signal;

let asked: string[];
beforeEach(() => {
	asked = [];
	const answers: Record<string, unknown> = {
		"manifests/sha256:index": {
			manifests: [
				{ digest: "sha256:arm", platform: { os: "linux", architecture: "arm64" } },
				{ digest: "sha256:amd", platform: { os: "linux", architecture: "amd64" } },
			],
		},
		"manifests/sha256:amd": { config: { digest: "sha256:config" } },
		"blobs/sha256:config": {
			created: "2026-12-01T00:00:00Z",
			config: { Labels: { "org.opencontainers.image.version": "2.0.0" } },
		},
	};
	mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit = {}) => {
		const url = new URL(input);
		if (url.pathname === "/token") return Response.json({ token: "anonymous" });
		if (new Headers(init.headers).get("authorization") !== "Bearer anonymous") {
			const challenge = 'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:acme/app:pull"';
			return new Response(null, { status: 401, headers: { "www-authenticate": challenge } });
		}
		const path = url.pathname.replace("/v2/acme/app/", "");
		asked.push(`${init.method} ${path}`);
		if (init.method === "HEAD") return new Response(null, { headers: { "docker-content-digest": "sha256:index" } });
		return path in answers ? Response.json(answers[path]) : new Response(null, { status: 404 });
	});
});
afterEach(() => mock.restoreAll());

it("knows the image that runs by its digest, asking for nothing more", async () => {
	const running = image({ digests: ["ghcr.io/acme/app@sha256:index"] });
	assert.deepEqual(await askLatest(ref, running, signal), { kind: "same" });
	assert.deepEqual(asked, ["HEAD manifests/latest"]);
});

it("knows it by its id too: a machine forgets the digest when a newer pull takes the tag", async () => {
	assert.deepEqual(await askLatest(ref, image({ id: "sha256:index" }), signal), { kind: "same" });
	assert.deepEqual(await askLatest(ref, image({ id: "sha256:config" }), signal), { kind: "same" });
});

it("gives another image's version, for the machine's own architecture", async () => {
	assert.deepEqual(await askLatest(ref, image({}), signal), {
		kind: "other",
		version: "2.0.0",
		created: "2026-12-01T00:00:00Z",
	});
	await assert.rejects(askLatest(ref, image({ arch: "s390x" }), signal), /no image for linux\/s390x/);
});
