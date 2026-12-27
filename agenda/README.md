# Agenda

A short briefing every morning from the calendars and the mail of all your Google accounts, and pages for both. It never
sends or deletes anything at Google; all it changes there, where you allow it, is whether a mail is read.

## What it adds

- **Calendar** (an app, and a row in the sidebar): the month, the week or a list of four weeks. Press an event for its
  place, guests, description and video call. Each account has a color; under **Accounts** you pick it, and which
  calendars show.

- **Mail** (in the Personal project): the inboxes together by date, by account if you like, and a search in
  all of the mail, in Gmail's own search language. Opening a message leaves it unread in Gmail, unless
  you press **Sync read status to Gmail** for its account under **Accounts**.
- **Personal** (a project, made once for the Pi's owner; rename it as you like): it opens on a dashboard, for reading
  only: the daily briefing, today's events and what is coming up. The Calendar, Mail and Chat pages are in it: Chat
  starts a session there and lists the last ones. Its sessions have the tools other sessions have, each in a new empty folder.
- **Gmail labels** on each mail, outlined: the ones you or your Gmail filters set. They come from Gmail and change only
  there. Mail a filter keeps out of the inbox isn't listed here.
- **Mail tools** for the agents of that project's sessions: read the briefing, list the inbox, read a conversation as
  plain text.
- **Calendar tools** for the agents of that project's sessions, behind code mode: list events, search them, open one,
  and find free time. Agents elsewhere don't get them.

Only owners of the Pi see the calendars and the mail, and only they can make another Personal project.

## The daily briefing

A headline and a few lines: what is **new**, what you **may have missed** (a person who waits for your answer, say) and
what is **coming up**. Below them stands how many other new mails there were; press it to see them.

- Press a card to open the mail or event it came from, with **Ask about this** in it, which opens the Chat page with the
  question begun. Pointing at a card shows **Ask** and × on it, × to hear no more of it (a
  new message in that conversation can bring it back).
- A line goes by itself once you answered or archived its mail in Gmail, or its time has passed.
- **Write again**, behind ⋯, makes a new one now, about the same mail. Change what it goes by under **Briefing settings** there.
- A schedule of the Scheduler plugin (`archie.scheduler`) has it written every day: a *plugin action* that calls
  `write` on the **Mail check** item, then reads `last`; it failed when `last.problem` is true. `write` answers once
  the briefing is there or its agent ended without it. When it runs, trying again and catching up are the schedule's.
  This plugin starts none by itself.
- Its agent runs in the **Briefings** project inside Personal ("Mail runs" in one made before there were briefings).
- It reads the inbox mail since the last briefing (two days the first time, a week at most), 30 days back for what you
  may have missed, and the events of the next 8 days.
- Its agents can use the briefing's own tools and nothing else: a gate refuses every other tool, since they read
  strangers' mail with nobody watching. The model is in the project's session defaults. The newest five sessions stay
  open.

## Read status

What you read in Gmail shows as read here within two minutes. The other way needs Google's `gmail.modify` permission,
its narrowest one that can mark mail as read. It also allows sending and moving mail to the bin; the plugin has
no code that does either. Each account stays read-only until you give it, and goes back with **Go back to only reading**. Agents can't
change the read status: mail they read stays unread until you open it.

## What agents can read

Nothing, until you turn on **Agent access to calendars** or **Agent access to mail** for an account under **Accounts**.
What an agent reads goes to its model provider. The switches govern the tools, not Pi's database: an agent that can run
commands on the Pi's machine could still open that file. Mail and invitations are written by others and could try to
steer such an agent; the tools tell it to treat them as data.

## Setting it up

1. In Google Cloud, enable the Google Calendar API and the Gmail API, and make an OAuth client of the type **Web application**. The
   Calendar page shows the redirect address it needs: `https://<your Pi>/x/pi.auth/callback`.
2. Set the app's publishing status to **In production**. In "Testing", Google ends every sign-in after seven days.
3. Enter the client's ID and secret on the Calendar page, then add your accounts. Each is asked for
   `calendar.readonly`, `gmail.readonly` and its email address. An account added before version 0.3.0 signs in once
   more for its mail.

## What it keeps

- **Synced:** three months back and twelve ahead, for the calendars that show. The server asks Google every two minutes
  what changed, and reads everything again once a day. Other months are asked from Google as you open them, not kept.
- **Mail:** the last 90 days, only who wrote, the subject, the first words and the labels. Messages in full and
  attachments are asked from Google as you open them, and not kept. The server asks every two minutes what changed.
- **Sign-ins and the client secret** are encrypted in Pi's vault (Secrets). Events and what is kept of the mail are in
  Pi's database as they are, and so in its backups.
- **The last briefing** and what you wanted to hear no more of, that for 90 days.
- **Removing an account** deletes its events, mail and sign-in here and the briefing, and takes back Google's grant.

## How mail is shown

Text is drawn as text. HTML shows in a sandboxed frame with an origin and a content policy of its own: the mail's
scripts and forms don't run, and pictures from the web load only when you press **Show pictures**, since they tell the
sender you opened it. Attachments are always saved, never opened on Pi's page.

## Files

`google.ts` asks Google, `parse.ts` reads its events, `store.ts` keeps them, `sync.ts` keeps them in step and signs
accounts in, `agenda-object.ts` is what the page holds. `personal.ts`
makes the project, `agent-calendar.ts` answers the tools, `worker.ts` offers them, `dashboard.tsx` is the dashboard, `today.tsx` its events, `chat-page.tsx` the Chat page. `days.ts` works out days and places, `views.tsx` draws them. For mail: `gmail.ts` asks Gmail,
`mail-parse.ts` reads messages, `mail-store.ts` and `mail-sync.ts` keep them in step, `mail-object.ts` serves the page and
its routes, `mail-frame.ts` is the page around a message's HTML, `agent-mail.ts` answers the mail tools. For the briefing:
`briefing-runs.ts` starts its agent and says how that ended, `briefing-rules.ts` is what that is told, `agent-briefing.ts`
answers its tools and works out which lines still hold, `briefing-store.ts` keeps it, `briefing-object.ts` serves it to
the page, `briefing.tsx` draws it and `briefings-page.tsx` is its settings.
