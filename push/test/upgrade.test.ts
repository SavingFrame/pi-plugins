// The devices that version 0.1.0 kept, read by this one.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	EpochMs,
	epochNow,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	PersonId,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { delayOf } from "../device.ts";
import { pushPlugin } from "../plugin.ts";
import { DevicesV1, PushStore, serveStore } from "../store.ts";

it("keeps the devices of the version before delays, at 30 seconds", async () => {
	const OldStore = pushPlugin.local("store", { version: 1, params: {}, members: { fill: method(obj({})) } });
	const OldNotified = pushPlugin.table("notified", {
		version: 1,
		columns: { person: PersonId, at: EpochMs },
		key: ["person"],
	});
	const person = "p" as PersonId;
	const device = { endpoint: "https://web.push.apple.com/b", p256dh: "p", auth: "a", person, name: "Archie" };
	const old = defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const [devices, notified] = [self.table(DevicesV1), self.table(OldNotified)];
			return {
				fill: (_args, ctx) =>
					self.tx(async (tx) => {
						tx.put(devices, device);
						tx.put(notified, { person, at: epochNow() });
						return null;
					}, ctx),
			};
		});
	});
	const folder = await mkdtemp(join(tmpdir(), "archie-push-store-"));
	try {
		const path = join(folder, "store.db");
		await on(path, old, async (host) => {
			await (await host.get(OldStore, {}, context)).fill({}, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(PushStore, {}, context);
				const kept = await store.device({ endpoint: device.endpoint }, context);
				assert.deepEqual(kept, device);
				assert.equal(delayOf(device), 30);
				await store.setDelay({ endpoint: device.endpoint, delay: 60 }, context);
				assert.equal((await store.device({ endpoint: device.endpoint }, context))?.delay, 60);
			},
		);
	} finally {
		await rm(folder, { recursive: true });
	}
});

/** A host on the store file at `path` with `facet` loaded, for `work`; closed after it. */
async function on(
	path: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "push", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
