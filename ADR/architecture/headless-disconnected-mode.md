---
status: active
date: 2026-05-19
tags: [architecture, headless, disconnected, ssh, sync, remote, daemon, electron]
---

# Headless / Disconnected Mode Architecture

## Problem Statement

NoteCove's remote-access story today is `notecove serve --ssh user@vm`: the Mac desktop's Unix
socket is reverse-forwarded to a remote Linux VM so the CLI there can use the local desktop as its
backend. This works well when connected, but fails entirely when the SSH link drops — the remote
CLI has no local storage and cannot operate at all.

The target use case is a developer with one or more remote machines (Linux VMs or Mac minis)
running long-lived Claude Code agent sessions. The agent (via the NoteCove CLI) creates notes,
opens them for the developer, marks tasks done, and reads user feedback. The developer works on a
Mac with the NoteCove desktop app. Two timing requirements sit in tension:

1. **Background async (remote → Mac):** The agent may work for hours while the developer is away
   (commuting, sleeping). Notes and task-state changes accumulate on the remote and must eventually
   sync back to the Mac. Latency of minutes is acceptable.

2. **Foreground near-synchronous (Mac → remote):** The developer edits a questions note or drops a
   plan comment in the desktop app, then switches to the terminal and types `continue`. The agent
   calls `notecove note show` within seconds. The remote must have the latest version of that note
   **before** the agent reads it. Target: < 500 ms from Mac write to remote visibility.

Neither requirement is met by the current serve model alone:

- **Disconnected writes are impossible** — the remote CLI dies when the SSH tunnel drops.
- **Mac → remote propagation is purely async** — there is no mechanism to prioritize individual
  item delivery based on what the user just edited.

**Scope:** Multiple remote machines are a hard requirement. A developer may have several VMs or
Mac minis running concurrent agent sessions, all linking to the same Mac.

---

## Architecture Overview

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│  Mac (always on, iCloud-backed SD)                                                     │
│                                                                                         │
│  ┌────────────────────┐    SSE /events    ┌───────────────────────────────────────────┐│
│  │  NoteCove Desktop  │ ──────────────── >│   notecove link process                   ││
│  │  (main process)    │ < ─ cmd:open ─── │   (long-running; one per remote machine)  ││
│  └────────────────────┘                  └────────┬──────────────────────────────────┘│
│           │ SD (iCloud)                            │ SSH channels (one per remote)      │
│           ▼                                        │ (bidirectional)                    │
│  iCloud SD/{sdId}/                                 │                                    │
│    notes/ tasks/ activity/ deleted/                │                                    │
└────────────────────────────────────────────────────┼───────────────────────────────────┘
                                                     │ SSH (one connection per remote)
           ┌─────────────────────────────────────────┴──────────────────────────────────┐
           │  Remote machine (Linux VM or macOS — e.g. Mac mini)                        │
           │                                                                             │
           │                                     ┌─────────────────────────────────┐    │
           │                                     │   nc-sync-agent (SSH stdio)     │    │
           │                                     └────────────────┬────────────────┘    │
           │                                                      │ Unix socket          │
           │  ┌────────────────────┐           ┌─────────────────▼────────────────┐    │
           │  │  notecove CLI      │─ socket ─>│  NoteCove Headless Daemon        │    │
           │  │  (Claude Code)     │           │  (Electron, NOTECOVE_HEADLESS=1) │    │
           │  └────────────────────┘           └─────────────────┬────────────────┘    │
           │                                                      │ SD (local disk)      │
           │                                                      ▼                      │
           │                                   {dataDir}/{sdId}/                         │
           │                                     notes/ tasks/ activity/ deleted/        │
           └─────────────────────────────────────────────────────────────────────────────┘
