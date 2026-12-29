# Sidebar

Replaces the coding app's sidebar. From top to bottom:

- **Active**: sessions of any project that need your answer, failed in the last day, have a new reply, are working, or
  had a message in the last 30 minutes. In that order. Gone while there are none.
- **Pinned**: Pi's own.
- **Projects**, the last used first, each with a coloured badge, or the emoji its name starts with. One unused for two
  weeks is dimmed.
  - Its name or badge opens or folds its list; **+** starts a chat. A place with a page of its own (Agenda's Personal)
    opens that page by its name, and only its icon folds.
  - An open project shows its 5 latest chats and **Show all**. Active chats always show, also in a folded project.
- **No project**: chats outside any project.
- **Apps**: things with a page of their own, such as Notifications and Scheduler.
- **Archive**, and what other plugins add.

The Things button at the bottom still works: none hides Apps, all shows Pi's own project tree with the configuration.

## On an iPhone

In the home screen app a swipe from the left edge opens the sidebar instead of going back (`use-edge-swipe.ts`). With
the sidebar, a menu or a sheet open the edge stays iOS's. Apple documents no way to do this, so an iOS update may end
it. To undo it, delete the file and its two lines in `rail.tsx`.

## After a Pi Roam update

It draws the app's own rows (`RailRowView`), so menus, renaming and dragging stay Pi's. `sidebar.module.css` finds
parts of those rows by their data attributes and order: look at the sidebar after an update. `~new/<place>` in
`rail.tsx` and `projects.tsx` is the coding app's own address of its start screen.

To get Pi's sidebar back, turn the plugin off on the Plugins page. It stores nothing.
