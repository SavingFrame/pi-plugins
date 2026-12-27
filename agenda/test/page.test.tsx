// The page on stand-ins: setting up, the events in each view, an event's sheet, an account to sign in again.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny, epochOf } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Briefings } from "../briefing-contract.ts";
import { CalendarPage } from "../calendar-page.tsx";
import { type Account, Agenda, type CalendarEvent } from "../contract.ts";
import { Dashboard } from "../dashboard.tsx";
import { dayAt } from "../days.ts";
import { Mail, type Thread } from "../mail-contract.ts";
import { MailPage } from "../mail-page.tsx";
import agendaWeb from "../web.tsx";

let page: PageStandIns | undefined;
beforeEach(() => localStorage.clear());
afterEach(() => page?.close(context));

const noon = dayAt(Date.now()) + 12 * 3_600_000;
const ann: Account = {
	account: "ann",
	email: "ann@example.com",
	color: 2,
	syncedAt: epochOf(noon),
	problem: null,
	agents: false,
};
const event: CalendarEvent = {
	account: "ann",
	calendar: "main",
	event: "1",
	title: "Design review",
	allDay: false,
	start: epochOf(noon),
	end: epochOf(noon + 3_600_000),
	location: "Room 4",
	description: "<b>Bring</b> notes",
	link: "https://calendar.google.com/1",
	call: "https://meet.google.com/abc",
	answer: "yes",
	tentative: false,
	repeats: true,
	busy: true,
	guests: [{ email: "bob@example.com", name: "Bob", answer: "maybe" }],
};

const thread: Thread = {
	account: "ann",
	thread: "offer",
	at: event.start,
	subject: "Offer",
	snippet: "Here it is",
	people: ["Eva", ""],
	count: 2,
	unread: true,
	inbox: true,
	tags: ["Bills"],
};
const message = {
	message: "m1",
	at: event.start,
	from: { name: "Eva", email: "eva@example.org" },
	to: [{ name: "", email: "ann@example.com" }],
	cc: [],
	unread: true,
	text: "",
	cut: false,
	html: true,
	remote: true,
	attachments: [],
};
const mailCalls: unknown[] = [];
const mailNoted = (name: string) => async (args: unknown) => {
	mailCalls.push([name, args]);
	return null;
};
const mailStandIn: StandIn = {
	serve: (host) =>
		host.serve(
			Mail,
			(_params, _principal, _admitted, self) => ({
				boxes: self.derive([], () => [
					{ account: "ann", syncedAt: event.start, problem: null, unread: 1, agents: false, write: true },
				]),
				syncing: self.derive([], () => false),
				revision: self.derive([], () => 1),
				threads: async () => ({ threads: [thread], more: false }),
				setUnread: mailNoted("setUnread"),
				setAgents: mailNoted("setAgents"),
				search: async () => ({ threads: [], partial: false }),
				thread: async () => ({
					subject: "Offer",
					messages: [message, { ...message, message: "m2", html: false, remote: false, text: "<b>As text</b>" }],
					earlier: 0,
					unread: ["m1"],
				}),
				frame: async ({ images }) => (images ? "about:blank#images" : "about:blank#plain"),
				download: async () => "about:blank",
				sync: async () => null,
			}),
			{ admit: () => constant(allow({})) },
		),
};

const briefingStandIn: StandIn = {
	serve: (host) =>
		host.serve(
			Briefings,
			(_params, _principal, _admitted, self) => ({
				checked: self.derive([], () => null),
				revision: self.derive([], () => 1),
				now: async () => ({
					at: epochOf(Date.now()),
					headline: "One call at noon, free after that.",
					lines: [
						{
							line: "a",
							section: "new" as const,
							title: "Eva sent the offer",
							text: "She starts in March.",
							when: null,
							thread,
							event: null,
						},
						{
							line: "b",
							section: "soon" as const,
							title: "The review is near",
							text: "",
							when: epochOf(dayAt(Date.now(), 1)),
							thread: null,
							event: on,
						},
					],
					others: [{ ...thread, thread: "news", subject: "Newsletter" }],
				}),
				write: async () => ({ at: event.start, result: "started" as const, problem: false }),
				dismiss: mailNoted("dismiss"),
				settings: async () => ({ rules: "Be kind." }),
				setSettings: mailNoted("setSettings"),
			}),
			{ admit: () => constant(allow({})) },
		),
};
const { account, calendar, event: id, start, end } = event;
const on = { account, calendar, event: id, id: "x", start, end };

async function opened({ owner = true, client = "id", first = [ann] as Account[], view = <CalendarPage /> } = {}) {
	const accounts = standInValue<Account[]>(first);
	const calls: unknown[] = [];
	const noted = (name: string) => async (args: unknown) => {
		calls.push([name, args]);
		return null;
	};
	const serve: StandIn = {
		serve: (host) =>
			host.serve(
				Agenda,
				(_params, _principal, _admitted, self) => ({
					client: self.derive([], () => client),
					accounts: accounts.watch(self),
					calendars: self.derive([], () => [
						{ account: "ann", calendar: "main", name: "Work", primary: true, shown: true },
					]),
					connecting: self.derive([], () => null),
					syncing: self.derive([], () => false),
					revision: self.derive([], () => 1),
					events: async () => ({ events: [event], partial: false }),
					redirect: async () => "https://pi.example/x/pi.auth/callback",
					setClient: noted("setClient"),
					connect: async () => "https://accounts.google.com/",
					cancelConnect: async () => null,
					setColor: noted("setColor"),
					setAgents: noted("setAgents"),
					setShown: noted("setShown"),
					remove: noted("remove"),
					sync: async () => null,
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("archie"), name: "Archie", owner },
			serve: [serve, mailStandIn, briefingStandIn],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "archie.agenda", facet: agendaWeb }],
		},
		context,
	);
	page.render(view);
	return { page, accounts, calls };
}