```

**`{dataDir}` note:** The exact local data directory path on the remote is TBD (pending
clarification on whether to use `.notecove.d/` in the home directory, the Electron default
`~/.config/Notecove/`, or another convention). The ADR uses `{dataDir}` as a placeholder.

The remote's SD (`{dataDir}/{sdId}/`) contains the same `sdId` as the Mac's SD. The SSH link is
the transport layer that keeps the two SD directories in sync — replacing what iCloud would do in
the desktop-only model.

---

## Foundational Decision: Shared sdId, File-Copy Transport

### SD Identity

Both the Mac desktop and the remote headless daemon use the **same `sdId`** per SD. From the
CRDT layer's perspective they are two instances accessing the same storage directory — the same
relationship the Mac and an iPhone share when both access an iCloud-backed SD.

**Multi-SD:** A remote headless daemon may be configured with multiple SDs (same as the desktop).
The setup flow specifies which SD paths to attach. The sync link handles all configured SDs; the
`ssh_link_watermarks` table has a row per `(peer_instance_id, sd_id)` pair.

This decision is critical because:

- **No new conflict-resolution logic.** CRDT files are single-writer: each instance authors files
  under its own `instanceId`. Mac files and remote files coexist cleanly in the same SD tree.
- **Activity logs are already per-instance.** The Mac reads the remote's activity log as a peer
  instance, exactly as it would read an iPhone's activity log. No new discovery mechanism needed.
- **Deletion log vector clocks work as-is.** Deletion conflicts resolve via the existing vector
  clock mechanism in `sync-coordination.md`.
- **The incremental-sync machinery already handles this.** Once the remote's CRDT files and
  activity log entries are present on the Mac (delivered via SSH instead of iCloud), the Mac's
  SDWatcher and activity monitor process them identically to iCloud-delivered files.

### File-Copy Transport (not Y.Doc Apply)

The SSH link copies **raw SD file bytes** — it does not apply CRDT deltas to a Y.Doc and
re-encode them. Concretely:

- CRDT log file segments (new bytes appended to `{instanceId}.{timestamp}.crdtlog` since last
  watermark)
- Activity log tails (new lines in `{profileId}.{instanceId}.{timestamp}.log` since last
  watermark)
- Deletion log entries (new lines in `{profileId}.{instanceId}.{timestamp}.log` under `deleted/`)

The receiver writes received bytes into the **exact same SD path structure** as on the sender.
After writing, the receiver's normal incremental-sync path processes the new data.

This preserves the single-writer invariant from `ADR/storage/peer-received-updates.md`: the CRDT
files retain their original `instanceId` authorship tags. The receiver never creates a new CRDT
log file to hold another instance's updates.

---

## Component 1: Headless Electron Daemon

### What It Is

The NoteCove desktop Electron app, started with a flag that suppresses all window creation. It
runs the full main-process feature set: SD management (one or more SDs), CRDTManager,
SDWatcherManager, CLI HTTP server, activity log monitoring, polling groups.

### Startup Mechanism

A single environment variable controls headless mode:

```
NOTECOVE_HEADLESS=1 notecove-desktop
```

Or equivalently, as a CLI flag parsed before Electron initializes:

```
notecove-desktop --headless
```

In `packages/desktop/src/main/index.ts`, the `app.whenReady()` callback checks for headless mode
and branches:

```typescript
if (isHeadlessMode()) {
  // Skip createWindow(). Register instance, start CLI server, start sync.
  await initHeadlessMode();
} else {
  // Normal desktop startup: create window, show UI.
  await initDesktopMode();
}
```

### Profile Selection

The headless daemon's profile is specified at setup time via an environment variable in the
systemd unit:

```
NOTECOVE_PROFILE_ID=<profileId>
```

This eliminates the need for any interactive profile selection dialog. The profile ID is written
into the systemd unit file (or equivalent launchd plist on macOS) when `--install-headless` runs.
Multiple profiles on the same remote machine require multiple daemon instances, each with its own
unit file and NOTECOVE_PROFILE_ID.

### What Headless Mode Skips

- `BrowserWindow` creation
- Tray icon setup
- Native menus
- Auto-updater
- Dock icon (macOS) — not applicable on Linux

### What Headless Mode Keeps

- Instance registry entry (`~/.config/notecove/instances/{instanceId}.json` on Linux) — the CLI
  discovers the daemon via the normal registry lookup
- CLI HTTP server on Unix socket — serving all existing CLI endpoints
- SD initialization for all configured SDs: cold start (full sync) on first run, warm start on
  subsequent runs
- CRDTManager: loads notes/tasks into Y.Doc as needed to serve CLI reads/writes
- SDWatcherManager: watches the local SD for changes (from the SSH link writing files)
- Activity log monitoring: incremental sync as new files arrive
- `notecove open` handler (modified — see Component 4)

### SD Initialization on First Run

On cold start, the headless daemon reads its SD configuration (SD paths and their sdIds, specified
by the setup flow). For each SD it initializes the local directory structure and runs `fullSync()`
over any files already present (pre-populated by `--install-headless`). On warm start (daemon
restart), the existing DB is trusted; incremental sync catches up via activity log.

### Packaging and Binary Distribution

The headless daemon is **not** a separate binary. It is the same `notecove-desktop` Electron
binary with `NOTECOVE_HEADLESS=1`.

**Distribution:** `notecove serve --install-headless` downloads the official NoteCove release
for the target platform from the release server and caches it locally on the Mac (in
`~/.local/lib/notecove-releases/`). The same cached download is reused when installing to multiple
remote machines of the same platform. The remote platform and architecture are detected via the
existing SSH setup script (`uname -s` + `uname -m`).

**Supported remote platforms:**

- Linux x64 / arm64
- macOS arm64 / x64 (e.g., Mac mini as a remote)

### systemd Unit (Linux)

```ini
[Unit]
Description=NoteCove Headless Daemon
After=network.target
Wants=network.target

