// The plugin as a test server loads it: a copy with only its runtime dependencies in node_modules (a server refuses a
// plugin folder holding others: Pi Roam's own, installed there).
import { cp, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before } from "node:test";
import { fileURLToPath } from "node:url";

const SOURCE = fileURLToPath(new URL("../", import.meta.url));

/** Copies the plugin before the file's tests, and removes the copy after them; `root` is its folder. */
export function pluginCopy(): { root: string } {
	const copy = { root: "" };
	before(async () => {
		copy.root = join(await realpath(await mkdtemp(join(tmpdir(), "archie-push-"))), "push");
		const filter = (path: string) => !["node_modules", "test", ".git"].includes(basename(path));
		await cp(SOURCE, copy.root, { recursive: true, filter });
		const wanted = Object.keys((await manifest(SOURCE)).dependencies ?? {});
		for (const name of wanted) {
			const from = join(SOURCE, "node_modules", name);
			await cp(from, join(copy.root, "node_modules", name), { recursive: true });
			for (const each of Object.keys((await manifest(from)).dependencies ?? {}))
				if (!wanted.includes(each)) wanted.push(each);
		}
	});
	after(() => rm(join(copy.root, ".."), { recursive: true, force: true }));
	return copy;
}

async function manifest(folder: string): Promise<{ dependencies?: Record<string, string> }> {
	return JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
}
