// Asks the Claude Code CLI on this machine for the account's usage, over the JSON lines it speaks with programs driving
// it: `initialize`, then `get_usage`. No prompt is sent, so no model runs. Claude Code signs its own request: nothing
// here reads its login.
import { spawn } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";

/** What asking came to: the answer as it came, no `claude` on this machine, or a failure (its `why` for the log). */
export type Asked =
	| { readonly kind: "answer"; readonly answer: unknown }
	| { readonly kind: "missing" }
	| { readonly kind: "failed"; readonly why: string };

/** How long one read may take. */
const TIMEOUT_MS = 30_000;

/** Prints JSON lines both ways, keeps no session, and loads none of the person's settings, hooks or MCP servers. */
const ARGS = [
	"-p",
	"--input-format",
	"stream-json",
	"--output-format",
	"stream-json",
	"--verbose",
	"--no-session-persistence",
	"--strict-mcp-config",
	"--setting-sources",
	"",
];

/** Variables that would make Claude Code use another account than the one asked, or think it runs inside itself. */
const LEFT_OUT = ["CLAUDE_CONFIG_DIR", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDECODE"];

/** Asks the installed `claude` as the account of `configDir` (none: the usual one); `signal` ending kills it. Never rejects. */
export async function askUsage(configDir: string | undefined, signal: AbortSignal): Promise<Asked> {
	const program = await findClaude();
	return program === undefined ? { kind: "missing" } : ask(program, ARGS, configDir, signal);
}

/** Runs `program` with `args` and asks it for the usage (`askUsage` with the program given). */
export function ask(
	program: string,
	args: readonly string[],
	configDir: string | undefined,
	signal: AbortSignal,
): Promise<Asked> {
	return new Promise((resolve) => {
		const env = { ...process.env };
		for (const name of LEFT_OUT) delete env[name];
		if (configDir !== undefined) env.CLAUDE_CONFIG_DIR = configDir;
		const child = spawn(program, args, {
			cwd: tmpdir(),
			env,
			stdio: ["pipe", "pipe", "ignore"],
			signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
			killSignal: "SIGKILL",
			windowsHide: true,
		});
		const settle = (asked: Asked) => {
			resolve(asked);
			child.stdin.end();
			child.kill();
		};
		const send = (id: string, subtype: string) =>
			child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: id, request: { subtype } })}\n`);
		child.on("error", (error) => settle({ kind: "failed", why: error.message }));
		child.on("close", (code) => settle({ kind: "failed", why: `claude ended (${code}) before it answered` }));
		// A program that ends early breaks the pipe: its close says so.
		child.stdin.on("error", () => {});
		createInterface({ input: child.stdout }).on("line", (line) => {
			const response = responseOf(line);
			if (response === undefined) return;
			if (response.subtype !== "success") {
				settle({ kind: "failed", why: `claude refused ${response.request_id}: ${String(response.error)}` });
			} else if (response.request_id === "initialize") send("get_usage", "get_usage");
			else if (response.request_id === "get_usage") settle({ kind: "answer", answer: response.response });
		});
		send("initialize", "initialize");
	});
}

type Response = {
	readonly subtype?: unknown;
	readonly request_id?: unknown;
	readonly error?: unknown;
	readonly response?: unknown;
};

/** The control response on `line`; none for any other message or text. */
function responseOf(line: string): Response | undefined {
	try {
		const message: unknown = JSON.parse(line);
		if (typeof message !== "object" || message === null) return undefined;
		const { type, response } = message as { readonly type?: unknown; readonly response?: unknown };
		return type === "control_response" && typeof response === "object" && response !== null ? response : undefined;
	} catch {
		return undefined;
	}
}

/** Where `claude` is: on the server's PATH, else where its installers put it (a service's PATH often lacks them). */
async function findClaude(): Promise<string | undefined> {
	const folders = [
		...(process.env.PATH ?? "").split(delimiter).filter((folder) => folder !== ""),
		join(homedir(), ".local", "bin"),
		join(homedir(), ".claude", "local"),
		"/opt/homebrew/bin",
		"/usr/local/bin",
	];
	const name = process.platform === "win32" ? "claude.exe" : "claude";
	for (const folder of folders) {
		const file = join(folder, name);
		try {
			await access(file, constants.X_OK);
			return file;
		} catch {
			// Not there: the next folder.
		}
	}
	return undefined;
}
