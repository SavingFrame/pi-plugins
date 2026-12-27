# Background Tasks

Lets a session's agent run commands in the background, check on them, and hear when they end.

## What it adds

- **Tools for agents** (`archie__tasks__tools`, in scripts): `start`, `status`, `logs`, `stop` and `list`.
- **A message to the session's main agent** when a task ends by itself, with its exit code and last lines. It starts a
  turn, or joins the one under way. Waiting costs no model tokens. `notify` on `start` chooses `exit` (the default),
  `failure` or `never`. A task someone stopped sends none.
- **The tasks chip** above a session's composer, beside the subagents' one, while the session has tasks: what runs and
  what failed. Its press lists them.
- **The Background tasks pane** (a session's "+" menu, or a press on a task in the chip's list): each task's state, time
  and last line, with Stop, Remove and Clear. A press on a task shows its output.
- **Background task tools** in a place's Settings: a switch per tool.

## Rules

- Commands run in Bash (`sh` where there is none), in the agent's folder or `cwd`, with the machine's environment.
- A task is a kept terminal of the machine's pi-env daemon: it outlives the page and a restart of Pi, not a reboot of
  the machine. A task that ended while Pi was down is reported at the next start.
- The machine keeps the last 4 MiB of a task's output until a day after it ended. The last 20 lines stay.
- At most 10 tasks run per session; the newest 20 ended ones are kept.
- Stop sends SIGTERM to the task and what it started, then SIGKILL after 5 seconds.
- Archiving or removing a session ends its tasks.
- Agents need Work on the machine. People need Read on it to see output, Use to stop or remove.
- No Windows machines.

## Files

`host.ts` runs and follows the tasks, `store.ts` keeps them, `tasks-object.ts` checks who may do what, `tools.ts` has
the agents' tools. On the page, `task-list.tsx` is the list, `tasks-pane.tsx` the pane, `task-command.tsx` a task's command, `tasks-chip.tsx` the chip.

Pi has no slot for the chip, so `tasks-chip.tsx` finds the row above the composer by its `data-` attributes. If a Pi
update changes them, the chip disappears and the rest keeps working.

## Look at it

```sh
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/google-chrome-stable npm test
```

This also runs `test/look.test.ts` in a real browser and leaves screenshots in `/tmp/pi-roam-shots`.
