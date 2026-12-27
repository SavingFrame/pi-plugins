// The view and the title bar's count on page stand-ins: at the thing's own address, through the real page host.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Machine, type Service, VersionsKind, VersionsView } from "../contract.ts";
import versionsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const versions = ids.thing("v1", VersionsKind);

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

const service = (name: string, more: Partial<Service> = {}): Service => ({
	name,
	image: `ghcr.io/acme/${name}:v3`,
	tag: "v3",
	running: { version: "v3.4.1", builtAt: epochNow() },
	status: "current",
	available: null,
	release: null,
	notes: "",
	...more,
});
const machine = (services: Service[], failed = false): Machine => ({
	name: "immich",
	services,
	checkedAt: epochNow(),
	failed,
});

async function opened(ticks: string[], first: Machine[], address = `/w/${pi}/t/${versions}?view=${VersionsView}`) {
	const machines = standInValue<Machine[]>(first);
	const names = standInValue<string[]>(["immich"]);
	let checks = 0;
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: versions, kind: VersionsKind.name, name: "Services", ticks }],
			},
			serve: [
				standIn(VersionsKind, ({ self }) => ({
					names: () => names.watch(self),
					machines: () => machines.watch(self),
					checking: () => self.derive([], () => false),
					checkNow: async () => {
						checks++;
						return null;
					},
					setNames: async (args) => {
						names.set(args.names);
						return null;
					},
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "archie.service-versions", facet: versionsWeb }],
			address,
		},
		context,
	);
	page.render(<Page />);
	return { page, machines, names, checks: () => checks };
}

const rows = () => [...document.querySelectorAll("[data-service]")];

it("shows what is newer first, checks again, and says when a machine doesn't answer", async () => {
	const behind = service("server", {
		status: "update",
		available: { version: "v3.4.3", builtAt: null },
		release: { version: "v4.0.1", url: "https://example.com/v4.0.1" },
	});
	const { page, machines, checks } = await opened(["read", "check"], [machine([service("cache"), behind])]);
	await page.screen.findByText("1 of 2 services have something newer");
	assert.deepEqual(
		rows().map((row) => row.getAttribute("data-service")),
		["server", "cache"],
	);
	assert.match(rows()[0]?.textContent ?? "", /v3\.4\.3.*v4\.0\.1.*Not reached by the tag v3.*Update.*New release/);
	assert.match(rows()[1]?.textContent ?? "", /Up to date/);
	await page.user.click(page.screen.getByRole("button", { name: "Check now" }));
	await waitFor(() => assert.equal(checks(), 1));
	machines.set([machine([service("cache")], true)]);
	await page.screen.findByText(/couldn't be read over SSH/);
	assert.equal(rows().length, 1);
	assert.deepEqual(page.errors, []);
});

it("offers no check to a reader", async () => {
	const { page } = await opened(["read"], [machine([service("cache")])]);
	await page.screen.findByText("Up to date");
	assert.equal(page.screen.queryByRole("button", { name: "Check now" }), null);
});

it("lets an Admin name the machines in Settings, refusing what is no host name", async () => {
	const { page, names } = await opened(["read", "check", "edit"], [], `/w/${pi}/t/${versions}/settings`);
	const field = await page.screen.findByRole("textbox", { name: "Machines" });
	await page.user.type(field, "\n-bad");
	await page.screen.findByText("“-bad” is not a host name or address");
	await page.user.type(field, "{Backspace}{Backspace}{Backspace}{Backspace}media2");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await waitFor(() => assert.deepEqual(names.value, ["immich", "media2"]));
	assert.deepEqual(page.errors, []);
});
