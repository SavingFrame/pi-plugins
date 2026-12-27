// The Personal project on the server: what one is made with, its calendar item and tools, and the first one, made once
// for the Pi's owner.
import {
	type Context,
	contribute,
	type FacetHost,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	callerOf,
	makeThing,
	makeWorkspace,
	OwnerAccess,
	Things,
	thingServer,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { gather, publish, readBriefing } from "./agent-briefing.ts";
import { eventDetail, findFree, listEvents, searchEvents } from "./agent-calendar.ts";
import { listMail, readMail } from "./agent-mail.ts";
import { RunToolsKind } from "./briefing-contract.ts";
import { makeRuns } from "./briefing-runs.ts";
import { BriefingStore } from "./briefing-store.ts";
import { CalendarPageKind, CalendarToolsKind, ChatPageKind, Personal } from "./contract.ts";
import { MailPageKind, MailToolsKind } from "./mail-contract.ts";
import { MailStore } from "./mail-store.ts";
import { MailSync } from "./mail-sync.ts";
import { messages } from "./messages.ts";
import { agendaPlugin } from "./plugin.ts";
import { AgendaStore } from "./store.ts";
import { AgendaSync } from "./sync.ts";

export function servePersonal(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, CalendarPageKind, { implement: () => ({}) });
	thingServer(host, MailPageKind, { implement: () => ({}) });
	thingServer(host, ChatPageKind, { implement: () => ({}) });
	thingServer(host, CalendarToolsKind, {
		implement: ({ self }) => {
			const sync = self.get(AgendaSync, {});
			return {
				list: (args, ctx) => listEvents(sync, args, ctx),
				search: (args, ctx) => searchEvents(sync, args, ctx),
				event: ({ event }, ctx) => eventDetail(sync, event, ctx),
				free: (args, ctx) => findFree(sync, args, ctx),
			};
		},
	});
	thingServer(host, MailToolsKind, {
		implement: ({ self }) => {
			const refs = refsOf(self);
			return {
				briefing: (_args, ctx) => readBriefing(refs, ctx),
				list: (args, ctx) => listMail(refs, args, ctx),
				open: ({ conversation }, ctx) => readMail(refs, conversation, ctx),
			};
		},
	});
	thingServer(host, RunToolsKind, {
		implement: ({ self }) => {
			const refs = refsOf(self);
			return {
				gather: (_args, ctx) => gather(refs, ctx),
				open: ({ conversation }, ctx) => readMail(refs, conversation, ctx),
				event: ({ event }, ctx) => eventDetail(refs.agenda, event, ctx),
				publish: (args, ctx) => publish(refs, args, ctx),
			};
		},
	});
	workspaceServer(host, Personal, {
		making: async ({ parent, by }, ctx) => {
			// Its tools read the owners' calendars, so nobody else makes one.
			const caller = callerOf(by);
			if (caller.kind !== "server") {
				const key = caller.kind === "person" ? callerKey({ ...caller, name: "" }) : undefined;
				const access = key === undefined ? undefined : await ctx.get(OwnerAccess, { callerKey: key });
				if (access?.owner.value !== true) {
					throw forbidden("agenda: owners only", { message: messages.message("ownerMakes") });
				}
			}
			const { model, shared, opensWith } = await nearestDefaults(parent, ctx);
			// No folder: each session gets a new empty one.
			const defaults = { model, location: null, shared, opensWith };
			return {
				// People with a role above don't see it, nor what is asked about the calendar in it.
				private: true,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{ kind: CalendarPageKind, name: "Calendar", input: {}, fixed: true },
					{ kind: MailPageKind, name: "Mail", input: {}, fixed: true },
					{ kind: ChatPageKind, name: "Chat", input: {}, fixed: true },
					{ kind: CalendarToolsKind, name: "Calendar tools", input: {}, fixed: true },
					{ kind: MailToolsKind, name: "Mail tools", input: {}, fixed: true },
				],
			};
		},
	});
	contribute(host, agendaPlugin.id("first-personal"), (self) => {
		// A pass that throws runs again after a while.
		self.onLive(async (ctx) => {
			const store = await ctx.get(AgendaStore, {});
			const things = await ctx.get(Things, {});
			const there = await store.made({ name: "personal" }, ctx);
			if (there !== null) {
				await addPages(store, things, there, ctx);
				return;
			}
			const person = await things.owner({}, ctx);
			const { workspace } = await makeWorkspace(
				things,
				Personal,
				{ workspace: await things.pi({}, ctx), name: "Personal", input: {}, by: { kind: "person", person } },
				ctx,
			);
			await store.setMade({ name: "personal", workspace }, ctx);
			for (const name of ADDED) await store.setMade({ name, workspace }, ctx);
			await makeRuns(workspace, ctx);
		});
		return {};
	});
}

const refsOf = (self: Pick<Self<PiRoamPrincipal>, "get">) => ({
	agenda: self.get(AgendaSync, {}),
	sync: self.get(MailSync, {}),
	store: self.get(MailStore, {}),
	briefings: self.get(BriefingStore, {}),
});

/** What was added to a Personal project over time, under the names their makes are noted by. */
const ADDED = ["mail", "mail-tools", "chat"] as const;

/** Gives the Personal project `workspace` what it was made too early for, each once. */
export async function addPages(
	store: Reference<typeof AgendaStore>,
	things: Reference<typeof Things>,
	workspace: WorkspaceId,
	ctx: Context,
): Promise<void> {
	const by = { kind: "person", person: await things.owner({}, ctx) } as const;
	const at = { workspace, input: {}, by };
	const makes = {
		mail: () => makeThing(things, MailPageKind, { ...at, name: "Mail", key: "mail" }, ctx),
		chat: () => makeThing(things, ChatPageKind, { ...at, name: "Chat", key: "chat" }, ctx),
		"mail-tools": () => makeThing(things, MailToolsKind, { ...at, name: "Mail tools", key: "mail-tools" }, ctx),
	};
	for (const name of ADDED) {
		if ((await store.made({ name }, ctx)) !== null) continue;
		try {
			await makes[name]();
		} catch (error) {
			// The project may be gone by now.
			if (!isChordError(error)) throw error;
		}
		await store.setMade({ name, workspace }, ctx);
	}
}
