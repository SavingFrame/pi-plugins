# Claude Limits

Shows how much of your Claude subscription's 5-hour and weekly limits is used and when they reset, on a page of its own
and as a small meter in the title bar.

## What it adds

- **Claude limits** (an app: its tile on Home, and Switch app): the 5-hour limit, the weekly limit and, when Claude
  reports any, the weekly limits of single models, each with its bar and reset; this week's usage by where it was used.
- **The meter** in every page's title bar: `5h 42% · 7d 18%`. It takes a warning color where Claude itself calls a limit
  close (75%) or critical (90%), dims when the numbers are over 15 minutes old, and opens the page.

Only owners of the Pi see either: the numbers are of the Claude account signed in on the server's machine.

## Several accounts

Claude Code keeps one sign-in per config folder. The plugin shows `~/.claude` ("Personal") and every `~/.claude-<name>`
that Claude Code has run with: `CLAUDE_CONFIG_DIR=~/.claude-work claude` shows as "Work". Each has its own section and
meter; one that isn't signed in says so on the page.

## Where the numbers come from

The server starts the installed `claude` in the background every five minutes, just after a limit resets, and on
Refresh, and sends it `get_usage`. No prompt is sent, so no model runs. Claude Code uses its own sign-in; the plugin
never reads it. Usage from claude.ai counts too: the limits are the account's.

`get_usage` is undocumented. If a Claude Code update breaks it, the page says so and keeps the last numbers. They are
kept in memory only.

Not shown: limit resets you can redeem on claude.ai. Claude Code doesn't report them.

## Files

`accounts.ts` finds the accounts, `claude-cli.ts` asks Claude Code, `usage.ts` checks its answer, `limits.ts` keeps the numbers, `limits-page.tsx` and
`limits-chip.tsx` draw them.