[Service]
Type=simple
Environment=NOTECOVE_HEADLESS=1
Environment=NOTECOVE_PROFILE_ID={profileId}
Environment=DISPLAY=
ExecStart={dataDir}/notecove-desktop
Restart=on-failure
RestartSec=5
User={user}

[Install]
WantedBy=default.target
```

The `DISPLAY=` override ensures X11 is not required. See open questions for Electron headless
display caveats.

### launchd Plist (macOS remote — e.g. Mac mini)

```xml
<plist version="1.0">
<dict>
  <key>Label</key><string>com.notecove.headless</string>
  <key>ProgramArguments</key>
  <array><string>{dataDir}/NoteCove.app/Contents/MacOS/NoteCove</string></array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>NOTECOVE_HEADLESS</key><string>1</string>
    <key>NOTECOVE_PROFILE_ID</key><string>{profileId}</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
```

---

## Component 2: SSH Sync Link Protocol

### Overview

`notecove link --ssh user@remote` (run from the Mac) opens one long-lived SSH connection **per
remote machine** and runs `nc-sync-agent` on each remote. The SSH stdio channel carries
bidirectional binary-framed messages. The two sides exchange SD file bytes, activity log tails,
deletion log entries, and forwarded commands.

Multiple remotes are supported simultaneously: the Mac's `notecove link` process maintains one
SSH sub-process per remote, each in its own goroutine-equivalent (Node.js async context).

### Wire Protocol

**Transport:** SSH stdin/stdout of `notecove sync-agent` on the remote.

**Framing:** Binary length-prefixed frames. Each frame:

```
┌─────────────────────────────────────────────────────────────────┐
│  4 bytes (uint32 BE)  │  header bytes (JSON)  │  payload bytes  │
│  total frame length   │                       │  (raw binary)   │
└─────────────────────────────────────────────────────────────────┘
  frame length = 4 + header_len + payload_len
