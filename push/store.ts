// The devices, this Pi's key pair and up to when each person was notified. It checks no caller.
import {
	arr,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SignInId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { pushPlugin } from "./plugin.ts";
import { generateKeys } from "./vapid.ts";

/** A subscription with whose it is, and the sign-in it was made in: it ends with it. */
const DEVICE = { endpoint: str(), p256dh: str(), auth: str(), person: PersonId, name: str(), signIn: opt(SignInId) };
/** `delay`: the seconds an answer may stay unread before it hears of it. `notifiedAt`: the newest answer it heard of. */
const HEARS = { delay: opt(int()), notifiedAt: opt(EpochMs) };
export const Device = obj({ ...DEVICE, ...HEARS });
export type Device = Static<typeof Device>;

const Keys = obj({ publicKey: str(), privateKey: str() });

export const PushStore = pushPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		keys: method(obj({}), Keys),
		devices: method(obj({}), arr(Device)),
		device: method(obj({ endpoint: str() }), union([Device, nul()])),
		/** Keeps a device; one the same person had keeps its delay and what it heard of. */
		put: method(Device),
		setDelay: method(obj({ endpoint: str(), delay: int() })),
		remove: method(obj({ endpoint: str() })),
		notified: method(obj({ endpoint: str(), at: EpochMs })),
		rows: queries(Device, { ofPerson: obj({ person: PersonId }) }),
	},
});

export const DevicesV1 = pushPlugin.table("devices", { version: 1, columns: DEVICE, key: ["endpoint"] });
const Devices = evolveTable(DevicesV1, (t) =>
	t.add("delay", HEARS.delay).add("notifiedAt", HEARS.notifiedAt).index("by_person", ["person", "endpoint"]),
);
const KeyPairs = pushPlugin.table("keys", {
	version: 1,
	columns: { id: str(), publicKey: str(), privateKey: str() },
	key: ["id"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PushStore, (_params, self) => {
		const devices = self.table(Devices);
		const keyPairs = self.table(KeyPairs);
		return {
			keys: (_args, ctx) =>
				self.tx(async (tx) => {
					const there = await tx.get(keyPairs, { id: "vapid" });
					const { publicKey, privateKey } = there ?? generateKeys();
					if (there === undefined) tx.put(keyPairs, { id: "vapid", publicKey, privateKey });
					return { publicKey, privateKey };
				}, ctx),
			devices: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: Device[] = [];
					for await (const row of tx.rows(devices, query(Devices))) found.push(row);
					return found;
				}, ctx),
			device: ({ endpoint }, ctx) => self.tx(async (tx) => (await tx.get(devices, { endpoint })) ?? null, ctx),
			put: (device, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(devices, { endpoint: device.endpoint });
					const kept = before?.person === device.person ? before : undefined;
					tx.put(devices, {
						...device,
						delay: kept?.delay ?? device.delay,
						// A new device hears of what comes from now on.
						notifiedAt: kept?.notifiedAt ?? device.notifiedAt ?? epochNow(),
					});
					return null;
				}, ctx),
			setDelay: ({ endpoint, delay }, ctx) =>
				self.tx(async (tx) => {
					const device = await tx.get(devices, { endpoint });
					if (device !== undefined) tx.put(devices, { ...device, delay });
					return null;
				}, ctx),
			remove: ({ endpoint }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(devices, (t) => eq(t.endpoint, endpoint));
					return null;
				}, ctx),
			notified: ({ endpoint, at }, ctx) =>
				self.tx(async (tx) => {
					const device = await tx.get(devices, { endpoint });
					if (device !== undefined && at > (device.notifiedAt ?? 0))
						tx.put(devices, { ...device, notifiedAt: at });
					return null;
				}, ctx),
			rows: self.queries(
				devices,
				{ map: (row) => row },
				{
					ofPerson: ({ person }: { person: PersonId }) =>
						query(Devices)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.endpoint, "asc"),
				},
			),
		};
	});
}
