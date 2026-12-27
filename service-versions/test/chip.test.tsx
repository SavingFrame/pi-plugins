// The title bar's count: in the project that has service versions, and nowhere else.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, epochNow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { Components, componentOf, navigate } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { type Service, VersionsKind } from "../contract.ts";
import versionsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const lab = ids.workspace("lab");
const other = ids.workspace("other");
const versions = ids.thing("v1", VersionsKind);
const project = ids.kind("pi.coding.project");

/** The title bar, played by the test: an item shows where it is declared. */
const bar = defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(TitleBarItem, ({ children }) => <div data-bar="">{children}</div>)]);
});

const behind: Service = {
	name: "server",
	image: "ghcr.io/acme/server:latest",
	tag: "latest",
	running: { version: "1.0.0", builtAt: null },
	status: "update",
	available: { version: "2.0.0", builtAt: null },
	release: null,
	notes: "",
};

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

it("counts in its project only", async () => {
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				children: [
					{
						workspace: lab,
						kind: project,
						name: "Home lab",
						things: [{ thing: versions, kind: VersionsKind.name, name: "Services", ticks: ["read"] }],
					},
					{ workspace: other, kind: project, name: "Other" },
				],
			},
			serve: [
				standIn(VersionsKind, ({ self }) => ({
					names: () => self.derive([], () => ["immich"]),
					machines: () =>
						self.derive([], () => [{ name: "immich", services: [behind], checkedAt: epochNow(), failed: false }]),
					checking: () => self.derive([], () => false),
					checkNow: async () => null,
					setNames: async () => null,
				})),
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [
				{ name: "archie.service-versions", facet: versionsWeb },
				{ name: "test.bar", facet: bar },
			],
			address: `/w/${lab}`,
		},
		context,
	);
	page.render(null); // the page holds the count itself
	await page.screen.findByRole("button", { name: "Service versions: 1 update" });
	for (const elsewhere of [`/w/${other}`, `/w/${pi}`, "/"]) {
		navigate(elsewhere);
		await waitFor(() => assert.ok(document.querySelector("[data-bar]") === null, elsewhere));
	}
	navigate(`/w/${lab}`);
	await page.screen.findByRole("button", { name: "Service versions: 1 update" });
	assert.deepEqual(page.errors, []);
});
