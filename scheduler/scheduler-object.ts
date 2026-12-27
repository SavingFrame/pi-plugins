// The schedules for owners (`Scheduler`, the page) and for a session's own agents (`AgentScheduler`). An agent sets up
// and pauses; only an owner approves, resumes and runs. The agents of any session see every schedule.
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { EngineRegistry, liveEngine } from "./engine.ts";
import { AgentScheduler, Scheduler } from "./own.ts";
import { schedulerPlugin } from "./plugin.ts";
import { describeItem, scheduleOf } from "./proposal.ts";
import { SchedulesStore } from "./store.ts";

export function serveScheduler(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Scheduler,
		(_params, principal, _admitted, self) => {
			const store = self.get(SchedulesStore, {});
			const now = self.registry(EngineRegistry);
			/** Does `work`, then has the engine look at the clock again. */
			const then = async (work: Promise<unknown>): Promise<null> => {
				await work;
				if (now.value.kind === "live") now.value.engine.look();
				return null;
			};
			return {
				schedules: self.list("schedules", [[store.schedules.all, {}]]).value,
				runs: ({ schedule }, ctx) => store.runs({ schedule }, ctx),
				approve: ({ schedule }, ctx) => then(store.approve({ schedule, person: personOf(principal) }, ctx)),
				pause: ({ schedule }, ctx) => then(store.pause({ schedule, reason: "" }, ctx)),
				resume: ({ schedule }, ctx) => then(store.resume({ schedule }, ctx)),
				runNow: ({ schedule }) => then(liveEngine(now.value).runNow(schedule)),
				setNotify: (args, ctx) => store.setNotify(args, ctx),
				remove: ({ schedule }, ctx) => then(store.remove({ schedule }, ctx)),
				seen: ({ schedule }, ctx) => store.seen({ schedule }, ctx),
				askAgent: async ({ schedule, run }) => ({
					session: await liveEngine(now.value).askAgent(schedule, run, personOf(principal)),
				}),
			};
		},
		{ admit: admitOwner },
	);
	host.serve(
		AgentScheduler,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(SchedulesStore, {});
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const now = self.registry(EngineRegistry);
			const machines = { things, keep, scope: "" };
			return {
				propose: ({ schedule, proposal }, ctx) =>
					asServer(now.value, ctx, async (engine, root) => {
						const there = await store.get({ schedule }, root);
						if (there !== null) return there;
						const { replaces } = proposal;
						const replaced = replaces === undefined ? null : await store.get({ schedule: replaces }, root);
						if (replaces !== undefined && replaced === null) {
							throw invalid("args", "scheduler: there is no schedule with the id in `replaces`");
						}
						const notify = proposal.notify ?? replaced?.notify;
						const added = await store.add(
							await scheduleOf(schedule, { ...proposal, notify }, session, engine, machines, root),
							root,
						);
						engine.look();
						return added;
					}),
				list: () => liveEngine(now.value).all(),
				runs: ({ schedule }, ctx) => store.runs({ schedule }, ctx),
				item: (at, ctx) =>
					asServer(now.value, ctx, (engine, root) => describeItem(at, session, engine, things, root)),
				pause: ({ schedule }, ctx) => store.pause({ schedule, reason: "Paused by an agent." }, ctx),
				remove: async ({ schedule }, ctx) => {
					const row = await store.get({ schedule }, ctx);
					if (row !== null && row.from !== session) {
						throw forbidden(
							"scheduler: another session set this up: pause it, or a person removes it on the Scheduler page",
						);
					}
					return store.remove({ schedule }, ctx);
				},
			};
		},
		{ admit: admitOwnWorker },
	);
}

/** Runs `use` as the server: a session's worker may not hold what a proposal is checked against. */
function asServer<T>(
	now: Parameters<typeof liveEngine>[0],
	ctx: Ctx<PiRoamPrincipal>,
	use: (engine: ReturnType<typeof liveEngine>, root: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	const engine = liveEngine(now);
	return engine.host.root((root) => use(engine, root), ctx);
}

/** The owner calling: `admitOwner` lets nobody else in. */
function personOf(principal: PiRoamPrincipal): PersonId {
	if (principal.kind !== "person") throw forbidden(`${schedulerPlugin.name}: a person only`);
	return principal.person;
}

// One value each, so an unchanged admission re-admits nobody.
const HERE: Admission<Record<string, never>> = allow({});
const NOT_HERE: Admission<never> = deny("scheduler: not this session's own agents");

/** Lets in the session's own worker while the session is live. */
function admitOwnWorker(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	if (principal.kind !== "worker" || principal.session !== session) return constant(NOT_HERE);
	const answers = givesTo(self, session, { kind: "agent", session });
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? HERE : NOT_HERE));
}
