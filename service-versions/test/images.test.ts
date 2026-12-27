// What an image's name, labels and variables say.
import assert from "node:assert/strict";
import { it } from "node:test";
import { isNewer, isVersionTag, parseRef, projectOf, versionOf } from "../images.ts";

it("takes image names apart as Docker does", () => {
	const hub = "registry-1.docker.io";
	const parsed = (name: string) => {
		const ref = parseRef(name);
		return ref && [ref.registry, ref.repository, ref.tag, ref.pinned];
	};
	assert.deepEqual(parsed("redis:8"), [hub, "library/redis", "8", false]);
	assert.deepEqual(parsed("docker.io/library/postgres:18"), [hub, "library/postgres", "18", false]);
	assert.deepEqual(parsed("slskd/slskd"), [hub, "slskd/slskd", "latest", false]);
	assert.deepEqual(parsed("ghcr.io/immich-app/immich-server:v3"), [
		"ghcr.io",
		"immich-app/immich-server",
		"v3",
		false,
	]);
	assert.deepEqual(parsed("localhost:5000/mine"), ["localhost:5000", "mine", "latest", false]);
	assert.deepEqual(parsed("docker.io/valkey/valkey:8@sha256:81db"), [hub, "valkey/valkey", "8", true]);
	assert.equal(parsed("sha256:52a7"), undefined);
});

it("finds the version, and none in a branch or commit", () => {
	const label = (version: string) => ({ "org.opencontainers.image.version": version });
	assert.equal(versionOf("immich-app/immich-server", label("v3.4.1"), ["NODE_VERSION=24.22.1"]), "v3.4.1");
	assert.equal(versionOf("library/redis", null, ["REDIS_VERSION=8.12.2"]), "8.12.2");
	assert.equal(versionOf("library/postgres", null, ["GOSU_VERSION=1.20", "PG_VERSION=18.7-1.pgdg13+5"]), "18.7");
	assert.equal(versionOf("thephaseless/byparr", label("b041dd2998-amd64"), ["VERSION=v3.1.1"]), "v3.1.1");
	assert.equal(versionOf("santiagosayshey/profilarr", label("beta"), ["PYTHON_VERSION=3.9.25"]), "");
});

it("finds the GitHub project", () => {
	const source = (url: string) => projectOf({ "org.opencontainers.image.source": url });
	assert.equal(source("https://github.com/hotio/lidarr/tree/nightly"), "hotio/lidarr");
	assert.equal(source("https://github.com/immich-app/immich"), "immich-app/immich");
	assert.equal(source("https://example.com/a/b"), undefined);
	assert.equal(projectOf(null), undefined);
});

it("compares versions by their numbers", () => {
	assert.equal(isNewer("v4.0.1", "v3.4.3"), true);
	assert.equal(isNewer("1.10.0", "1.9.9"), true);
	assert.equal(isNewer("v3.4.3", "3.4.3"), false);
	assert.equal(isNewer("nightly", "3.4.3"), false);
	assert.deepEqual(["v3", "8", "18.1", "latest", "nightly", "18-alpine"].map(isVersionTag), [
		true,
		true,
		true,
		false,
		false,
		false,
	]);
});
