// The settings and the service worker in a real browser, run only when asked: PI_ROAM_BROWSER_TESTS=1
// CHROMIUM_BIN=<path>. Screenshots go to PI_ROAM_SHOTS (/tmp/pi-roam-shots).
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, openPage, owner, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { WORKER_SCOPE } from "../own.ts";
import { PushStore } from "../store.ts";
import { pluginCopy } from "./plugin-copy.ts";

const copy = pluginCopy();
const registration = `navigator.serviceWorker.getRegistration("${WORKER_SCOPE}")`;

it("offers notifications, and its worker shows a push beside Pi's own", { skip: BROWSER_SKIP }, async () => {
	const p = await openPage(
		{
			plugins: [copy.root],
			as: (server) => owner(server, context),
			viewport: PHONE,
			serviceWorker: "the push worker is what is looked at",
			allowWarnings: "only the notifications are looked at here",
		},
		context,
	);
	const { browser, origin } = p;
	try {
		await mkdir(SHOTS, { recursive: true });
		await browser.call("Browser.grantPermissions", {
			origin,
			permissions: ["notifications"],
			browserContextId: browser.context,
		});
		await p.open("/?modal=pi.chrome.me/notifications");
		await browser.wait(`document.querySelector("[data-push-state=off]") !== null`);
		await browser.screenshot(join(SHOTS, "push-off.png"));
		const me = await owner(p.server, context);
		for (const [endpoint, delay] of [
			["https://push.helium.computer/wpush/v2/a", 0],
			["https://web.push.apple.com/b", 30],
		] as const)
			await p.server.host.root(
				async (ctx) =>
					(await ctx.get(PushStore, {})).put(
						{ endpoint, p256dh: "p", auth: "a", person: me.person, name: me.name, delay },
						ctx,
					),
				context,
			);
		await browser.wait(`document.querySelectorAll("[data-push-device]").length === 2`);
		await browser.screenshot(join(SHOTS, "push-devices.png"));
		const scopes = await browser.evaluate<string[]>(
			"navigator.serviceWorker.getRegistrations().then((all) => all.map(({ scope }) => new URL(scope).pathname).sort())",
		);
		assert.deepEqual(scopes, ["/", WORKER_SCOPE]);
		await browser.call("ServiceWorker.enable", {});
		const data = JSON.stringify({ title: "A session", body: "Done.", path: "/at/w/x" });
		// The browser numbers its registrations: Pi's own worker ignores a push, ours shows it.
		for (let id = 0; id < 4; id++)
			await browser
				.call("ServiceWorker.deliverPushMessage", { origin, registrationId: String(id), data })
				.catch(() => {});
		const read = `${registration}.then((r) => r.getNotifications()).then((all) => all.map((n) => ({ title: n.title, body: n.body, data: n.data })))`;
		let shown: unknown[] = [];
		for (let tries = 0; tries < 50 && shown.length === 0; tries++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
			shown = await browser.evaluate(read);
		}
		assert.deepEqual(shown, [{ title: "A session", body: "Done.", data: { path: "/at/w/x" } }]);
	} finally {
		await p.close(context);
	}
});