it("asks for the OAuth client first, showing the redirect address, then for an account", async () => {
	const { page, calls } = await opened({ client: "", first: [] });
	await page.screen.findByText("https://pi.example/x/pi.auth/callback");
	await page.user.type(page.screen.getByLabelText("Client ID"), " my-id ");
	await page.user.type(page.screen.getByLabelText("Client secret"), "my-secret");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.deepEqual(calls, [["setClient", { id: "my-id", secret: "my-secret" }]]));
	assert.deepEqual(page.errors, []);
});

it("draws the events in every view and opens one, its description as text", async () => {
	const { page } = await opened();
	await page.screen.findByRole("button", { name: /Design review/ });
	for (const view of ["Week", "List", "Month"]) {
		await page.user.click(page.screen.getByRole("button", { name: view }));
		const drawn = await page.screen.findByRole("button", { name: /Design review/ });
		assert.equal(drawn.getAttribute("data-color"), "2");
	}
	await page.user.click(page.screen.getByRole("button", { name: /Design review/ }));
	await page.screen.findByText("Room 4");
	await page.screen.findByText("<b>Bring</b> notes");
	assert.equal(page.screen.getByText("Join video call").getAttribute("href"), "https://meet.google.com/abc");
	assert.deepEqual(page.errors, []);
});

it("says which account needs to sign in again", async () => {
	const { page, accounts } = await opened();
	await page.screen.findByRole("button", { name: /Design review/ });
	accounts.set([{ ...ann, problem: "sign-in" }]);
	await page.screen.findByText("ann@example.com needs to sign in again.");
	await page.screen.findByRole("button", { name: "Sign in again" });
	assert.deepEqual(page.errors, []);
});

it("tells anyone but an owner that only owners see it", async () => {
	const { page } = await opened({ owner: false });
	await page.screen.findByText("Only an owner of this Pi can see its calendar.");
});

it("opens an account to agents only when its switch is pressed", async () => {
	const { page, calls } = await opened();
	await page.user.click(await page.screen.findByRole("button", { name: "Accounts" }));
	await page.user.click(await page.screen.findByRole("switch", { name: /Agent access to calendars/ }));
	await waitFor(() => assert.deepEqual(calls, [["setAgents", { account: "ann", on: true }]]));
	assert.deepEqual(page.errors, []);
});

it("opens mail in a sandboxed frame, its web pictures only once asked for", async () => {
	const { page } = await opened({ view: <MailPage /> });
	await page.user.click(await page.screen.findByRole("button", { name: /Offer/ }));
	await page.screen.findByText("<b>As text</b>");
	const frame = await page.screen.findByTitle("Eva");
	assert.doesNotMatch(frame.getAttribute("sandbox") ?? "allow-same-origin", /allow-same-origin/);
	assert.equal(frame.getAttribute("src"), "about:blank#plain");
	await page.user.click(page.screen.getByRole("button", { name: "Show pictures" }));
	await waitFor(() => assert.equal(page.screen.getByTitle("Eva").getAttribute("src"), "about:blank#images"));
	assert.deepEqual(page.errors, []);
});

it("marks a conversation as read once opened, and as unread by hand", async () => {
	const { page } = await opened({ view: <MailPage /> });
	mailCalls.length = 0;
	await page.user.click(await page.screen.findByRole("button", { name: /Offer/ }));
	const read = { account: "ann", messages: ["m1"], unread: false };
	await waitFor(() => assert.deepEqual(mailCalls, [["setUnread", read]]));
	await page.user.click(page.screen.getByRole("button", { name: "Mark as unread" }));
	await waitFor(() => assert.deepEqual(mailCalls.at(-1), ["setUnread", { ...read, messages: ["m2"], unread: true }]));
	// It closes, and is not read again by that.
	await waitFor(() => assert.equal(page.screen.queryByRole("button", { name: "Mark as unread" }), null));
	assert.equal(mailCalls.length, 2);
	assert.deepEqual(page.errors, []);
});

const held = { data: { children: { rows: [] } } } as unknown as Parameters<typeof Dashboard>[0]["held"];
const view = <Dashboard held={held} route={undefined as never} workspace={ids.workspace("personal")} />;

it("tells the briefing in cards and dates, opens what a line came from, and drops a line for good", async () => {
	const { page } = await opened({ view });
	mailCalls.length = 0;
	await page.screen.findByText("One call at noon, free after that.");
	assert.equal(page.screen.queryByRole("button", { name: /Newsletter/ }), null);
	await page.user.click(page.screen.getByRole("button", { name: "1 other mail" }));
	await page.screen.findByRole("button", { name: /Newsletter/ });
	await page.user.click(page.screen.getByRole("button", { name: "Don't mention again: Eva sent the offer" }));
	await waitFor(() => assert.deepEqual(mailCalls, [["dismiss", { line: "a" }]]));
	const soon = page.screen.getByRole("button", { name: /The review is near/ });
	assert.match(soon.textContent ?? "", /^Tomorrow/);
	await page.user.click(soon);
	await page.screen.findByText("Room 4");
	assert.deepEqual(page.errors, []);
});
