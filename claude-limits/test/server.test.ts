// The limits on the server: read at the start for owners only, asked again by refresh (one read at a time), and kept,
// with why, when a read fails.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, editor, str, until, viewer } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, owner, refused, within } from "@earendil-works/pi-roam/v1/testing";
import type { Asked } from "../claude-cli.ts";
import { ClaudeLimits } from "../contract.ts";
import { serveLimits } from "../limits.ts";
import { messages } from "../messages.ts";
import { claudeLimitsPlugin } from "../plugin.ts";
import { answer } from "./answer.ts";

/** A kind of the test's own: the test host is started for one. */
const Probe = claudeLimitsPlugin.thing("probe", {
	version: 1,
	make: { atLeast: editor },
	state: { text: str() },
	ticks: { read: { label: messages.message("title"), gives: ["text"], atLeast: viewer } },
});

let asks: number;
let next: Asked;
/** What the work account answers: its own failures leave the other alone. */
let nextAtWork: Asked;
let k: KindServer<typeof Probe>;
beforeEach(async () => {
	asks = 0;
	next = { kind: "answer", answer: answer() };
	nextAtWork = next;
	const server = defineFacet((host) => {
		serveLimits(host, {
			accounts: async () => [
				{ id: ".claude", name: "", configDir: undefined },
				{ id: ".claude-work", name: "work", configDir: "/work" },
			],
			ask: async (configDir) => {
				if (configDir === "/work") return nextAtWork;
				asks++;
				return next;
			},
		});
		thingServer(host, Probe, { implement: ({ self }) => ({ text: () => self.derive([], () => "") }) });
	});
	const root = fileURLToPath(new URL("../", import.meta.url));
	k = await kindServer({ name: claudeLimitsPlugin.name, root, server }, Probe, context);
});
afterEach(() => k.close());

it("gives an owner the limits, and keeps them with the reason when a later read fails", async () => {
	await k.host.root(
		async (ctx) => {
			const limits = await ctx.get(ClaudeLimits, {});
			const read = (at: number) => limits.accounts.value[at];
			await until(limits.accounts, (accounts) => accounts.length === 2, within("the first read", ctx));
			assert.equal(read(0)?.usage?.limits.length, 2);
			next = { kind: "missing" };
			const before = asks;
			await Promise.all([limits.refresh(ctx), limits.refresh(ctx)]);
			assert.equal(asks, before + 1, "one read for both");
			await until(limits.accounts, ([usual]) => usual?.problem === "missing", within("the problem", ctx));
			assert.equal(read(0)?.usage?.limits.length, 2);
			assert.equal(read(1)?.problem, null, "the work account is read by itself");
			next = { kind: "answer", answer: answer() };
			await limits.refresh(ctx);
			await until(limits.accounts, ([usual]) => usual?.problem === null, within("no problem", ctx));
		},
		context,
		{ principal: await owner(k, context) },
	);
});

it("refuses anyone but an owner", async () => {
	const principal = await k.person("Ann");
	await refused(k.host.root((ctx) => ctx.get(ClaudeLimits, {}), context, { principal }));
});
