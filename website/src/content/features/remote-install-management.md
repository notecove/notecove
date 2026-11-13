---
title: 'Remote Install Management'
platforms: ['desktop']
order: 23
---

The desktop app can install and upgrade `notecove` on remote hosts directly — no copy-pasting
commands over SSH. It drives the same provisioning logic as the CLI's own `install-headless`
tooling, but in-process from a dialog, and keeps track of every remote it has touched so it can
remind you when one falls behind.

## Installing on a Remote Host

**Menu**: Tools > Headless > Install CLI on Remote Host...

Opens a dialog with:

- **Remote host** — the SSH target (`user@host`)
- **SSH options** — extra flags passed through to `ssh` (e.g. a custom key or port)
- **Repository root** — where to install on the remote
- **Force reinstall** — reinstall even if already present

Progress streams live into the dialog as the install runs. On success, the host is added to the
remote-install registry (see below).

### Installing the Headless Daemon

**Menu**: Tools > Headless > Install Headless on Remote Host...

Same Remote host / SSH options / Repository root fields, plus a profile selector — **By name** or
**By ID** — identifying which local profile the remote daemon should sync. See
[Set Up a Headless Remote Daemon](/docs/howto/set-up-headless-daemon) for what the daemon itself
does once installed.

## The Remote-Install Registry

Every successful install or upgrade is recorded locally (host, kind — CLI or headless daemon —
profile, installed version, and when). Nothing is pushed to the remote host itself; this registry
just lets the desktop app track what it's responsible for.

**Menu**: Tools > Headless > Manage Remote Installs...

Lists every known install with its host, kind, profile, version, and last-deployed time, and lets
you:

- **Upgrade** — re-run the install against that host, bringing it to the current version
- **Remove** — drop the entry from the registry (does not uninstall anything on the remote)

## Upgrade Reminders

If a registry entry's installed version falls behind the desktop app's own version, a reminder
dialog ("Remote Install Upgrade Available") opens automatically the next time you start NoteCove,
listing every stale host. For each one you can:

- **Upgrade Now** — re-run the install immediately, right from the reminder
- **Remind Me Later** — snooze that host for 24 hours

The reminder only ever opens once per launch — opening a second window won't show it again.

## Related Documentation

- [Set Up a Headless Remote Daemon](/docs/howto/set-up-headless-daemon) — what the headless daemon does once installed
- [Remote CLI Access](/docs/features/remote-cli-access) — CLI-driven alternatives (`notecove serve`, `notecove link`) that don't require the desktop app
- [Command Line Interface (CLI)](/docs/features/cli) — full CLI reference
