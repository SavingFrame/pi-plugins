# Scheduler

Runs things later, or again and again. Agents set schedules up; an owner approves them.

## What it runs

| Action | What it does | Uses tokens |
|---|---|---|
| Bash | A command on a machine. It fails on a nonzero exit code. | No |
| Plugin action | Methods of another plugin's item (such as Service Versions' `checkNow`), then reads its state for the result | No |
| Message | Writes to an existing session | Yes |
| New session | A session of its own per run, in the Scheduled project or one you name | Yes |

When: once, every so many minutes, or a cron expression in a time zone.

## What it adds

- **The Scheduler page**, for owners, with a row in the sidebar: what waits for approval, the next runs, and each run's result and output. Approve,
  Pause, Resume, Run now, Delete, and Ask agent on a failed run.
- **A count in the title bar** while something failed unseen or waits for approval.
- **Tools for agents** (`archie__scheduler__tools`): `schedule`, `list`, `item`, `pause` and `remove`, each with a switch
  in a place's Settings.

## Rules

- Nothing runs before an owner approves it, but for an agent's one-off message to its own session. An approved schedule
  runs with the approver's access, and fails once they are no longer an owner.
- A schedule can't be edited: a new one takes its place once approved.
- What came due while Pi was off runs once, late. A time that comes while the last run goes on is skipped.
- Schedules that start an agent repeat at most every 15 minutes and need an end (`until` or `maxRuns`).
- A command runs on across a restart of Pi, in a kept terminal of the machine's daemon.
- A plugin action pauses when the other plugin's kind changed its shape, until an agent looked at it again.
- The newest 5 sessions of a schedule stay open; older ones are archived, unless a person wrote in them.
- 200 schedules; 30 runs kept of each. Finished one-off schedules go after a week.

## Notifications

**Notify me** on a schedule sends its result to the devices of whoever approved it: never, when it fails (the default
for commands and plugin actions) or after every run. Schedules from before 0.2.0 start at never. A schedule that fails
again within the hour is told once. It needs the Push notifications plugin (`archie.push`); without it nothing is sent.

## Files

`engine.ts` runs the schedules, `store.ts` keeps them, `proposal.ts` checks what an agent asks for, `scheduler-object.ts`
says who may do what. `bash-run.ts`, `plugin-run.ts` and `session-run.ts` are the actions, `when.ts` and `cron.ts` the
times, `push.ts` sends a result, `rules.ts` what counts as failed. `tools.ts` has the agents' tools, `scheduler-page.tsx` the page, `schedule-card.tsx`
and `run-list.tsx` its parts.

## Look at it

```sh
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/google-chrome-stable npm test
```

This also runs `test/look.test.ts` in a real browser and leaves screenshots in `/tmp/pi-roam-shots`.
