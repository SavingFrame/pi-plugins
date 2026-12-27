// The plugin on the server: the limits, read through the Claude Code CLI installed on this machine.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { findAccounts } from "./accounts.ts";
import { askUsage } from "./claude-cli.ts";
import { serveLimits } from "./limits.ts";

export default defineFacet((host) => serveLimits(host, { accounts: findAccounts, ask: askUsage }));
