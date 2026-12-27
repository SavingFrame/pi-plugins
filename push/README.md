# Push notifications

Sends a push notification to your devices when an agent answered and you haven't read it.

## Turn it on

On each device: **Your settings** → **Notifications** → **Enable notifications**, then **Send test notification**. On an
iPhone or iPad (iOS 16.4 or later) first add Pi to the Home Screen and open it from there.

## Your devices

The same place lists every device with notifications on. **Notify me** sets how long an answer may stay unread before
that device hears of it: right away on a computer and 30 seconds on a phone at first, so what you read on the computer
never reaches the phone. "Right away" is 3 seconds: a page already showing the answer needs a moment to say so.
**Remove** ends another device's notifications; it stays signed in.

## Rules

- An answer counts as read once a session shows it on a visible screen of yours, on any device.
- Every session you can see counts, also ones you never opened; its subagents' answers don't.
- A notification has the session's name and the start of the answer. It goes through the browser maker's push service
  (Apple, Google, Mozilla, Microsoft or Helium), encrypted for your device. A tap opens the session.
- A busy session's answers share one wait. Answers older than 10 minutes are never sent.
- Signing a device out ends its notifications within seconds.
- Pi must reach the internet to send. Your device needs no VPN to receive, only to open the session.

## Sending from elsewhere

The **Notifications** item in Global has one method, `send({ title, body, path? })`. It reaches the devices of the
person calling, nobody else's; `path` is the page of this Pi a tap opens. Agents can't call it. In a Scheduler plugin
action it runs as whoever approved the schedule, with the text fixed in the schedule; for a run's own result, set the
schedule's **Notify me** instead.

## Files

`watcher.ts` follows each person's sessions as that person, `due.ts` decides what waits and when it is due, `send.ts`
encrypts and sends, `vapid.ts` signs, `device.ts` names a device and picks its first delay, `store.ts` keeps the devices and this Pi's key pair. `worker-script.ts` is the service worker, in a scope of its
own beside Pi's. `push-section.tsx` and `use-push.ts` are the settings.
