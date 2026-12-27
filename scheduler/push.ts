// A run's result as a push notification, through the Notifications item of the Push notifications plugin. That plugin
// is found by its kind's name: without it, nothing is sent.
import type { Ctx, Host, KindName, PersonId, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SchedulerApp } from "./contract.ts";
import { contractOf, type Kinds, withItem } from "./plugin-run.ts";

const NOTIFICATIONS = "archie.push.notifications" as KindName;

/** The Scheduler page's address. */
export const SCHEDULER_PATH = `/?app=${encodeURIComponent(SchedulerApp)}`;

/** Sends to the devices of `person`, as them. */
export async function push(
	host: Host<PiRoamPrincipal>,
	kinds: Kinds,
	person: PersonId,
	notice: { readonly title: string; readonly body: string; readonly path: string },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	const served = contractOf(kinds, NOTIFICATIONS);
	if (served === undefined) return;
	const one = await ctx.get(OneThing, { kind: NOTIFICATIONS });
	const thing = one.thing.value;
	one.release();
	const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
	await withItem(
		host,
		served.contract,
		{ workspace, thing },
		{ kind: "person", person, name: "" },
		async (item, as) => {
			const { send } = item;
			if (typeof send !== "function") throw new Error("the Notifications item can't send for this person");
			await send.call(item, notice, as);
		},
		ctx,
	);
}
