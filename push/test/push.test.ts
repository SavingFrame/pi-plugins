// End to end on a test server, with a push service of its own that decrypts what a device would get.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createECDH, createPublicKey, randomBytes, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	epochNow,
	MyMarks,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type SignInId,
	sessionOf,
	type ThingId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import ece from "http_ece";
import { NotificationsKind } from "../contract.ts";
import { firstDelay, shownLabel } from "../device.ts";
import { MyPush, WORKER_PATH } from "../own.ts";
import { isPushService } from "../send.ts";
import { PushStore } from "../store.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();
const device = createECDH("prime256v1");
const p256dh = device.generateKeys("base64url");
const auth = randomBytes(16).toString("base64url");

let service: Server;
let endpoint: string;
let status = 201;
let got: { title: string; body: string; path: string }[] = [];
let t: TestServer;

before(async () => {
	// The stand-in's own certificate: only this test's process takes it.
	process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
	const dir = mkdtempSync(join(tmpdir(), "archie-push-cert-"));
	const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
	execFileSync(
		"openssl",
		["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-keyout", key, "-out", cert],
		{ stdio: "ignore" },
	);
	service = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, async (request, response) => {
		const chunks: Buffer[] = [];
		for await (const chunk of request) chunks.push(chunk as Buffer);
		const plain = ece.decrypt(Buffer.concat(chunks), {
			version: "aes128gcm",
			privateKey: device,
			authSecret: auth,
		});
		checkSignature(request.headers.authorization ?? "");
		got.push(JSON.parse(plain.toString()));
		response.writeHead(status).end();
	});
	rmSync(dir, { recursive: true });
	await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
	endpoint = `https://127.0.0.1:${(service.address() as AddressInfo).port}/device`;
});
after(() => service.close());
beforeEach(async () => {
	got = [];
	status = 201;
	t = await testServer({ plugins: [copy.root] }, context);
});
afterEach(() => t.close(context));

/** The request is signed by the key it names, for this service, by an https address. */
function checkSignature(header: string): void {
	const [, head, claims, signature, k] = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header) ?? [];
	const point = Buffer.from(k ?? "", "base64url");
	const [x, y] = [point.subarray(1, 33).toString("base64url"), point.subarray(33).toString("base64url")];
	const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x, y } });
	const signed = Buffer.from(`${head}.${claims}`);
	assert.ok(verify("sha256", signed, { key, dsaEncoding: "ieee-p1363" }, Buffer.from(signature ?? "", "base64url")));
	const { aud, sub, exp } = JSON.parse(Buffer.from(claims ?? "", "base64url").toString());
	assert.equal(aud, new URL(endpoint).origin);
	assert.match(sub, /^https:/);
	assert.ok(exp > Date.now() / 1000 && exp < Date.now() / 1000 + 86_400);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function eventually(what: string, ms: number, check: () => Promise<boolean> | boolean): Promise<void> {
	const until = Date.now() + ms;
	while (!(await check())) {
		if (Date.now() > until) assert.fail(`not in time: ${what}`);
		await pause(100);
	}
}

const store = <T>(use: (held: Awaited<ReturnType<typeof hold>>, ctx: typeof context) => Promise<T>) =>
	t.host.root(async (ctx) => use(await ctx.get(PushStore, {}), ctx), context);
const hold = () => t.host.root((ctx) => ctx.get(PushStore, {}), context);

it("notifies of the answer left unread, not of the one read", async () => {
	const me = await owner(t, context);
	const { pi } = await thingsStore(t.host, context);
	await store((held, ctx) => held.put({ endpoint, p256dh, auth, person: me.person, name: me.name }, ctx));
	const make = (name: string) =>
		t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: me.person } as const;
			const made = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: pi, name, input: { location: null }, by },
				ctx,
			);
			return sessionOf(made.workspace);
		}, context);
	const [unread, read] = [await make("Unread"), await make("Read")];
	// Long enough for the watcher to have found the device.
	await pause(6000);
	const at = epochNow();
	for (const session of [unread, read]) {
		await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const summary = { run: "idle", busy: 0, answeredAt: at, main: "1" as ConversationKey } as const;
			await setRowFacts(things, SessionWorkspace, { row: session, touchedAt: at, summary }, ctx);
		}, context);
	}
	await t.host.root(
		async (ctx) =>
			(await ctx.get(MyMarks, {})).set({ workspace: read, row: read, mark: ReadAt.name, value: at }, ctx),
		context,
		{ principal: me },
	);
	await pause(25_000 - (Date.now() - at));
	assert.deepEqual(got, []);
	await eventually("the notification", 25_000, () => got.length > 0);
	await pause(1000);
	assert.deepEqual(got, [{ title: "Unread", body: "The agent answered.", path: `/at/w/${unread}` }]);
});

it("forgets a device whose subscription ended, or that was signed out", async () => {
	const me = await owner(t, context);
	const mine = { endpoint, p256dh, auth, person: me.person, name: me.name };
	await store((held, ctx) => held.put(mine, ctx));
	const test = () =>
		t.host.root(async (ctx) => (await ctx.get(MyPush, {})).test({ endpoint }, ctx), context, { principal: me });
	await test();
	assert.equal(got.length, 1);
	status = 410;
	await assert.rejects(test, /410/);
	assert.deepEqual(await store((held, ctx) => held.devices({}, ctx)), []);
	await store((held, ctx) => held.put({ ...mine, signIn: "gone" as SignInId }, ctx));
	await eventually("the signed-out device goes", 15_000, async () => {
		return (await store((held, ctx) => held.devices({}, ctx))).length === 0;
	});
});

