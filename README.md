# Pi plugins

My plugins for [Pi Roam](https://pi.dev). They need Pi Roam 1.12.0 or later.

| Plugin | What it does |
|---|---|
| [Agenda](agenda/) | A daily briefing, calendar and mail from your Google accounts |
| [Background Tasks](background-tasks/) | Lets agents run commands in the background and hear when they end |
| [Claude Limits](claude-limits/) | Shows how much of your Claude subscription's limits is used |
| [Push notifications](push/) | Tells your devices when an agent answered and you haven't read it |
| [Scheduler](scheduler/) | Runs commands, plugin actions and agents later or on a schedule |
| [Service Versions](service-versions/) | Shows which Docker services have a newer image or release |
| [Session Titles](session-titles/) | Names new sessions with a model you choose |
| [Sidebar](sidebar/) | Replaces Pi's sidebar: active sessions first, then projects, then apps |
| [Paste sign-in link](sign-in-paste/) | Signs in an iOS Home Screen app with a pasted link |

## Install

```sh
pi-roam plugin install git:github.com/SavingFrame/pi-plugins
```

Or paste `git:github.com/SavingFrame/pi-plugins` under **Add plugin** on the Plugins page, and untick the plugins you
don't want on. All of them are installed and updated together; turn single ones on or off on the Plugins page.

## Before you install

Plugins run on your Pi's machine with access to all of its data. Read the code first.

- **Agenda** needs a Google OAuth client of your own. Its briefing is written when a Scheduler schedule says so.
- **Claude Limits** needs the Claude Code CLI, signed in, and uses a request of it that isn't documented.
- **Scheduler** needs Push notifications for its **Notify me**.
- **Service Versions** signs in to the machines you name as `root` over SSH. It only reads.
- **Session Titles** uses a part of Pi that isn't public API, so a Pi update may break it.
- **Sidebar** takes the place of Pi's own. Turn it off to get that back.

## Work on them

Each folder is a plugin with its own dependencies:

```sh
cd scheduler
npm ci --ignore-scripts
npm run check
npm test
```

## License

[MIT](LICENSE)
