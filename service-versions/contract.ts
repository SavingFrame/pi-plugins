// The service versions kind (`archie.service-versions.versions`): a list of machines and what their Docker containers run
// against what is available. It lives in the project it is made in, and is seen there only. Read shows it; Check asks the
// machines again; Edit (people) names the machines. Only a person who is Admin of a place makes one or names machines:
// the server signs in to them as root. Data only: every facet imports it.
import {
	admin,
	arr,
	bool,
	EpochMs,
	type IdOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { serviceVersionsPlugin } from "./plugin.ts";

/** Its one view. */
export const VersionsView = serviceVersionsPlugin.view("versions");

/** A machine as `ssh` reaches it: a host name or an address. */
export const MACHINE_NAME = "^[A-Za-z0-9][A-Za-z0-9.-]*$";
export const MachineNames = arr(str({ max: 253, pattern: MACHINE_NAME }), { max: 50 });

/** An image as people tell it apart: the version it names (`""` when it names none) and when it was built. */
export const Build = obj({ version: str(), builtAt: union([EpochMs, nul()]) });
export type Build = Static<typeof Build>;

/** A release newer than anything the service's tag gives: `v4.0.1` for a service on the tag `v3`. */
export const Release = obj({ version: str(), url: str() });
export type Release = Static<typeof Release>;

/**
 * `current`: the registry's tag gives the image that runs. `update`: it gives another. `pinned`: the compose file names
 * one exact image, so its tag is not followed. `unknown`: the registry could not be asked.
 */
export const Status = oneOf("current", "update", "pinned", "unknown");
export type Status = Static<typeof Status>;

/** One running container. */
export const Service = obj({
	name: str(),
	/** The image and tag it was started with ("ghcr.io/immich-app/immich-server:v3"). */
	image: str(),
	tag: str(),
	running: Build,
	status: Status,
	/** What the tag gives now, for an `update`. */
	available: union([Build, nul()]),
	release: union([Release, nul()]),
	/** The page of its releases, `""` when its image doesn't say where it comes from. */
	notes: str(),
});
export type Service = Static<typeof Service>;

/** A machine's services as last read: a failed read keeps the ones before it (`failed`). */
export const Machine = obj({
	name: str(),
	services: arr(Service),
	checkedAt: union([EpochMs, nul()]),
	failed: bool(),
});
export type Machine = Static<typeof Machine>;

/** Whether there is something newer to move the service to. */
export function isBehind(service: Service): boolean {
	return service.status === "update" || service.release !== null;
}

/** Service versions: the machines it checks, what the last check found on each, and whether one runs now. */
export const VersionsKind = serviceVersionsPlugin.thing("versions", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	state: { names: MachineNames, machines: arr(Machine), checking: bool() },
	methods: {
		/** Checks every machine now; a check already running is joined. */
		checkNow: method(),
		/** Sets the machines, then checks them. */
		setNames: method(obj({ names: MachineNames })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["names", "machines", "checking"], atLeast: viewer },
		check: { label: messages.message("tickCheck"), gives: ["read", "checkNow"], atLeast: participant },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["check", "setNames"], atLeast: admin },
	},
	input: obj({ names: opt(MachineNames) }),
});
export type VersionsId = IdOf<typeof VersionsKind>;
export const VersionsId = str<VersionsId>();
