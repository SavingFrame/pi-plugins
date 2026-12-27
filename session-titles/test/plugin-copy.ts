// The plugin as a test server loads it: a copy without node_modules (a server refuses a plugin folder holding others:
// Pi Roam's own, installed there).
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));

/** Copies the plugin before the file's tests, and removes the copy after them; `root` is its folder. */
export function pluginCopy(): { root: string } {
	const copy = { root: "" };
	before(async () => {
		copy.root = join(await realpath(await mkdtemp(join(tmpdir(), "archie-session-titles-"))), "session-titles");
		const filter = (path: string) => !["node_modules", "test", ".git"].includes(basename(path));
		await cp(SOURCE, copy.root, { recursive: true, filter });
	});
	after(() => rm(join(copy.root, ".."), { recursive: true, force: true }));
	return copy;
}
