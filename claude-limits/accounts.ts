// The Claude accounts on this machine: Claude Code keeps one sign-in per config folder. `~/.claude` is the usual one;
// `CLAUDE_CONFIG_DIR=~/.claude-work claude` makes another beside it. They are found by their folders, so an account added
// later shows without being set up here.
import { access, readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** An account: its folder's name as its id, its name (`""`: the usual one), its config folder (none: the usual one). */
export type AccountFolder = {
	readonly id: string;
	readonly name: string;
	readonly configDir: string | undefined;
};

const USUAL: AccountFolder = { id: ".claude", name: "", configDir: undefined };
const PREFIX = ".claude-";

/** The usual account, then the others by name: each `.claude-<name>` in `home` that Claude Code has run with. */
export async function findAccounts(home: string = homedir()): Promise<readonly AccountFolder[]> {
	const folders = (await readdir(home))
		.filter((name) => name.startsWith(PREFIX) && name.length > PREFIX.length)
		.sort();
	const used = await Promise.all(folders.map((folder) => exists(join(home, folder, ".claude.json"))));
	const others = folders.filter((_folder, at) => used[at]);
	return [USUAL, ...others.map((id) => ({ id, name: id.slice(PREFIX.length), configDir: join(home, id) }))];
}

/** Whether `file` is there: Claude Code writes its `.claude.json` into a config folder at its first run. */
async function exists(file: string): Promise<boolean> {
	try {
		await access(file);
		return true;
	} catch {
		return false;
	}
}