```

The JSON header is always compact (no whitespace). It contains the message type and metadata. The
payload carries raw binary data (CRDT log bytes, activity log text, etc.) without base64 encoding.
This avoids the ~33% overhead of base64 for CRDT file transfers.

**Message types:**

| Type         | Direction    | Header fields                                                                 | Payload                                   |
| ------------ | ------------ | ----------------------------------------------------------------------------- | ----------------------------------------- |
| `handshake`  | both         | `type`, `instanceId`, `sdIds[]`, `watermarks`                                 | none                                      |
| `sync-batch` | both         | `type`, `sdId`, `files[]` (path+offset+len), `activityDelta`, `deletionDelta` | CRDT bytes + activity/deletion text bytes |
| `ack`        | both         | `type`, `watermarks`                                                          | none                                      |
| `event-push` | Mac → remote | `type`, `event` (NotecoveEvent JSON)                                          | none                                      |
| `cmd`        | remote → Mac | `type`, `command` (`"open"`), `params`                                        | none                                      |
| `cmd-result` | Mac → remote | `type`, `command`, `success`, `error?`                                        | none                                      |
| `ping`       | both         | `type`                                                                        | none                                      |
| `pong`       | both         | `type`                                                                        | none                                      |

**`handshake` header example:**

```json
{
  "type": "handshake",
  "instanceId": "mac-instance-uuid",
  "sdIds": ["sd-id-1", "sd-id-2"],
  "watermarks": {
    "remote-instance-uuid": {
      "sd-id-1": { "activitySeq": 42, "deletionSeq": 3 },
      "sd-id-2": { "activitySeq": 17, "deletionSeq": 0 }
    }
  }
}
```

Both sides send a handshake immediately on connect. Each side's `watermarks` tells the other side
what it has already received per (instanceId, sdId) pair. The other side only sends data after
the last-acknowledged sequence.

**`sync-batch` header example:**

```json
{
  "type": "sync-batch",
  "from": "mac-instance-uuid",
  "sdId": "sd-id-1",
  "files": [
    { "path": "notes/a/b/abcdef.../logs/profile.mac-inst.1234.crdtlog", "offset": 1024, "len": 512 }
  ],
  "activityDelta": {
    "filename": "profile.mac-inst.1234.log",
    "offset": 512,
    "len": 48
  },
  "deletionDelta": {
    "filename": "profile.mac-inst.1234.log",
    "len": 120
  }
}
```

The payload contains all referenced bytes concatenated in the order declared in the header. The
receiver uses `len` values to split them back out.

### Watermark Persistence

Each side maintains a `ssh_link_watermarks` table in its local SQLite database:

```sql
CREATE TABLE ssh_link_watermarks (
  peer_instance_id TEXT NOT NULL,
  sd_id            TEXT NOT NULL,
  activity_seq     INTEGER NOT NULL DEFAULT 0,
  deletion_seq     INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (peer_instance_id, sd_id)
);
```

On reconnect, the handshake message is populated from this table so both sides know exactly where
to resume across all SDs. This prevents re-sending data that has already been received.

### Sync Polling (Background Path)

While the link is active, each side runs a background poller (default interval: 5 seconds) that:

1. For each configured SD: reads the local activity log since the last ACKed sequence for the peer
2. For each new activity entry, reads the corresponding CRDT log file bytes since last known offset
3. Sends a `sync-batch` frame with the new bytes
4. Waits for an `ack` from the peer
5. Updates `ssh_link_watermarks`

### nc-sync-agent

`nc-sync-agent` is the notecove CLI itself:

```
ssh user@remote notecove sync-agent
```

`notecove sync-agent` is a new subcommand that:

1. Connects to the local headless daemon via Unix socket
2. Reads binary frames from stdin, proxies them to the daemon's `/sync/*` HTTP endpoints
3. Writes binary frame responses from the daemon back to stdout

The headless daemon exposes HTTP endpoints under `/sync/`:

- `POST /sync/receive-batch` — write received SD bytes
- `GET /sync/pending-batch?sd={sdId}&since={seq}` — get new data to send to Mac
- `POST /sync/ack` — record ACK watermark
- `POST /sync/cmd` — handle a forwarded command (e.g., open)

### Heartbeat and Automatic Reconnection

`notecove link` sends a `ping` frame to each remote every 10 seconds. If no `pong` is received
within 30 seconds, the connection is declared dead and the SSH sub-process is torn down.

`notecove link` then enters a reconnect loop for that remote, retrying with exponential backoff:
5 s → 10 s → 20 s → 40 s → 60 s (cap). Each attempt spawns a fresh SSH sub-process to the same
remote. The loop runs indefinitely — `notecove link` never exits due to a connection failure.

This makes Mac sleep/wake fully transparent: when the Mac wakes and its network interfaces come
back up, the next retry attempt succeeds, the handshake runs, and both sides catch up from their
watermarks. No user action is required.

**When the Mac desktop is not running** (e.g., `notecove link` starts before the desktop app is
launched), the reconnect loop waits until the Mac socket becomes available.

### Reconnection and Catchup

When `notecove link` reconnects after a gap:

1. Both sides send a fresh `handshake` with their persisted watermarks (all SDs)
2. Each side computes the delta since the ACKed watermark per (SD, instance) and sends `sync-batch` frames
3. After both catchup streams are exhausted, normal background polling and heartbeat resumption resumes

For gaps of hours (commute scenario), the catchup may take a few seconds depending on the volume
of changes. The existing incremental-sync machinery processes received files efficiently.

---

## Component 3: Event Streaming (Mac → Remote Near-Real-Time Path)

### Motivation

The background poller (5-second default) is too slow for the interactive scenario where the
developer edits a note and types `continue` within seconds. The event streaming path reduces
Mac → remote latency to ~100–500 ms.

### Mechanism

The Mac's `notecove link` process subscribes to the Mac desktop's SSE event stream:

```
GET /events
Accept: text/event-stream
```

(This is the existing EventBus SSE endpoint documented in `ADR/integration/event-system.md`.)

When the Mac desktop emits a `note.modified` or `task.modified` event, `notecove link`:

1. Receives the SSE event (within ~10 ms of the write)
2. Reads the CRDT log file bytes for that item since the last ACKed offset **for each remote**
3. For each connected remote, sends an immediate `sync-batch` frame (bypassing the 5-second poll
   interval for that item)
4. The remote receives the frame, writes the bytes, triggers incremental sync for that item

### Latency Breakdown (LAN scenario)

| Step                                            | Typical Latency |
| ----------------------------------------------- | --------------- |
| Mac write → EventBus fires                      | < 10 ms         |
| EventBus → SSE delivery to `notecove link`      | < 10 ms         |
| `notecove link` reads CRDT delta from SD        | < 5 ms          |
| SSH transmission (LAN)                          | 10–50 ms        |
| Remote writes bytes + triggers incremental sync | 20–50 ms        |
| **Total**                                       | **~50–125 ms**  |

For WAN (e.g., remote VPS or distant Mac mini): SSH hop adds 50–150 ms; total typically
100–350 ms.

### The Race Window

If the developer types `continue` faster than the event-streaming path delivers (< ~100 ms on
LAN), the remote daemon may serve stale data for that note.

**Accepted behavior (default):** The race window is typically < 100 ms. Human switching time
between "stop typing in NoteCove" and "type `continue` in a terminal" is almost always > 500 ms.
The race is documented and accepted for the default path.

**Mitigation (`--fresh` flag):** For agent workflows where deterministic freshness is required:

```
notecove note show {noteId} --fresh
```

`--fresh` triggers a synchronous pull from the Mac before returning: the remote daemon sends a
`sync-request` to the Mac via the link channel, the Mac pushes the current delta for that item,
the remote applies it, then serves the read. Adds ~50–300 ms of latency but guarantees the latest
version.

### Items Excluded from Event Streaming

Singleton items (folders, projects, virtual folders) flow via the background poller only.

---

## Component 4: `notecove open` Forwarding

### Current Behavior

`notecove open {noteId}` sends a request to the local instance's `/instance/open-file` endpoint,
which focuses the main window and navigates to the note.

### Headless Behavior

When the remote headless daemon receives an `open` request:

1. **If `notecove link` is active (link channel is connected):** The daemon sends a `cmd:open`
   frame over the sync channel to the Mac. The Mac's `notecove link` process receives it and
   makes an HTTP request to the Mac desktop's `/instance/open-file` endpoint. The note opens on
   the developer's Mac.

2. **If no link is active (disconnected):** The daemon returns the note's title and ID as plain
   text — a no-op for the UI layer.

### `cmd` Frame Details

Header:

```json
{ "type": "cmd", "command": "open", "params": { "noteId": "abc123..." } }
```

The Mac's `notecove link` process handles `cmd:open` by calling:

```
POST http://unix:{macSocketPath}/instance/open-file
{ "id": "abc123..." }
```

No additional auth — the `notecove link` process already holds a valid bearer token from the Mac's
`.notecove` config.

---

## Component 5: Setup and Configuration Flow

### One-Command Setup (from Mac)

```
notecove serve --install-headless --ssh user@remote [--binary /path/to/local-build]
```

This extends the existing `notecove serve` flow. It:

1. Detects the remote platform via `uname -s` + `uname -m`
2. Obtains the binary for the remote platform — either:
   - **Default:** downloads the official NoteCove release from the release server (cached at
     `~/.local/lib/notecove-releases/{platform}-{arch}/`; reused across multiple remotes of the
     same platform)
   - **`--binary <path>`:** uses the specified local file (AppImage, `.app` bundle, or unpacked
     directory) instead of downloading. No internet access required. Useful for pre-release
     testing or air-gapped setups.
3. Uploads the binary to the remote via SSH/rsync
4. Performs a first-run SD bootstrap: full rsync of all configured Mac SDs to the remote
   (`rsync -az {sdPath}/ user@remote:{dataDir}/{sdId}/`)
5. Copies the `.notecove` auth config to the remote (same as `--with-auth`)
6. Writes the systemd unit file (Linux) or launchd plist (macOS) with the correct environment
   variables (NOTECOVE_HEADLESS, NOTECOVE_PROFILE_ID, SD paths)
7. Enables and starts the service
8. Waits for the daemon to register in the instance registry
9. Prints instructions for starting the sync link

**Bootstrap rsync is always full:** The remote's SD needs unpredictable items (not just recent
ones), so the bootstrap does a complete rsync of the Mac's SD directory. This is a one-time cost;
subsequent syncs use the SSH link's delta mechanism.

**Network requirements:** The remote machine requires only SSH connectivity — it never contacts
the release server or any external service. All downloading happens on the Mac; the binary and SD
data reach the remote exclusively over SSH. This means network-constrained VMs (no outbound
internet, private subnets, etc.) work without any special configuration.

### Auth for the Headless Daemon

The headless daemon uses the **same shared secret** as the existing `.notecove` auth config
(copied by `--with-auth`). No interactive approval is required — the secret was already approved
when `notecove init` ran on the Mac.

### Starting the Sync Link

After setup, start the sync link from the Mac:

```
notecove link --ssh user@remote [--ssh user2@remote2 ...]
```

Multiple remotes can be specified on the same command. This is a long-running process; run it in a
tmux or screen session.

`notecove link` reconnects automatically when SSH connections drop (Mac sleep/wake, network
blips). No manual intervention is needed after the initial `notecove link` invocation.

---

## `notecove serve` vs. Headless + Link

These two modes are **alternatives**, not complements:

| Mode                              | When to Use                                                                                                      |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `notecove serve --ssh`            | Lightweight proxy; no local storage on remote; requires Mac desktop running; remote CLI dies when disconnected   |
| Headless daemon + `notecove link` | Autonomous remote operation; full read/write when disconnected; near-real-time bidirectional sync when connected |

Do not run both simultaneously for the same profile on a remote. Two registry entries for the same
profileId would cause the CLI to connect to whichever it discovers first, producing unpredictable
behavior.

**Migration path:** stop `notecove serve`, run `notecove serve --install-headless`, switch to
`notecove link`.

---

## Failure Modes

### Link Drops (SSH Disconnects)

- Remote daemon continues operating with its local SD. All CLI operations work.
- Writes on the remote accumulate locally; reads serve the last-known state.
- Mac → remote changes (user edits) are not visible on the remote until the link reconnects.
- Remote → Mac changes (agent writes) are not visible on the Mac until the link reconnects.

`notecove link` detects the dead connection via heartbeat timeout and retries automatically with
exponential backoff. On reconnect: watermark-based delta sync catches up both sides.

### Remote Daemon Crash

systemd/launchd restarts the daemon. The daemon performs a warm start from the local SQLite DB.
In-flight writes at the crash instant may be lost; the Mac will push those updates again on the
next sync batch (CRDT idempotency guarantees safety).

### Mac Desktop Not Running

`notecove link` cannot connect to the Mac desktop's Unix socket. It retries continuously with
exponential backoff until the desktop app is running. The remote continues operating locally.

### Diverged State (Long Disconnection)

If the Mac and remote both modify the same note during disconnection, CRDT semantics guarantee
convergence on reconnect. No user intervention required. Deletion conflicts resolve via the
existing deletion-log vector clock mechanism (see `ADR/storage/sync-coordination.md`).

### Remote SD Disk Full

The remote daemon logs an error and stops accepting writes. The developer must free disk space and
restart the daemon.

### Remote Machine Destroyed

Re-run `notecove serve --install-headless` to bootstrap a new machine. Any unsynced remote writes
that were not pushed to the Mac before destruction are lost — the remote SD has no iCloud backup.

---

## Open Questions (for Implementers)

1. **`{dataDir}` path convention:** The exact base data directory on the remote is TBD — whether
   to use `~/.notecove.d/`, `~/.config/Notecove/` (Electron default on Linux), or another path.
   All other paths in this document are expressed relative to `{dataDir}` and will resolve once
   this is decided.

2. **Electron on Linux without a display:** Electron 29+ can run without X11 via `--headless` or
   with `DISPLAY=` empty, but behavior varies by platform and version. The implementation must
   verify support on the target Linux distros (Ubuntu 22.04+, Debian 12+). If not supported, a
   virtual framebuffer (`Xvfb`) may be required.

3. **`notecove link` auto-start on Mac login:** The process auto-reconnects on SSH failure but
   still requires a manual start after a Mac reboot. A future enhancement would wrap it in a
   launchd agent so it starts automatically on login.

4. **Media/attachment sync:** Attachment files (images, PDFs, etc.) stored at
   `{SD}/notes/{shard}/{noteId}/attachments/` and `{SD}/tasks/{shard}/{taskId}/attachments/` are
   **not covered by this design**. A separate design is required (see NOTE-6s9). This is
   prioritized as a near-term follow-up — SD items that don't replicate at all are not acceptable
   beyond the very short term.

---

## Future Testing Requirements

When implementation begins, the following test strategies are required (see `ADR/testing/README.md`
for patterns):

| Strategy                              | What to Test                                                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Unit tests**                        | Binary frame parser/serializer; watermark table operations; headless daemon startup (no window created); `notecove sync-agent` message routing              |
| **Multi-instance**                    | Two Electron instances (one headless) with no shared filesystem, syncing only via the SSH link mock; verify both SDs converge after N writes from each side |
| **Multi-instance (disconnected)**     | Remote writes N notes while link is down; reconnect; verify Mac receives all N; verify watermarks are correct                                               |
| **Multi-instance (multiple remotes)** | Two remote headless instances + one Mac; each remote writes concurrently; verify all three converge                                                         |
| **Sloppy-sync adapted**               | Use the SSH link mock transport with simulated drops, reorders, and reconnects; verify CRDT convergence                                                     |
| **CRDT inspection**                   | After round-trip sync, inspect CRDT log files on both sides; verify single-writer invariant; verify Y.Doc state matches on both sides                       |
| **Event streaming timing**            | Measure Mac write → remote visibility latency; assert < 500 ms on LAN                                                                                       |
| **Race window with `--fresh`**        | Verify `notecove note show --fresh` returns the latest Mac version even when called within 50 ms of a Mac write                                             |

---

## Suggested Implementation Phases

1. **Headless Electron mode** (self-contained; no sync yet)
   - `NOTECOVE_HEADLESS=1` + `NOTECOVE_PROFILE_ID` detection in main process
   - Skip window creation; keep CLI server + full SD stack + profile/SD config from env vars
   - systemd unit and launchd plist templates
   - Test: daemon starts, registers, serves CLI requests for notes/tasks

2. **Binary frame protocol and `notecove sync-agent`**
   - Binary frame parser/serializer (shared library used by both Mac and remote)
   - `notecove sync-agent` subcommand (thin stdio → HTTP bridge)
   - `/sync/*` endpoints on the headless daemon
   - `ssh_link_watermarks` table
   - Test: two local daemon instances sync via a mock pipe

3. **`notecove link` command** (background poller, multi-remote)
   - Long-running Mac process; one SSH sub-process per remote
   - Background 5-second poller for all SDs
   - Reconnection and catchup
   - Test: background sync convergence with simulated disconnect; two remotes concurrently

4. **Event streaming** (Mac → remote near-real-time)
   - `notecove link` subscribes to Mac desktop SSE
   - On `note.modified` / `task.modified`: immediate sync push to all connected remotes
   - Test: event-driven path delivers in < 500 ms

5. **`notecove open` forwarding**
   - `cmd:open` frame over link channel
   - Daemon's `/instance/open-file` routes to Mac when link is active
   - Test: VM CLI `notecove open {noteId}` opens note in Mac desktop

6. **`notecove serve --install-headless`**
   - Platform detection, release download and cache, binary upload, SD bootstrap rsync
   - systemd/launchd service install
   - End-to-end setup test

7. **`--fresh` flag on read commands**
   - `notecove note show --fresh`, `notecove task show --fresh`
   - Synchronous pull via link channel
   - Test: race-window test passes with `--fresh`

8. **Media/attachment sync** (separate design — see NOTE-6s9)
