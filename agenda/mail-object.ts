// The mail for the page: owners only. Lists and conversations are calls; a message's HTML and an attachment are routes
// under addresses signed for one request, which let in only who may hold the mail.
import {
	type Ctx,
	contribute,
	type FacetHost,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { Mail } from "./mail-contract.ts";
import { framePage } from "./mail-frame.ts";
import { MailStore } from "./mail-store.ts";
import { MailSync } from "./mail-sync.ts";
import { agendaPlugin } from "./plugin.ts";

const FRAME = agendaPlugin.route("mail");
const DOWNLOAD = agendaPlugin.route("attachment");

export function serveMail(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Mail,
		(_params, _principal, _admitted, self) => {
			const sync = self.get(MailSync, {});
			const store = self.get(MailStore, {});
			return {
				boxes: sync.boxes,
				syncing: sync.syncing,
				revision: sync.revision,
				threads: (args, ctx) => sync.threads(args, ctx),
				search: (args, ctx) => sync.search(args, ctx),
				thread: (args, ctx) => sync.thread(args, ctx),
				setAgents: async (args, ctx) => {
					await store.setAgents(args, ctx);
					return sync.changed(ctx);
				},
				setUnread: (args, ctx) => sync.setUnread(args, ctx),
				frame: ({ account, message, images }, ctx) =>
					signed(`${FRAME}/${account}/${message}/${images ? "images" : "plain"}`, ctx),
				download: ({ account, message, part }, ctx) => signed(`${DOWNLOAD}/${account}/${message}/${part}`, ctx),
				sync: (ctx) => sync.sync(ctx),
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, agendaPlugin.id("mail-routes"), (self) => {
		const sync = self.get(MailSync, {});
		self.contribute(Http, {
			csp: { "frame-src": ["'self'"] },
			routes: {
				[`GET ${FRAME}/:account/:message/:how`]: {
					handler: (request, ctx) =>
						forOwner(ctx, async () => {
							const { account = "", message = "", how } = request.params;
							const html = await sync.html({ account, message }, ctx);
							return { kind: "html", ...framePage(html, how === "images", request.framer) };
						}),
				},
				[`GET ${DOWNLOAD}/:account/:message/:part`]: {
					handler: (request, ctx) => forOwner(ctx, () => attachment(request, sync, ctx)),
				},
			},
		});
	});
}

async function attachment(
	{ params }: HttpRequest,
	sync: { attachment: (args: { account: string; message: string; part: string }, ctx: Ctx) => Promise<File> },
	ctx: Ctx,
): Promise<HttpResponse> {
	const { account = "", message = "", part = "" } = params;
	const { name, data } = await sync.attachment({ account, message, part }, ctx);
	const bytes = Buffer.from(data, "base64url");
	return {
		kind: "bytes",
		// Always saved, never shown on Pi's origin, whatever the sender calls it.
		mime: "application/octet-stream",
		size: bytes.length,
		download: name,
		read: async (offset, length) => bytes.subarray(offset, offset + length),
	};
}
type File = { readonly name: string; readonly data: string };

/** `answer`, for a request signed in as an owner: whoever may hold `Mail`. */
async function forOwner(ctx: Ctx, answer: () => Promise<HttpResponse>): Promise<HttpResponse> {
	try {
		(await ctx.get(Mail, {})).release();
		return await answer();
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return { kind: "error", status: 403 };
		if (isChordError(error) && error.code === "invalid") return { kind: "error", status: 404 };
		throw error;
	}
}

/** `path` signed in as the caller's own sign-in, for one request. */
async function signed(path: string, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	const { principal } = ctx;
	if (principal?.kind !== "person" || principal.signIn === undefined) {
		throw forbidden("agenda: opening mail needs a person's sign-in");
	}
	return (await (await ctx.get(SignIns, {})).urlToken({ signIn: principal.signIn, path }, ctx)).url;
}
