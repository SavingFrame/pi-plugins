// One thing's versions on the server: its machines and the last check's result are stored with it, and one checker per
// thing, shared by everyone who has it open, checks when asked and when the machines change. Nothing here repeats a
// check: a schedule that calls `checkNow` does. Only a thing never checked yet is checked when it is first opened.
import {
	arr,
	bool,
	type Context,
	type Ctx,
	type EpochMs,
	epochNow,
	epochOf,
	type FacetHost,
	int,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Machine, MachineNames, type Release, type Service, VersionsId, VersionsKind } from "./contract.ts";
import type { Container, LocalImage } from "./docker.ts";
import { isNewer, isVersionTag, parseRef, projectOf, type Ref, versionOf } from "./images.ts";
import { serviceVersionsPlugin } from "./plugin.ts";
import type { Latest } from "./registry.ts";

/** Where the versions come from: a machine's containers, a tag's image and a project's release. */
export type VersionsSource = {
	readonly containers: (machine: string, signal: AbortSignal) => Promise<readonly Container[]>;
	readonly latest: (ref: Ref, image: LocalImage, signal: AbortSignal) => Promise<Latest>;
	readonly release: (project: string, signal: AbortSignal) => Promise<Release | undefined>;
};

const Names = serviceVersionsPlugin.thingValue(VersionsKind, "names", { version: 1, schema: MachineNames, empty: [] });

/** The last check: its machines, and when it ended (0: never), a failed one too. */
const Result = serviceVersionsPlugin.thingValue(VersionsKind, "result", {
	version: 1,
	schema: obj({ machines: arr(Machine), endedAt: int({ min: 0 }) }),
	empty: { machines: [], endedAt: 0 },
});

/** The one checker of a thing (see the file's head). */
const Checker = serviceVersionsPlugin.local("checker", {
	version: 1,
	params: { thing: VersionsId },
	members: { checking: bool(), check: method(), restart: method() },
});

/** Serves the kind on `host`, checking through `source`. */
export function serveVersions(host: FacetHost<PiRoamPrincipal>, source: VersionsSource): void {
	host.serve(Checker, ({ thing }, self) => {
		const names = Names.at(self, thing);
		const result = Result.at(self, thing);
		const checking = self.writable(false);
		const ended = new AbortController();
		let running: Promise<void> | undefined;
		/** Whether the machines changed under the running check. */
		let again = false;

		const report = (what: string, error: unknown, ctx: Context) => {
			if (!ended.signal.aborted) reportError(`service-versions: ${what}`, error, ctx);
		};
		/** Machine `name` checked now, or its services from before when it doesn't answer. */
		const checkMachine = async (name: string, ctx: Context): Promise<Machine> => {
			try {
				const containers = await source.containers(name, ended.signal);
				const services = await Promise.all(
					containers.map((container) =>
						checkService(container, source, ended.signal, (error) =>
							report(`${container.name} on ${name} could not be checked`, error, ctx),
						),
					),
				);
				return { name, services, checkedAt: epochNow(), failed: false };
			} catch (error) {
				report(`the containers of ${name} could not be read`, error, ctx);
				const before = result.value.value.machines.find((machine) => machine.name === name);
				return { name, services: before?.services ?? [], checkedAt: before?.checkedAt ?? null, failed: true };
			}
		};
		const checkAll = async (ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			checking.set(true);
			try {
				do {
					again = false;
					const machines = await Promise.all(names.value.value.map((name) => checkMachine(name, ctx)));
					if (ended.signal.aborted) return;
					await result.update(() => ({ machines, endedAt: epochNow() }), ctx);
				} while (again);
			} catch (error) {
				report("the result could not be kept", error, ctx);
			}
			if (ended.signal.aborted) return;
			checking.set(false);
		};
		const check = (ctx: Ctx<PiRoamPrincipal>): Promise<void> => {
			running ??= checkAll(ctx).finally(() => {
				running = undefined;
			});
			return running;
		};
		/** The object's own context: a check outlives the call that asked for it. */
		const live = Promise.withResolvers<Ctx<PiRoamPrincipal>>();
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			if (names.value.value.length > 0 && result.value.value.endedAt === 0) void check(ctx);
			await untilAborted(ctx).finally(() => ended.abort());
		});
		return {
			checking: self.derive([checking], ([value]) => value),
			check: async () => {
				await check(await live.promise);
				return null;
			},
			/** Checks the machines as they are now, without waiting for it. */
			restart: async () => {
				again = running !== undefined;
				void check(await live.promise);
				return null;
			},
		};
	});
	thingServer(host, VersionsKind, {
		values: [Names, Result],
		implement: ({ thing, self }) => {
			const names = Names.at(self, thing);
			const result = Result.at(self, thing);
			const checker = self.get(Checker, { thing });
			return {
				names: () => names.value,
				/** In the order they are named; one just added shows once it is checked. */
				machines: () =>
					self.derive([names.value, result.value], ([shown, { machines }]) =>
						shown.flatMap((name) => machines.find((machine) => machine.name === name) ?? []),
					),
				checking: () => checker.checking,
				checkNow: (ctx) => checker.check(ctx),
				setNames: async (args, ctx) => {
					await names.update(() => [...new Set(args.names)], ctx);
					return checker.restart(ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			if (input.names !== undefined) await Names.start(thing, [...new Set(input.names)], ctx);
		},
	});
}

/** `container` compared with what its tag gives and its project released; what can't be asked goes to `failed`. */
export async function checkService(
	container: Container,
	source: Pick<VersionsSource, "latest" | "release">,
	signal: AbortSignal,
	failed: (error: unknown) => void,
): Promise<Service> {
	const { name, ref: named, image } = container;
	const ref = parseRef(named);
	const project = projectOf(image?.config?.Labels);
	const running = {
		version: ref === undefined ? "" : versionOf(ref.repository, image?.config?.Labels, image?.config?.Env),
		builtAt: timeOf(image?.created),
	};
	const service: Service = {
		name,
		image: named.replace(/@.*$/, ""),
		tag: ref?.tag ?? "",
		running,
		status: "unknown",
		available: null,
		release: null,
		notes: project === undefined ? "" : `https://github.com/${project}/releases`,
	};
	if (ref?.pinned) return { ...service, status: "pinned" };
	if (ref === undefined || image === undefined) return service;
	try {
		const latest = await source.latest(ref, image, signal);
		if (latest.kind === "same") service.status = "current";
		else {
			service.status = "update";
			service.available = { version: latest.version, builtAt: timeOf(latest.created) };
		}
	} catch (error) {
		failed(error);
	}
	if (project !== undefined && isVersionTag(ref.tag)) {
		try {
			const release = await source.release(project, signal);
			const reached = service.available?.version || running.version;
			if (release !== undefined && isNewer(release.version, reached)) service.release = release;
		} catch (error) {
			failed(error);
		}
	}
	return service;
}

/** A build's time; none for what isn't one (reproducible builds say 1970 or year 1). */
function timeOf(created: string | undefined): EpochMs | null {
	const time = Date.parse(created ?? "");
	return time > 0 ? epochOf(time) : null;
}
