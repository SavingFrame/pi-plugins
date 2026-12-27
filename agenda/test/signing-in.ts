// What the server tests share: the plugin's sync held as the server, and signing in through Pi's own callback.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, type Reference, until } from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AgendaSync } from "../sync.ts";

/** Waits for Pi's vault: a secret kept before it is there is refused. */
export async function vaultReady(t: TestServer): Promise<void> {
	await t.host.root(async (ctx) => {
		const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
		await until(vault.thing, (id) => id !== "", within("the vault", ctx));
	}, context);
}

/** Runs `use` with the sync, as the server. */
export function withSync<T>(t: TestServer, use: (sync: Reference<typeof AgendaSync>) => Promise<T>): Promise<T> {
	return t.host.root(async (ctx) => use(await ctx.get(AgendaSync, {})), context);
}

export async function eventually(what: string, check: () => Promise<boolean>): Promise<void> {
	const deadline = Date.now() + 20_000;
	while (!(await check())) {
		if (Date.now() > deadline) assert.fail(`not in time: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}

/** Signs `who` in, setting the client first where there is none: the browser follows Google's page back to Pi. */
export async function signIn(t: TestServer, who: string, browse: typeof fetch): Promise<number> {
	const page = await withSync(t, async (sync) => {
		if (sync.now.value.client === "") await sync.setClient({ id: "client", secret: "secret" }, context);
		return sync.connect({ email: "", origin: `http://127.0.0.1:${t.port}` }, context);
	});
	const asked = new URL(page).searchParams;
	assert.equal(asked.get("code_challenge_method"), "S256");
	const back = new URL(asked.get("redirect_uri") ?? "");
	back.search = new URLSearchParams({ code: who, state: asked.get("state") ?? "" }).toString();
	const { status } = await browse(back);
	await eventually("the sign-in ends", () =>
		withSync(t, async ({ connecting }) => connecting.value?.state !== "waiting"),
	);
	return status;
}
