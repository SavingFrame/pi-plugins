## [0.4.0]

### Added

- A daily briefing on the dashboard, written when a schedule says so: what is new, what you may have missed and what is coming up, from
  mail and calendars together. Lines go by themselves once you answered, archived the mail, or their time passed.
- A Chat page in the Personal project: a message starts a session there, below it the last ones. Ask on each line of the
  briefing opens it with the question begun. Agents in the Personal project can read the briefing.
- The mail a briefing left out, one press away.

### Changed

- The dashboard is for reading only: the briefing as cards, today's events and what is coming up, in place of the days,
  the free time, the list of mail to do, the composer and the sessions.
- The Mail check item's `check` is now `write`: it has the briefing written. Schedules that called `check` pause.
- Its rules start anew: the ones for marking mail don't fit a briefing.
- Remove account asks in a popover, as elsewhere in Pi.
- Dropping a line of the briefing moves the keyboard focus to the next one.

### Fixed

- Today and the calendar's list no longer call days free while their events load or can't be read.
- The inbox, the briefing, its rules and a mail opened from it say that they load instead of staying blank.
- "You may have missed this" is readable on a light page, and the Accounts sheet's line is no longer cut off.

### Removed

- Marks on mail: processed, labels and notes, by hand and by agents. Gmail's own labels still show.

## [0.3.0]

### Added

- Mail: the inboxes of all accounts together, search in all of the mail, and conversations with their attachments.
- Read status synced to Gmail, for the accounts you allow it for.
- Marks on mail: processed, a label and a line about it, by hand or by an agent.
- Gmail labels, set by hand or by a filter, on each mail and in what agents list.
- A mail summary on the dashboard, written by an agent, with what is marked Reply or To do until it is done.
- A mail check that costs nothing without new mail, and otherwise has an agent go through it in the Mail runs project,
  with the mail tools and no others.
- Mail tools for the agents of the Personal project, and Agent access to mail per account, off at first.

### Changed

- Signing in also asks to read Gmail. Accounts added before sign in once more for their mail; their calendars go on.

## [0.2.0]

### Added

- The Personal project: a dashboard, the Calendar page and sessions of its own.
- Read-only calendar tools for the agents of that project, and Agent access per account, off at first.

### Changed

- The Calendar row moved from the sidebar's top level into the Personal project. Sign-ins and events stay.

## [0.1.0]

### Added

- First version: the calendar.
