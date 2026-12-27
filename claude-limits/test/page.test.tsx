// The page and the title bar's meter on page stand-ins: the limits for an owner, their levels, a failed read's reason
// beside the old numbers, Refresh; nothing for anyone else.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, deny, epochNow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { type Account, ClaudeLimits, type Usage } from "../contract.ts";
import { LimitsPage } from "../limits-page.tsx";
import { usageOf } from "../usage.ts";
import limitsWeb from "../web.tsx";
import { answer } from "./answer.ts";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

function usage(sessionPercent: number): Usage {
	const five_hour = { utilization: sessionPercent, resets_at: new Date(Date.now() + 90 * 60_000).toISOString() };
	const read = usageOf(answer({ five_hour }), epochNow());
	assert.ok(typeof read !== "string");
	return read;
}

const personal = (usage: Usage, problem: Account["problem"] = null): Account => ({
	id: ".claude",
	name: "",
	usage,
	problem,
});
const work: Account = { id: ".claude-work", name: "work", usage: null, problem: "signed-out" };

async function opened(owner: boolean, first: Account[]) {
	const accounts = standInValue<Account[]>(first);
	let refreshed = 0;
	const serve: StandIn = {
		serve: (host) =>
			host.serve(
				ClaudeLimits,
				(_params, _principal, _admitted, self) => ({
					accounts: accounts.watch(self),
					reading: self.derive([], () => false),
					refresh: async () => {
						refreshed++;
						return null;
					},
				}),
				{ admit: () => constant(owner ? allow({}) : deny("owners only")) },
			),
	};
	page = await pageStandIns(
		{
			as: { person: ids.person("archie"), name: "Archie", owner },
			serve: [serve],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "archie.claude-limits", facet: limitsWeb }],
		},
		context,
	);
	page.render(<LimitsPage />);
	return { page, accounts, refreshed: () => refreshed };
}

const session = () => document.querySelector('[data-claude-limit="session"]');

it("shows each limit, turns to a warning live, and refreshes", async () => {
	const { page, accounts, refreshed } = await opened(true, [personal(usage(42))]);
	await page.screen.findByText("5-hour limit");
	await page.screen.findByText("42%");
	assert.match(session()?.textContent ?? "", /Resets in 1h (29|30)m/);
	assert.equal(session()?.getAttribute("data-level"), "fine");
	assert.equal(page.screen.queryByText("Personal"), null, "one account needs no name");
	accounts.set([personal(usage(93))]);
	await waitFor(() => assert.equal(session()?.getAttribute("data-level"), "critical"));
	accounts.set([personal(usage(93), "failed")]);
	await waitFor(() => assert.ok(document.querySelector('[data-claude-limits-problem="failed"]') !== null));
	await page.screen.findByText("93%");
	await page.user.click(page.screen.getByRole("button", { name: "Refresh" }));
	await waitFor(() => assert.equal(refreshed(), 1));
	assert.deepEqual(page.errors, []);
});

it("shows several accounts apart, one without a sign-in saying so", async () => {
	const { page } = await opened(true, [personal(usage(42)), work]);
	await page.screen.findByRole("heading", { name: "Personal" });
	await page.screen.findByRole("heading", { name: "Work" });
	const atWork = document.querySelector('[data-claude-account=".claude-work"]');
	assert.match(atWork?.textContent ?? "", /isn't signed in/);
	assert.equal(atWork?.querySelector("[data-claude-limit]"), null);
	assert.deepEqual(page.errors, []);
});

it("tells anyone but an owner that only owners see it", async () => {
	const { page } = await opened(false, [personal(usage(42))]);
	await page.screen.findByText("Only an owner of this Pi can see its Claude limits.");
	assert.equal(session(), null);
});
