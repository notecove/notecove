---
status: active
date: 2026-03-18
tags: [cli, ipc, unix-socket, instance-registry, remote-access]
---

# CLI ↔ Desktop IPC Architecture

This document describes how the Notecove CLI communicates with the running desktop app, how instances are discovered, and how external tools (such as `notecove serve`) should interface with this system.

## Overview

The CLI communicates with the Notecove desktop app via **HTTP-over-Unix-socket**. Each running desktop instance registers itself in a file-based **instance registry**. The CLI finds the appropriate instance, connects to its socket, and makes standard HTTP requests authenticated with a Bearer token.

```
┌─────────────────┐    HTTP over Unix socket    ┌──────────────────────┐
│                 │ ──────────────────────────> │                      │
│  notecove CLI   │   Authorization: Bearer…    │  Notecove Desktop    │
│                 │ <────────────────────────── │  (CLI HTTP server)   │
└─────────────────┘                             └──────────────────────┘
        │                                                  │
        │ reads                                   writes on startup
        ▼                                                  ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      Instance Registry                              │
│  ~/Library/Application Support/Notecove/instances/{instanceId}.json │
│  (~/.config/notecove/instances/{instanceId}.json on Linux)          │
└─────────────────────────────────────────────────────────────────────┘
```

## Instance Registry

### Location

| Platform | Path                                                                        |
| -------- | --------------------------------------------------------------------------- |
| macOS    | `~/Library/Application Support/Notecove/instances/`                         |
| Linux    | `~/.config/notecove/instances/` (or `$XDG_CONFIG_HOME/notecove/instances/`) |
| Windows  | `%APPDATA%/Notecove/instances/`                                             |

### Format

Each file is `{instanceId}.json` containing a `RunningInstanceInfo` object:

```typescript
interface RunningInstanceInfo {
  instanceId: string; // Unique ID for this running instance
  profileId: string; // Which user profile this instance serves
  profileName: string; // Human-readable profile name
  pid: number; // OS process ID (used for liveness check)
  socketPath: string; // Unix socket path (or named pipe on Windows)
  startedAt: number; // Epoch ms when instance started
  version: string; // App version string
}
```

### Liveness

`isInstanceAlive(info)` checks `process.kill(info.pid, 0)` — if the process exists, the entry is live. Stale entries (from crashes) are ignored by the CLI and cleaned up by `InstanceRegistry.cleanupStale()` at startup, which removes the registry file **and the socket file** of each dead instance.

## Unix Socket

### Location

| Platform | Path                                                                                        |
| -------- | ------------------------------------------------------------------------------------------- |
| macOS    | `~/Library/Application Support/Notecove/sockets/{instanceId}.sock`                          |
| Linux    | `$XDG_RUNTIME_DIR/notecove/{instanceId}.sock` (falls back to `~/.config/notecove/sockets/`) |
| Windows  | `\\.\pipe\notecove-{instanceId}` (named pipe)                                               |

The socket path is stored in the registry entry, so the CLI never needs to compute it independently.

### Socket Cleanup

