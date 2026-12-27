import assert from "node:assert/strict";
import { test } from "node:test";
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
// @ts-expect-error jsdom ships no types
import { JSDOM } from "jsdom";
import { PASTE_BOX_SCRIPT } from "../paste-box.ts";

async function submit(pasted: string, status: number, answer: unknown) {
	const posts: { path: string; body: string }[] = [];
	const { window } = new JSDOM("<!doctype html><body><div id=root></div></body>", {
		url: "https://pi.example/",
		runScripts: "outside-only",
	});
	window.fetch = async (path: string, init: { body: string }) => {
		posts.push({ path, body: init.body });
		return { ok: status === 200, status, json: async () => answer };
	};
	// jsdom has no navigation: the reload after a sign-in only logs there.
	window.eval(PASTE_BOX_SCRIPT);
	if (window.document.readyState === "loading")
		await new Promise((done) => window.document.addEventListener("DOMContentLoaded", done));
	const find = (id: string) => window.document.getElementById(id);
	find("sign-in-paste-link").value = pasted;
	find("sign-in-paste").dispatchEvent(new window.Event("submit", { cancelable: true }));
	await new Promise((done) => setTimeout(done, 10));
	return {
		posts,
		kept: window.localStorage.getItem(SIGN_IN_STORAGE),
		said: find("sign-in-paste-status").textContent as string,
	};
}

test("posts a link's token to this Pi, whatever the link's host, and keeps the sign-in", async () => {
	const { posts, kept } = await submit(" https://other.example/_pi-roam/sign-in/link/#p-1.s_ec ", 200, {
		token: "kept",
		open: "/",
	});
	assert.deepEqual(posts, [{ path: "/_pi-roam/sign-in/link/", body: '{"token":"p-1.s_ec"}' }]);
	assert.equal(kept, "kept");
});

test("a used link keeps nothing and says so", async () => {
	const { kept, said } = await submit("https://pi.example/_pi-roam/sign-in/owner/#abc", 403, {});
	assert.equal(kept, null);
	assert.match(said, /already used/);
});

test("a text that is no sign-in link posts nothing", async () => {
	const { posts, said } = await submit("https://pi.example/", 200, {});
	assert.equal(posts.length, 0);
	assert.match(said, /isn't a sign-in link/);
});
