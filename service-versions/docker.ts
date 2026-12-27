// Reads a machine's running containers over SSH. It only looks, and only at the fields below: a container's own
// environment holds passwords, so it is never asked for (an image's holds none).
import { spawn } from "node:child_process";

/** An image as its machine has it. */
export type LocalImage = {
	readonly id: string;
	/** The registry digests it was pulled by; none once its tag moved on to a newer pull. */
	readonly digests: readonly string[] | null;
	readonly created: string;
	/** Docker leaves out what the image doesn't set. */
	readonly config: {
		readonly Labels?: Readonly<Record<string, string>> | null;
		readonly Env?: readonly string[] | null;
	} | null;
	readonly os: string;
	readonly arch: string;
};

/** A running container, with its image (none when the machine can't show it). */
export type Container = {
	readonly name: string;
	/** The image as the compose file names it. */
	readonly ref: string;
	readonly image: LocalImage | undefined;
};

const TIMEOUT_MS = 60_000;

const CONTAINER = '{"container":{{json .Name}},"ref":{{json .Config.Image}},"image":{{json .Image}}}';
const IMAGE =
	'{"id":{{json .Id}},"digests":{{json .RepoDigests}},"created":{{json .Created}},"config":{{json .Config}},' +
	'"os":{{json .Os}},"arch":{{json .Architecture}}}';

const SCRIPT = `set -e
ids=$(docker ps -q)
if [ -z "$ids" ]; then exit 0; fi
docker inspect --format '${CONTAINER}' $ids
images=$(docker inspect --format '{{.Image}}' $ids | sort -u)
docker image inspect --format '${IMAGE}' $images || true
`;

/** The containers running on `machine`; rejects when it can't be reached or has no Docker. */
export async function readContainers(machine: string, signal: AbortSignal): Promise<readonly Container[]> {
	const args = ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "--", `root@${machine}`, "sh -s"];
	return parseContainers(await run("ssh", args, SCRIPT, signal));
}

type Line = { readonly container: string; readonly ref: string; readonly image: string } | LocalImage;

/** The containers in what `SCRIPT` prints, by name. */
export function parseContainers(output: string): readonly Container[] {
	const lines = output
		.split("\n")
		.filter((line) => line.startsWith("{"))
		.map((line) => JSON.parse(line) as Line);
	const images = new Map(lines.flatMap((line) => ("id" in line ? [[line.id, line] as const] : [])));
	return lines
		.flatMap((line) =>
			"container" in line
				? [{ name: line.container.replace(/^\//, ""), ref: line.ref, image: images.get(line.image) }]
				: [],
		)
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Runs `program` with `input` and gives what it printed; rejects with its complaint when it fails. */
function run(program: string, args: readonly string[], input: string, signal: AbortSignal): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = spawn(program, args, {
			stdio: ["pipe", "pipe", "pipe"],
			signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]),
			windowsHide: true,
		});
		let printed = "";
		let complaint = "";
		child.stdout.setEncoding("utf8").on("data", (text: string) => {
			printed += text;
		});
		child.stderr.setEncoding("utf8").on("data", (text: string) => {
			complaint += text;
		});
		child.on("error", reject);
		child.on("close", (code) => {
			if (code === 0) resolve(printed);
			else reject(new Error(complaint.trim() || `${program} ended with ${code}`));
		});
		// A program that ends early breaks the pipe: its close says so.
		child.stdin.on("error", () => {});
		child.stdin.end(input);
	});
}
