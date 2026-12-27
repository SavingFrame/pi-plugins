// Naming end to end: a real server and real session workers, with one model for the chat and others for titles.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type SessionTitlesId, SessionTitlesKind, type TitleModel } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

const MESSAGE = "please fix the login page, it redirects forever";
const copy = pluginCopy();

let t: TestServer;
let me: PagePerson;
let pi: WorkspaceId;
let project: WorkspaceId;
let chat: ModelChoice;
beforeEach(async () => {
	t = await testServer({ plugins: [copy.root, TEST_MODEL_PROVIDER] }, context);
	me = await owner(t, context);
	const by = { kind: "person", person: me.person } as const;
	[pi, project] = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const root = await things.pi({}, ctx);
		const input = { folder: ids.folder(t.home) };
		return [
			root,
			(await makeWorkspace(things, Project, { workspace: root, name: "Work", input, by }, ctx)).workspace,
		];
	}, context);
	chat = await model("Chat", "Sure.");
});
afterEach(() => t.close(context));

/** A model of its own provider that always answers `answer`. */
async function model(name: string, answer: string, id = "faux-1"): Promise<ModelChoice> {
	const provider: ProviderId = await testModelProvider(t, { workspace: pi, by: me, name, script: [answer] }, context);
	return { provider, model: ids.model(id), thinking: "off" };
}

/** Chooses `choice` for the whole Pi, in the setting the plugin came with, as its owner. */
async function setGlobal(choice: TitleModel): Promise<void> {
	const thing = await seeded();
	await t.host.root(
		async (ctx) => {
			const setting = await ctx.get(SessionTitlesKind.contract, { workspace: pi, thing });
			await setting.setModel!({ model: choice }, ctx);
		},
		context,
		{ principal: me },
	);
}

/** The setting the plugin came with. */
const seeded = async () => (await placed(SessionTitlesKind.name)) as SessionTitlesId;

/** The thing of kind `kind` at Global, once it is there. */
async function placed(kind: string): Promise<string> {
	const store = await thingsStore(t.host, context);
	for (const end = Date.now() + 10_000; Date.now() < end; await pause(50)) {
		for (const { thing } of await store.placesIn(pi, context))
			if ((await store.thing(thing, context))?.kind === kind) return thing;
	}
	assert.fail(`no ${kind} at Global`);
}

/** Overrides the setting in the project. */
async function setProject(choice: TitleModel): Promise<void> {
	const by = { kind: "person", person: me.person } as const;
	await t.host.root(async (ctx) => {
		const input = { model: choice };
		const things = await ctx.get(Things, {});
		await makeThing(things, SessionTitlesKind, { workspace: project, name: "Session titles", input, by }, ctx);
	}, context);
}

/** A new session in the project, as the start screen makes it (`named`: a person gave it that name). */
async function session(named?: string): Promise<SessionId> {
	const by = { kind: "person", person: me.person } as const;
	return t.host.root(async (ctx) => {
		const input = { model: chat, ...(named === undefined ? { nameFromFirstMessage: true } : {}) };
		const name = named ?? "Session";
		const things = await ctx.get(Things, {});
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: project, name, input, by }, ctx)).workspace,
		);
	}, context);
}

async function say(to: SessionId, text: string): Promise<void> {
	const author = { kind: "person", person: me.person, name: me.name } as const;
	await t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session: to });
		await control.send({ text, author, requestId: `${to}-${text}` }, ctx);
	}, context);
}

const nameOf = async (at: SessionId) =>
	(await (await thingsStore(t.host, context)).workspace(at as unknown as WorkspaceId, context))?.name;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function becomes(at: SessionId, name: string): Promise<void> {
	const end = Date.now() + 30_000;
	while ((await nameOf(at)) !== name) {
		if (Date.now() > end) assert.fail(`still named ${await nameOf(at)}, not ${name}`);
		await pause(50);
	}
}

/** Checks the name stays `name` for a while: long enough for a title, which takes well under a second here. */
async function stays(at: SessionId, name: string): Promise<void> {
	await becomes(at, name);
	await pause(3000);
	assert.equal(await nameOf(at), name);
}

it("names a session from its first message with the chosen model, once", async () => {
	await setGlobal(await model("Titles", '"Fix login redirect loop."'));
	const first = await session();
	await say(first, MESSAGE);
	await becomes(first, "Fix login redirect loop");
	await say(first, "now something else entirely");
	await stays(first, "Fix login redirect loop");
	assert.deepEqual(t.errors, []);
});

it("uses a project's own model instead of the one above, or none", async () => {
	await setGlobal(await model("Private", "From the private account"));
	await setProject(await model("Work", "From the work account"));
	const work = await session();
	await say(work, MESSAGE);
	await becomes(work, "From the work account");
});

it("asks nobody in a project where it is off, whatever is chosen above", async () => {
	await setGlobal(await model("Private", "From the private account"));
	await setProject(null);
	const off = await session();
	await say(off, MESSAGE);
	await stays(off, MESSAGE);
});

it("keeps the plain name when no model is chosen", async () => {
	const plain = await session();
	await say(plain, MESSAGE);
	await stays(plain, MESSAGE);
	assert.deepEqual(t.errors, []);
});

it("keeps the plain name when the project's model can't be asked, and never tries the one above", async () => {
	await setGlobal(await model("Private", "From the private account"));
	await setProject(await model("Work", "never", "no-such-model"));
	const failed = await session();
	await say(failed, MESSAGE);
	await stays(failed, MESSAGE);
});

it("keeps a name a person gave", async () => {
	await setGlobal(await model("Titles", "A title"));
	const mine = await session("My own name");
	await say(mine, MESSAGE);
	await pause(12_000);
	assert.equal(await nameOf(mine), "My own name");
});

it("names a session with a provider that has a configuration, such as an override of another model", async (test) => {
	const asked: { model: string; key: string | undefined; extra: string | undefined }[] = [];
	const api = createServer(async (request, response) => {
		let body = "";
		for await (const chunk of request) body += chunk;
		const header = (name: string) => request.headers[name]?.toString();
		asked.push({ model: JSON.parse(body).model, key: header("x-api-key"), extra: header("x-extra") });
		response.writeHead(200, { "content-type": "text/event-stream" });
		const usage = { input_tokens: 1, output_tokens: 1 };
		const message = { id: "m", type: "message", role: "assistant", model: "m", content: [], usage };
		const text = { type: "text_delta", text: "Fix login redirect loop" };
		for (const event of [
			{ type: "message_start", message },
			{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
			{ type: "content_block_delta", index: 0, delta: text },
			{ type: "content_block_stop", index: 0 },
			{ type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
			{ type: "message_stop" },
		])
			response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		response.end();
	});
	await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
	test.after(() => api.close());
	const anthropic = {
		baseUrl: `http://127.0.0.1:${(api.address() as AddressInfo).port}`,
		apiKey: "test-key",
		headers: { "x-extra": "yes" },
		modelOverrides: { "claude-opus-4-6": { contextWindow: 400_000 } },
	};
	await writeFile(join(t.dataDir, "models.json"), JSON.stringify({ providers: { anthropic } }), { mode: 0o600 });
	const provider = (await placed("pi.providers.anthropic")) as string as ProviderId;
	await setGlobal({ provider, model: ids.model("claude-haiku-4-5"), thinking: "off" });
	const named = await session();
	await say(named, MESSAGE);
	await becomes(named, "Fix login redirect loop");
	assert.deepEqual(asked, [{ model: "claude-haiku-4-5", key: "test-key", extra: "yes" }]);
	assert.deepEqual(t.errors, []);
});