Sockets must not accumulate (issue #12 saw ~740 stale `.sock` files):

- `unregister()` (clean shutdown) removes the instance's socket file along with its registry entry.
- `cleanupStale()` also sweeps `*.sock` files in the default sockets directory. A file is removed only when a connect probe finds nobody serving it, so a socket belonging to a running process (including `notecove serve`) is never deleted. Non-`.sock` files are ignored.

### Protocol

Standard HTTP/1.1 over the Unix socket. All requests include:

```
Authorization: Bearer {sharedSecret}
Content-Type: application/json
```

The `sharedSecret` is a random token issued by the desktop app when `notecove init` is approved.

### Attachment uploads and the request body limit

Attachment uploads (`POST /cli/notes/:noteId/attachments`, `POST /cli/tasks/:taskId/attachments`) send the file base64-encoded inside the JSON body. Fastify's default body limit is 1 MiB, which would reject anything larger, so the CLI server sizes its `bodyLimit` from the configured **maximum file size** (settings panel → Attachments → "Maximum file size", default 500 MB):

- The limit is computed by `computeBodyLimitBytes(maxMB)` (`cli-server.ts`): `ceil(maxMB * 1024 * 1024 * 1.4) + 1 MiB`. The 1.4× factor covers base64 inflation (~1.33×) plus a margin for the JSON envelope, so any file at or below `maxMB` always reaches the handler.
- The `bodyLimit` is **fixed when the server is created** (at app startup). The active value is recorded via `cli-server-state.ts` (`getActiveCliServerMaxMB()`) and exposed to the renderer over the `settings:getCliServerMaxMB` IPC. The settings dialog shows a "restart required" hint when the user raises the maximum above the running server's value. Lowering it needs no restart.
- Each upload handler additionally enforces the **live** configured `maxMB` against the decoded file size (before any disk write) and rejects oversized files with HTTP **413** and a `FILE_TOO_LARGE: …` message. This is the real gate (e.g. after the max is lowered at runtime); the `bodyLimit` is only a coarse safety net. The CLI surfaces the message and exits non-zero. Only the hard maximum is enforced — the "warning threshold" setting is not applied to CLI uploads.

## Stale-State Guard for Edits

CLI note edits (`PATCH /cli/notes/:noteId` with content, append or diff) are read-modify-write against the app's live `Y.Doc`. If that doc is missing updates already present in the note's log files, the edit would overwrite current content with stale content. Before editing, the server builds the disk state with the same load path the app uses (`loadFromDisk`: latest complete snapshot, then logs rolled forward from the snapshot's vector clock, so cost is bounded by the log tail, not the full history) and checks whether merging it into a clone of the live doc changes the live doc (`liveDocMissesDiskState`, which compares `Y.snapshot`s so missing deletes count too). If so it replies **409** with `Refusing to edit: ... Nothing was changed.` and edits nothing.

- A live doc that is merely **ahead** of disk (unflushed edits) is not stale.
- If the disk state cannot be read, staleness cannot be proven and the edit proceeds (with a warning in the log).
- The guard covers every endpoint that rewrites an item's content from the live doc: note content edits (`PATCH /cli/notes/:noteId`), task content updates (`PUT /cli/tasks/:taskId/content`), history restore (`POST /cli/notes/:noteId/history/restore`, notes and tasks), and chat channel message edits (both the CLI REST route and the desktop `chatChannel:editMessage` IPC handler, via the same shared `resolveLiveDocForEdit`). Comment and tag endpoints are additive CRDT operations that merge rather than overwrite, so they are not guarded.
- The 409 `context` tells the caller to retry shortly (sync may still be catching up) and, if it persists, to restart Notecove to reload the item from disk.

Every `crdtManager.loadNote` in the CLI server must release the doc in a `finally`; a leaked refCount pins a doc and hides state from later loads.

## CLI Configuration (`.notecove`)

The CLI reads a `.notecove` JSON file (v2 format), searching from the current directory up to `~`. This file stores:

```typescript
interface NotecoveConfigFile {
  version: 2;
  profileId: string; // Which profile/instance to connect to
  scope: CLIAccessScope; // What operations are authorized
  sharedSecret: string; // Bearer token
  instanceId?: string; // Optional instance hint (unused currently)
}
```

`getClient(config)` uses `profileId` to find the matching live instance in the registry, then creates an `APIClient` pointing at that instance's socket.

## Authorization Flow (`notecove init`)

```
CLI                          Desktop App
 │                                │
 │── POST /cli/auth ─────────────>│  (with requested scope)
 │                                │
 │                         [approval dialog shown to user]
 │                                │
 │<── { sharedSecret } ──────────│  (on user approval)
 │                                │
 │  writes .notecove with         │
 │  sharedSecret + scope          │
```

The `sharedSecret` grants ongoing access. Losing the `.notecove` file requires re-running `notecove init`.

### Headless daemon variant: pre-shared token

The headless daemon (GH #33, see `ADR/architecture/headless-disconnected-mode.md`) runs with no
window, so the dialog-approval step above has nothing to show. It substitutes a pre-shared token
for the approval dialog; everything downstream of that — the `sharedSecret`, the `.notecove` file,
the Bearer-token-authenticated HTTP-over-Unix-socket requests — is unchanged and identical to the
dialog flow.

```
Daemon startup                              CLI (notecove init)
 │                                                │
 │  ensureHeadlessAuthToken(tokenPath)            │
 │  generates (or reads) a random token,          │
 │  writes it to <dataDir>/cli-auth-token          │
 │  (mode 0600)                                   │
 │                                                 │
 │                                 ── POST /cli/auth ──>│  (--token or --token-file,
 │                                                       │   resolved via resolveSecret())
 │  handleHeadlessCLIAuthRequest(presented)              │
 │  crypto.timingSafeEqual(presented, token)              │
 │                                                        │
 │                                 <── { sharedSecret } ──│  (on match; else 401, no dialog)
```

- `ensureHeadlessAuthToken(tokenPath, io?)` and `handleHeadlessCLIAuthRequest` live in
  `packages/desktop/src/main/cli-auth/cli-auth-handler.ts`. The token defaults to
  `getHeadlessCliAuthTokenPath(dataDir)` (`@notecove/shared/constants/paths`, filename
  `HEADLESS_CLI_AUTH_TOKEN_FILENAME` — single source of truth, since both the desktop daemon and
  the CLI's `install-headless` need the convention) and is generated once on first daemon startup,
  then reused across restarts. The resolved path is returned on `HeadlessDaemonHandle.authTokenPath`
  rather than recomputed by callers, so a non-default `authTokenPath` override can never desync
  between what the daemon wrote and what a banner/log displays.
- The comparison uses `crypto.timingSafeEqual`, not `===`, so token verification isn't vulnerable
  to a timing side-channel.
- The raw token is never written to a log or startup banner — only the token file's **path** is
  (`daemon-entry.ts`'s `formatReadyMessage`, and `install-headless`'s post-install summary, both
  built from the shared `formatHeadlessCliAuthInstructions()` helper so the wording and path
  construction can't drift between the two independently). An operator authorizes the CLI by
  pointing `--token-file` at that path rather than copying a secret out of a log line.
- This keeps Tenet 4 above intact: the resulting `sharedSecret` is still profile-scoped, not
  tied to how it was obtained — a headless-issued token and a dialog-approved one are
  indistinguishable to every endpoint downstream of `/cli/auth`.

## Interfacing with External Tools

### Tenets

1. **The CLI must remain unaware of the connection mechanism.** `getClient()` returns an `APIClient` — callers don't know whether the underlying socket is local or forwarded.
2. **The instance registry is the source of truth for discovery.** Any tool that wants to expose a Notecove-compatible endpoint should register an entry there.
3. **`pid` must be a process that is alive for the duration of the session.** The liveness check is `process.kill(pid, 0)` on the machine where the registry lives.
4. **The `sharedSecret` is profile-scoped, not tied to the instance or issuance mechanism that produced it.** A token authorized on one instance can be used with any socket that forwards to the same desktop app, and (see the headless daemon variant below) a headless-issued token is indistinguishable downstream from a dialog-approved one.

### `notecove serve` Pattern

`notecove serve` projects a local desktop instance to a remote machine by writing a fake registry entry on the remote. The remote CLI discovers and uses it identically to a native local instance.

```
Remote machine                          Local machine
──────────────────────────────────      ──────────────────────────
~/.config/notecove/instances/X.json     ~/Library/.../instances/X.json
  { pid: <shell-pid>, socketPath: … }     { pid: <app-pid>, socketPath: … }
          │                                         │
          ▼                                         │
~/.config/notecove/sockets/X.sock       ~/Library/.../sockets/X.sock
          │                 (SSH -R tunnel)          │
          └─────────────────────────────────────────┘

notecove CLI on remote connects to X.sock → tunneled to local desktop app
```

Key implementation points:

- The remote socket path is written into the registry entry's `socketPath`
- The `pid` is the remote shell process's `$$` (written by the SSH command itself via `printf`)
- When the SSH session ends, `pid` process exits → `isInstanceAlive()` returns false
- Same `profileId` and `sharedSecret` as the local `.notecove` (obtained via `notecove init` through the forwarded socket after the tunnel is established)

### Future Patterns

This same approach can support other exotic connection methods (Tailscale, WireGuard, named pipes over SMB) by writing an appropriate registry entry pointing at whatever local socket represents the forwarded connection.