it("sends a person's own notification through the Notifications item, for people only", async () => {
	const me = await owner(t, context);
	let thing = "" as ThingId;
	await eventually("the item is there", 10_000, async () => {
		thing = await t.host.root(
			async (ctx) => (await ctx.get(OneThing, { kind: NotificationsKind.name })).thing.value,
			context,
		);
		return thing !== "";
	});
	const { pi } = await thingsStore(t.host, context);
	const notify = (input: { title: string; body: string; path?: string }, principal: PiRoamPrincipal) =>
		t.host.root(
			async (ctx) => {
				const item = await ctx.get(NotificationsKind.contract, { workspace: pi, thing: thing as never });
				const send = withTicks(item, "notify");
				if (send === undefined) throw new Error("no notify tick");
				await send.send(input, ctx);
			},
			context,
			{ principal },
		);
	await assert.rejects(notify({ title: "T", body: "B" }, me), /None of your devices/);
	await store((held, ctx) => held.put({ endpoint, p256dh, auth, person: me.person, name: me.name }, ctx));
	await notify({ title: "Tea", body: "It is ready." }, me);
	assert.deepEqual(got, [{ title: "Tea", body: "It is ready.", path: "/" }]);
	for (const path of ["//evil.example", "/\\evil.example", "https://evil.example"])
		await assert.rejects(notify({ title: "T", body: "B", path }, me));
	status = 500;
	await assert.rejects(notify({ title: "T", body: "B" }, me), /500/);
	const bob = await person(t, { name: "Bob", in: [pi], role: "editor" }, context);
	await assert.rejects(notify({ title: "T", body: "B" }, bob), /None of your devices/);
	const sent = got.length;
	await assert.rejects(notify({ title: "T", body: "B" }, { kind: "worker", session: "w" as SessionId }));
	assert.equal(got.length, sent);
});

it("lists a person's own devices, each with its delay", async () => {
	const me = await owner(t, context);
	const { pi } = await thingsStore(t.host, context);
	const bob = await person(t, { name: "Bob", in: [pi], role: "editor" }, context);
	const helium = "https://push.helium.computer/wpush/v2/a";
	const apple = "https://web.push.apple.com/b";
	const as = <T>(principal: PiRoamPrincipal, use: (mine: Reference<typeof MyPush>, ctx: Context) => Promise<T>) =>
		t.host.root(async (ctx) => use(await ctx.get(MyPush, {}), ctx), context, { principal });
	await as(me, (mine, ctx) => mine.subscribe({ endpoint: helium, p256dh, auth }, ctx));
	await store((held, ctx) =>
		held.put({ endpoint: apple, p256dh, auth, person: me.person, name: me.name, delay: 30 }, ctx),
	);
	await as(me, (mine, ctx) => mine.setDelay({ endpoint: helium, delay: 0 }, ctx));
	// Enabled again: the chosen delay stays.
	await as(me, (mine, ctx) => mine.subscribe({ endpoint: helium, p256dh, auth }, ctx));
	const shown = (principal: PiRoamPrincipal) =>
		as(principal, async (mine, ctx) => {
			const look = await mine.devices.watch(ctx);
			const { rows } = look.value;
			await look.stop();
			return rows.map(({ endpoint, delay }) => [endpoint, delay]);
		});
	assert.deepEqual(await shown(me), [
		[helium, 0],
		[apple, 30],
	]);
	assert.deepEqual(await shown(bob), []);
	await as(bob, (mine, ctx) => mine.setDelay({ endpoint: helium, delay: 60 }, ctx));
	await as(bob, (mine, ctx) => mine.unsubscribe({ endpoint: helium }, ctx));
	await assert.rejects(as(me, (mine, ctx) => mine.setDelay({ endpoint: helium, delay: 7 }, ctx)));
	assert.equal((await shown(me)).length, 2);
	await as(me, (mine, ctx) => mine.unsubscribe({ endpoint: apple }, ctx));
	assert.deepEqual(await shown(me), [[helium, 0]]);
});

it("names devices and picks their first delay by their sign-in's label", () => {
	assert.equal(shownLabel("Chrome · Linux", "https://push.helium.computer/wpush/v2/a"), "Helium · Linux");
	assert.equal(shownLabel("Chrome · Linux", "https://fcm.googleapis.com/a"), "Chrome · Linux");
	assert.deepEqual(["Chrome · Linux", "Safari · iPhone", "Chrome · Android", ""].map(firstDelay), [0, 30, 30, 30]);
});

it("takes push services' addresses only", async () => {
	assert.ok(isPushService("https://web.push.apple.com/abc"));
	assert.ok(isPushService("https://fcm.googleapis.com/fcm/send/abc"));
	assert.ok(isPushService("https://push.helium.computer/wpush/v2/abc"));
	for (const other of ["https://127.0.0.1/x", "http://web.push.apple.com/x", "https://evilpush.apple.com.example/x"])
		assert.ok(!isPushService(other), other);
	const me = await owner(t, context);
	const subscribe = t.host.root(
		async (ctx) => (await ctx.get(MyPush, {})).subscribe({ endpoint, p256dh, auth }, ctx),
		context,
		{ principal: me },
	);
	await assert.rejects(subscribe, /push service/);
	assert.match(WORKER_PATH, /^\/_archie\/push\//);
});
