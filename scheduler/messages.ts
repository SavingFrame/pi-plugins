// The texts people read.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { schedulerPlugin } from "./plugin.ts";

const FULL: Intl.DateTimeFormatOptions = {
	weekday: "short",
	month: "short",
	day: "numeric",
	hour: "numeric",
	minute: "2-digit",
};

/** A length of time in its two largest units: "5h 48m", "3d 2h". */
const roughly = (ms: number): string => {
	const minutes = Math.max(1, Math.round(ms / 60_000));
	const days = Math.floor(minutes / 1440);
	const hours = Math.floor((minutes % 1440) / 60);
	if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
	if (hours > 0) return minutes % 60 > 0 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
	return `${minutes}m`;
};

export const messages = schedulerPlugin.messages({
	en: {
		title: "Scheduler",
		loading: "Loading…",
		ownersOnly: "Only an owner of this Pi can see its schedules.",
		emptyTitle: "Nothing is scheduled yet",
		empty: "Ask an agent in any session, for example: “check my service versions every 6 hours”. It shows up here for you to approve.",
		proposed: "Needs your approval",
		current: "Active",
		pausedGroup: "Paused",
		counts: (active: number, paused: number) =>
			[active > 0 && `${active} active`, paused > 0 && `${paused} paused`].filter(Boolean).join(" · "),
		upNext: (title: string, left: number) => `Next: ${title} ${left <= 0 ? "now" : `in ${roughly(left)}`}`,
		done: "Done",
		date: (at: number) => formatTime(at, FULL),
		next: (left: number) => (left <= 0 ? "Runs now" : `Next in ${roughly(left)}`),
		ago: (ms: number) => (ms < 60_000 ? "just now" : `${roughly(ms)} ago`),
		running: "Running",
		ok: "OK",
		failed: "Failed",
		paused: "Paused",
		neverRan: "Not run yet",
		until: (at: number) => `Ends ${formatTime(at, FULL)}`,
		maxRuns: (count: number) => (count === 1 ? "Runs once" : `Ends after ${count} runs`),
		retry: (minutes: number) => `After a failure, tries again in ${roughly(minutes * 60_000)}`,
		usesTokens: "Starts an agent each time, which uses tokens.",
		noTokens: "No agent, no tokens.",
		yourRights: "Approving lets it run with your access, without asking again.",
		replaces: (title: string) => `Takes the place of “${title}”.`,
		approve: "Approve",
		decline: "Decline",
		pause: "Pause",
		resume: "Resume",
		runNow: "Run now",
		remove: "Delete",
		removeAsk: (title: string) => `Delete “${title}”?`,
		removeWhat: "It stops running, and its history goes too. Its sessions stay.",
		what: "What it does",
		noRuns: "No runs yet. Press Run now to try it.",
		askAgent: "Ask agent",
		notify: "Notify me",
		notifyWhat: "A push notification with the result, to the devices of whoever approved it.",
		notifyNever: "Never",
		notifyFailure: "When it fails",
		notifyAlways: "After every run",
		openSession: "Open session",
		openSource: "Session that set it up",
		runs: "Runs",
		output: "Show output",
		late: "late, Pi was off",
		byPerson: "started by hand",
		skipped: (count: number) => `${count} skipped while it ran`,
		bash: (machine: string, folder: string) => `Command on ${machine}, in ${folder}`,
		stopsAfter: (minutes: number) => `Stopped after ${minutes} minutes.`,
		call: (item: string, method: string) => `Run ${method} on ${item}`,
		wait: (rule: string, seconds: number) =>
			`Wait until ${rule}, ${seconds < 120 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`} at most`,
		read: (item: string, state: string) => `Read ${state} from ${item}`,
		failIf: (label: string) => `Counts as failed if there are any ${label}`,
		counted: (label: string) => `Then count: ${label}`,
		message: (session: string) => `Message to the session “${session}”`,
		session: (project: string) => `New session in the project “${project}”`,
		scheduled: "Scheduled",
		chip: (count: number) => `${count} failed`,
		chipWaiting: (count: number) => `${count} to approve`,
		tickRead: "See the Scheduler",
		toolsTitle: "Scheduler tools",
		toolsNote: "What agents may do with schedules. Nothing repeats before an owner approves it.",
		toolsHidden: "Agents can't schedule anything here.",
		toolSchedule: "Set up schedules",
		toolList: "See schedules and their runs",
		toolItem: "Look at what an item can do",
		toolPause: "Pause schedules",
		toolRemove: "Remove their own schedules",
	},
});
