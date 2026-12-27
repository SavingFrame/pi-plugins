# Session Titles

Names a new session from its first message, with a model you choose, such as a small, cheap one.

## Set it up

Open **Settings** for the whole Pi (Global), find **Session titles** and choose a model. It starts with none, which
turns the plugin off: sessions keep the start of their first message as their name.

A project uses the setting above it until you choose **Override here** in the project's own settings. There, pick
another model, or no model to turn it off.

The chat model doesn't change the title model. To keep a work project's first messages on a work account, override this
setting in that project too.

## What it does

1. Pi names the session after its first message, as always.
2. While the agent starts on the message, the chosen model is asked for a title of 2 to 6 words. The agent never waits.
3. The title replaces the name, unless someone changed it meanwhile.

- It runs once, on the first message of a session's main conversation. Later messages and subagents change nothing.
- It sends the first 4,000 characters of that message, without attached images or files.
- When the request fails, the plain name stays. It isn't tried again, and no other model is asked. The reason is in
  Pi's log.
- What it costs is counted in the session's usage.

## Limits

- To sign requests for a provider with a configuration (an address, headers, or an override of any of its models), the
  plugin uses `pi.providers.worker-definitions`, which is not public API. If a Pi update changes it, titles fail and the
  plain name stays: look for `session-titles:` in Pi's log, then at `provider-definitions.ts`.
- A custom model on an API its provider doesn't speak itself can't be used for titles.
- Pi has no "rename only if unchanged", so a name you type in the same instant as the title arrives can be replaced.

## Files

`worker.ts` asks the model and renames, `title.ts` has the prompt and cleans the answer, `contract.ts` and `server.ts`
keep the setting, `settings.tsx` shows it. `provider-definitions.ts` redeclares the part of Pi that isn't public.

## Look at it

```sh
PI_ROAM_BROWSER_TESTS=1 CHROMIUM_BIN=/usr/bin/google-chrome-stable npm test
```

This also runs `test/look.test.ts` in a real browser and leaves screenshots in `/tmp/pi-roam-shots`.
