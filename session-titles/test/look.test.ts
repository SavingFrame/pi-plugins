// The setting in a real browser, run only when asked: PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=<path>. Screenshots go to
// PI_ROAM_SHOTS (/tmp/pi-roam-shots).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	openPage,
	owner,
	SHOTS,
	TEST_MODEL_PROVIDER,
	targetPath,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { type SessionTitlesId, SessionTitlesKind } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();

it("shows the setting, and saves a picked model", { skip: BROWSER_SKIP }, async () => {
	const p = await openPage(
		{
			plugins: [copy.root, TEST_MODEL_PROVIDER],
			as: (server) => owner(server, context),
			viewport: DESKTOP,
			allowWarnings: "only the setting is looked at here",
		},
		context,
	);
	const { browser, server } = p;
	try {
		await mkdir(SHOTS, { recursive: true });
		const me = await owner(server, context);
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(server, { workspace: pi, by: me, name: "Cheap" }, context);
		const store = await thingsStore(server.host, context);
		let thing: SessionTitlesId | undefined;
		for (const row of await store.placesIn(pi, context))
			if ((await store.thing(row.thing, context))?.kind === SessionTitlesKind.name)
				thing = row.thing as SessionTitlesId;
		assert.ok(thing);
		await p.open(targetPath([pi], { kind: "thing", workspace: pi, thing }, { kind: "settings" }));
		await browser.wait(`document.body.innerText.includes("This model names a new session")`);
		await browser.screenshot(join(SHOTS, "titles-none.png"));
		const press = (what: string) =>
			`(() => { const all = [...document.querySelectorAll("button, [role=option], [role=menuitemradio]")]; const found = all.find((each) => ${what}); found?.click(); return found !== undefined; })()`;
		await browser.wait(press(`/^Model/.test(each.getAttribute("aria-label") ?? each.innerText)`));
		await browser.wait(`document.body.innerText.includes("Cheap")`);
		await browser.screenshot(join(SHOTS, "titles-list.png"));
		await browser.wait(press(`/faux-1/i.test(each.innerText)`));
		const read = () =>
			server.host.root(
				async (ctx) => (await ctx.get(SessionTitlesKind.contract, { workspace: pi, thing })).model!.value,
				context,
				{ principal: me },
			);
		for (let tries = 0; tries < 100 && (await read()) === null; tries++)
			await new Promise((resolve) => setTimeout(resolve, 50));
		assert.equal((await read())?.provider, provider);
		await browser.screenshot(join(SHOTS, "titles-picked.png"));
	} catch (error) {
		await browser.screenshot(join(SHOTS, "titles-failed.png"));
		throw error;
	} finally {
		await p.close(context);
	}
});
