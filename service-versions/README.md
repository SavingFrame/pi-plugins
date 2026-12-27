# Service Versions

Shows which Docker services on your home lab's machines have a newer image or release than the one running, as a thing
you add to a project, with a count in the title bar there. It reads the running containers over SSH and asks their
registries; it never changes anything.

## What it adds

- **Service versions**, a kind of thing: make one in a project (+ New in its Settings). Per machine it shows each
  running container, the version it runs, what is available, and a link to the release notes.
- **The count** in the title bar, in that project and its sessions only: `12 updates`. It hides while everything is up
  to date, and stays when something couldn't be checked.

The plugin is installed for the whole Pi, as every plugin is; without a thing of its kind a place shows nothing of it.
Whoever may read the project sees the versions. Only people who are Admin there make one or name its machines, since the
server signs in to them as root.

## Machines

Name them when making the thing, later in its Settings. Each must let the server's user in with `ssh root@<machine>`
without a password prompt, and be in `known_hosts`.

## How it checks

On **Check now**, when its machines change, and once when a new thing is first opened. It never repeats a check by
itself: for regular checks, set up a schedule (the Scheduler plugin) that calls the thing's `checkNow`. A check does this:

1. `docker inspect` over SSH gives each running container's image. The containers' environment, which holds passwords,
   is not read.
2. The image's registry says which image the same tag gives now. Another digest is an **Update**: `docker compose pull`
   would fetch it.
3. For a tag that stays on a version (`v3`), GitHub's latest release is compared too. One the tag doesn't reach is a
   **New release**: moving to it means changing the compose file.

A service whose compose file fixes a digest (`…@sha256:…`) shows as **Pinned** and is not checked: Immich's compose file
does this for its database and Redis, to be moved together with Immich.

Versions come from the image's label or its variables. Some projects give none; those show their build dates. The last
result is kept with the thing.

## Files

`docker.ts` reads the containers, `images.ts` understands their names and labels, `registry.ts` asks the registries and
GitHub, `versions.ts` compares and keeps the result, `versions-page.tsx` and `versions-chip.tsx` draw it, `machines-field.tsx`
names the machines.
