---
title: 'Sync Storage Directories via SSH or Locally'
description: 'Use notecove link to keep a storage directory bidirectionally in sync with copies on remote hosts or elsewhere on disk — pure CLI, no desktop or headless app required.'
order: 11.5
---

`notecove link` keeps a storage directory (SD) in sync with one or more copies — on remote hosts
over SSH, or in another location on the same machine — bidirectionally, automatically, and
indefinitely. It's a standalone CLI process: nothing else needs to be running on either side.

## No app required on either end

This is the key difference from [`notecove serve`](/docs/howto/access-remotely) and the
[headless daemon](/docs/howto/set-up-headless-daemon): `notecove link` doesn't project one
machine's desktop app to another, and it doesn't need a daemon installed on the remote. Each side
just needs the `notecove` CLI and a copy of the SD's files on disk. `notecove link` runs on one
side (wherever you start it) and drives the sync directly over SSH (or, for `--local`, straight
over the filesystem) — no persistent remote process, no app, no daemon.

A desktop app or headless daemon pointed at the same SD can optionally be configured to launch and
manage a `notecove link` process for convenience, but that's purely optional — `notecove link`
works the same with or without one.

## What gets synced

Everything in the storage directory: notes, tasks, and their CRDT activity logs, plus **media and
attachment files** — not just the logs that reference them. A note with an embedded image or a
task with a file attachment replicates in full on both sides.

## Prerequisites

- The `notecove` CLI installed on both sides. If the remote doesn't have it yet:
  ```bash
  notecove install-cli --ssh user@remotehost
  ```
- SSH access to the remote (key-based auth recommended) — for `--ssh` targets only
- A copy of the same storage directory present at a path on each side (same `sd-id`)

## Sync over SSH

```bash
notecove link \
  --root /path/to/local/sd --sd-id <sd-id> \
  --ssh user@remotehost --remote-root /path/to/remote/sd
```

This starts a long-running process: it connects to the remote over SSH, runs `notecove sync-agent`
there, and keeps both sides converged until you stop it (`Ctrl+C`).

### Multiple remotes

Repeat `--ssh`/`--remote-root` (in matching order) to sync the same SD with several remotes at
once, each over its own independent connection:

```bash
notecove link --root /path/to/sd --sd-id <sd-id> \
  --ssh user@vm1 --remote-root /sd/on/vm1 \
  --ssh user@mac-mini --remote-root /sd/on/mac-mini
```

## Sync locally (no network)

`--local <path>` syncs with a second copy of the same SD elsewhere on disk — an external drive, a
mounted volume, a second profile directory — with no network or SSH involved at all:

```bash
notecove link --root /path/to/sd --sd-id <sd-id> --local /Volumes/Backup/sd-copy
```

`--local` is repeatable and can be combined with `--ssh` in the same command to fan out to both
local and remote copies at once.

## Multiple storage directories at once

For syncing several SDs, each with its own set of destinations, point `--config` at a JSON config
file instead of passing `--root`/`--sd-id`/`--ssh`/`--local` directly — see `notecove link --help`
for the config file format.

## Checking status

```bash
notecove link --root /path/to/sd --sd-id <sd-id> --status
```

Prints the SD's key state and per-destination watermarks as JSON and exits immediately — it never
starts a session or connects to anything, so it's safe to run alongside an already-running `link`
process.

## How changes propagate

`notecove link` reacts to local file-system changes near-instantly: it watches the SD's activity
log and pushes as soon as it sees a change (debounced by 300 ms to coalesce bursts of writes). A
30-second poll acts purely as a backstop in case a change is missed. On connection loss, it retries
with exponential backoff (5 s, 10 s, 20 s, 40 s, up to 60 s between attempts) and detects dead
connections via heartbeat (every 10 s, declared dead after 30 s with no response). When a
connection recovers, only the changes since the last sync are exchanged — no full resync.

You don't need to restart `notecove link` after a network blip, SSH timeout, or sleep/wake —
leave it running (e.g. in `tmux`) and it reconnects on its own.

## Related documentation

- [Access NoteCove Remotely](/docs/howto/access-remotely) — `notecove serve`'s SSH-forwarded tunnel, an alternative for occasional CLI access
- [Set Up a Headless Remote Daemon](/docs/howto/set-up-headless-daemon) — an optional daemon that can manage a `notecove link` process for you
- [Remote CLI Access](/docs/features/remote-cli-access) — overview of all the remote-access options
