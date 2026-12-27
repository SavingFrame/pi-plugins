// The agents' tools, behind code mode in `archie__tasks__tools`. Each call reaches `AgentTasks` as the session's worker.
import {
	agentTool,
	arr,
	type Context,
	type Ctx,
	described,
	epochNow,
	int,
	invalid,
	nul,
	obj,
	oneOf,
	opt,
	type PiRoamPrincipal,
	type Reference,
	resolvedPath,
	type SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { Location, LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { type ConversationId, chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, type CodeModeTool, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { type TaskId, TaskToolsKind } from "./contract.ts";
import { AgentTasks, Command, Logs, Notify, StoppedBy, TaskName, TaskRef, type TaskRow } from "./own.ts";

/** Where a conversation works now; none when it works nowhere. */
export type LocationOf = (conversation: ConversationId, context: Context) => Promise<Location | undefined>;

/** A task as the tools answer it. */
const TASK = {
	task: described(int(), "Its number: what `task` takes."),
	name: str(),
	command: str(),
	folder: str(),
	state: described(oneOf("running", "ended"), "Whether its command still runs."),
	seconds: described(int(), "How long it has run, or ran."),
	exitCode: opt(described(union([int(), nul()]), "Once ended; null: unknown, the machine lost the task.")),
	stoppedBy: opt(described(StoppedBy, "Set when someone stopped it.")),
	notify: Notify,
};
const Task = obj(TASK);

function taskOf({ number, name, command, location, startedAt, run, stopped, notify }: TaskRow): Static<typeof Task> {
	return {
		task: number,
		name,
		command,
		folder: location.folder,
		state: run.kind,
		seconds: Math.max(0, Math.round(((run.kind === "ended" ? run.at : epochNow()) - startedAt) / 1000)),
		...(run.kind === "ended" ? { exitCode: run.exitCode } : {}),
		...(stopped === undefined ? {} : { stoppedBy: stopped }),
		notify,
	};
}

const REF = described(TaskRef, "The task's number, or its name (the newest so named).");

/** The five tools for session `session`'s agents. */
export function taskTools(session: SessionId, locationOf: LocationOf): readonly CodeModeTool[] {
	const withTasks = <T>(
		context: Context,
		use: (tasks: Reference<typeof AgentTasks>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T> => chord(async (ctx) => use(await ctx.get(AgentTasks, { session }), ctx), context);
	return [
		defineTool({
			name: agentTool(TaskToolsKind.name, "start"),
			description:
				"Starts a Bash command in the background and answers at once: a dev server, a long build, a test run. It " +
				"runs on after your turn, and also when Pi restarts. When it ends by itself the session's main agent gets a " +
				"message with its exit code and last output, so end your turn instead of polling or sleeping. A command " +
				"must stay in the foreground (no trailing &). Nobody can type into it: for that, use a terminal.",
			parameters: obj({
				name: described(TaskName, 'A short name people see and `task` takes: "dev server".'),
				command: described(Command, "The Bash command."),
				cwd: opt(
					described(
						str({ min: 1, max: 4096 }),
						"The folder to run in: relative to your working directory, or full; never from `~`.",
					),
				),
				notify: opt(
					described(
						Notify,
						"When to message: exit (the default; right for a server too, which only ends when it dies), failure " +
							"(only a nonzero or unknown exit code) or never. Never for a task someone stopped.",
					),
				),
			}),
			structuredOutputSchema: Task,
			// Started once by the calling task's id: a rerun after a restart answers the first start.
			replay: "safe",
			execute: async ({ name, command, cwd, notify }, api, context) => {
				const location = startAt(await locationOf(api.conversationId, context), cwd);
				// The tool call's own id: unique in the session.
				const task = `t${api.taskId}` as TaskId;
				const asked = { task, name, command, location, notify: notify ?? "exit" };
				return answered(taskOf(await withTasks(context, (tasks, ctx) => tasks.start(asked, ctx))));
			},
		}),
		defineTool({
			name: agentTool(TaskToolsKind.name, "status"),
			description: "One background task: whether it runs, for how long, its exit code, and its last 20 lines.",
			parameters: obj({ task: REF }),
			structuredOutputSchema: obj({ ...TASK, output: str() }),
			replay: "safe",
			execute: async ({ task }, _api, context) => {
				const { row, logs } = await withTasks(context, (tasks, ctx) => tasks.logs({ task, lines: 20 }, ctx));
				return answered({ ...taskOf(row), output: logs.output });
			},
		}),
		defineTool({
			name: agentTool(TaskToolsKind.name, "logs"),
			description:
				"A background task's output as plain text: its last `lines` (100 by default). Its machine keeps the last " +
				"4 MiB, until a day after it ended.",
			parameters: obj({
				task: REF,
				lines: opt(described(int({ min: 1, max: 2000 }), "The most lines to answer, the last ones.")),
				search: opt(
					described(
						arr(str({ min: 1, max: 200 }), { min: 1, max: 20 }),
						'Only lines containing one of these texts, in any case: ["error", "warn"].',
					),
				),
				since: opt(described(int({ min: 0 }), "Only what was printed after this: an earlier answer's `end`.")),
			}),
			structuredOutputSchema: described(
				Logs,
				"end: what `since` takes next. cut: there was more. expired: only the last lines saved at its end.",
			),
			replay: "safe",
			execute: async ({ lines, ...query }, _api, context) =>
				answered(
					(await withTasks(context, (tasks, ctx) => tasks.logs({ lines: lines ?? 100, ...query }, ctx))).logs,
				),
		}),
		defineTool({
			name: agentTool(TaskToolsKind.name, "stop"),
			description:
				"Stops a background task and all it started: asked to end, killed after 5 s. Its logs stay. No message follows.",
			parameters: obj({ task: REF }),
			structuredOutputSchema: Task,
			replay: "safe",
			execute: async ({ task }, _api, context) =>
				answered(taskOf(await withTasks(context, (tasks, ctx) => tasks.stop({ task }, ctx)))),
		}),
		defineTool({
			name: agentTool(TaskToolsKind.name, "list"),
			description: "This session's background tasks, running and ended, oldest first.",
			parameters: obj({}),
			structuredOutputSchema: obj({ tasks: arr(Task) }),
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered({ tasks: (await withTasks(context, (tasks, ctx) => tasks.list({}, ctx))).map(taskOf) }),
		}),
	];
}

/** Where a task runs: the conversation's folder, or `cwd` from it. */
function startAt(location: Location | undefined, cwd: string | undefined): LocationInput {
	if (location === undefined) throw invalid("args", "tasks: this conversation works on no machine");
	if (cwd === undefined) return location;
	const folder = cwd.startsWith("~") ? undefined : resolvedPath(location.folder, cwd);
	if (folder === undefined) throw invalid("args", "tasks: give `cwd` relative to your folder or in full, not from ~");
	return { machine: location.machine, folder };
}
