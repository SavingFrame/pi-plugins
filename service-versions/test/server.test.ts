// The kind on the server: when it checks, what it keeps, and who names the machines.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { VersionsKind } from "../contract.ts";
import { type Container, parseContainers } from "../docker.ts";
import { serviceVersionsPlugin } from "../plugin.ts";
import { checkService, serveVersions } from "../versions.ts";

const PRINTED = `
{"container":"/immich_server","ref":"ghcr.io/immich-app/immich-server:v3","image":"sha256:a"}
{"container":"/immich_redis","ref":"docker.io/valkey/valkey:8@sha256:b","image":"sha256:b"}
{"id":"sha256:a","digests":[],"created":"2026-11-11T18:29:55Z","config":{"Labels":{"org.opencontainers.image.version":"v3.4.1","org.opencontainers.image.source":"https://github.com/immich-app/immich"}},"os":"linux","arch":"amd64"}
{"id":"sha256:b","digests":null,"created":"2025-10-03T19:59:11Z","config":{"Env":["VALKEY_VERSION=8.1.4"]},"os":"linux","arch":"amd64"}
`;

let reads: string[];
let answers: boolean;
let k: KindServer<typeof VersionsKind>;
beforeEach(async () => {
	reads = [];
	answers = true;
	const server = defineFacet((host) =>
		serveVersions(host, {
			containers: async (machine) => {
				reads.push(machine);
				if (!answers) throw new Error("No route to host");
				return parseContainers(PRINTED);
			},
			latest: async () => ({ kind: "other", version: "v3.4.3", created: "2026-12-16T00:00:00Z" }),
			release: async () => ({ version: "v4.0.1", url: "https://example.com/v4.0.1" }),
		}),
	);
	const root = fileURLToPath(new URL("../", import.meta.url));
	k = await kindServer({ name: serviceVersionsPlugin.name, root, server }, VersionsKind, context);
});
afterEach(() => {
	mock.timers.reset();
	return k.close();
});

it("checks when first opened, keeps the result for the next reader, and keeps it when a machine stops answering", async () => {
	const ann = await k.person("Ann");
	const versions = await k.thingIn(k.pi, "Services", { names: ["immich"] });
	await k.role(k.pi, versions, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, versions, async (ref, ctx) => {
		await until(ref.machines!, (machines) => machines.length === 1, within("the first check", ctx));
		const [redis, server] = ref.machines!.value[0]?.services ?? [];
		assert.deepEqual([redis?.status, redis?.running.version], ["pinned", "8.1.4"]);
		assert.deepEqual([server?.status, server?.running.version], ["update", "v3.4.1"]);
		assert.equal(server?.available?.version, "v3.4.3");
		assert.equal(server?.release?.version, "v4.0.1");
	});
	await k.holding(ann, k.pi, versions, async (ref, ctx) => {
		assert.equal(ref.machines!.value.length, 1, "there at once");
		assert.equal(reads.length, 1, "not checked again");
		answers = false;
		await Promise.all([ref.checkNow!(ctx), ref.checkNow!(ctx)]);
		assert.equal(reads.length, 2, "one check for both");
		await until(ref.machines!, ([machine]) => machine?.failed === true, within("the failure", ctx));
		assert.equal(ref.machines!.value[0]?.services.length, 2);
	});
});

it("leaves an old result, a failed one too, until it is asked", async () => {
	const ann = await k.person("Ann");
	const versions = await k.thingIn(k.pi, "Services", { names: ["immich"] });
	await k.role(k.pi, versions, { kind: "person", person: ann.person }, "participant");
	answers = false;
	await k.holding(ann, k.pi, versions, async (ref, ctx) => {
		await until(ref.machines!, ([machine]) => machine?.failed === true, within("the first check", ctx));
	});
	mock.timers.enable({ apis: ["Date"], now: Date.now() + 7 * 60 * 60_000 });
	await k.holding(ann, k.pi, versions, async (ref, ctx) => {
		await new Promise((resolve) => setTimeout(resolve, 300));
		assert.equal(reads.length, 1, "not checked by itself");
		await ref.checkNow!(ctx);
		assert.equal(reads.length, 2);
	});
});

it("checks the machines an Admin names, and lets nobody else name them", async () => {
	const versions = await k.thingIn(k.pi);
	const [ann, bob] = [await k.person("Ann"), await k.person("Bob")];
	await k.role(k.pi, versions, { kind: "person", person: ann.person }, "admin");
	await k.role(k.pi, versions, { kind: "person", person: bob.person }, "editor");
	await k.holding(bob, k.pi, versions, async (ref) => assert.equal(ref.setNames, undefined));
	await k.holding(ann, k.pi, versions, async (ref, ctx) => {
		assert.deepEqual(reads, [], "nothing to check");
		await ref.setNames!({ names: ["immich", "media2", "immich"] }, ctx);
		await until(ref.machines!, (machines) => machines.length === 2, within("the check", ctx));
		assert.deepEqual(ref.names!.value, ["immich", "media2"]);
		await assert.rejects(ref.setNames!({ names: ["-oProxyCommand=x"] }, ctx));
	});
});

it("says a service is unknown when its registry fails, and asks for a release only for a version's tag", async () => {
	const [, server] = parseContainers(PRINTED);
	assert.ok(server !== undefined);
	const failures: unknown[] = [];
	const check = (container: Container) =>
		checkService(
			container,
			{
				latest: async () => {
					throw new Error("429");
				},
				release: async () => ({ version: "v4.0.1", url: "" }),
			},
			new AbortController().signal,
			(error) => failures.push(error),
		);
	const followed = await check({ ...server, ref: "ghcr.io/immich-app/immich-server:latest" });
	assert.deepEqual([followed.status, followed.release], ["unknown", null]);
	assert.equal(failures.length, 1);
	assert.equal((await check(server)).release?.version, "v4.0.1");
});
