---
status: active
date: 2026-10-23
tags: [architecture, link, sync, ssh, local-fs, remote, transport]
---

# Storage Directory Link Architecture (SSH + Local-fs Replication)

> **2026-10-23 rewrite.** This ADR originally described headless-daemon-centric remote access
> (an Electron process running on the remote with no window, reachable only via a sync link paired
> with that daemon). That coupling has been removed. `notecove link` / `notecove sync-agent` are now
> fully standalone: neither side needs any notecove app, headed or headless, running at all — the
> sync agent talks directly to the SD's file tree via plain read/write functions. The previous
> design's headless-daemon and `notecove open`-forwarding components are retained below only as a
> historical record of work now deferred to other tickets; see the "Deferred Components" section.
> Use `git log` on this file for the full pre-rewrite text if needed.
>
> **2026-10-24 correction.** The pre-rewrite design's SSE-subscription-based "event streaming"
> component (Mac desktop app pushes on its own `/events` stream) and this ticket's own
> originally-planned `--fresh` CLI flag (synchronous on-demand pull via a local control channel to
> an already-running `notecove link` process) have both been scrapped in favor of one simpler
> mechanism: `notecove link` and `notecove sync-agent` watch their own local SD directly via
> `fs.watch`, with no desktop app or event-streaming endpoint involved on either side. See
> "Component: File-Watch-Triggered Proactive Push" below; the old SSE design is preserved under
> "Deferred Components" for history, and the `--fresh` design has been removed from this document
> (see `git log -p` for the removed text).

## Problem Statement

NoteCove stores each Space in a plain-file **storage directory (SD)**, normally kept in sync
across a user's own devices via iCloud/Google Drive. There is no way to replicate an SD to a
machine or path **outside** that cloud-sync mechanism — e.g. to a remote Linux VM with no cloud
client, or to a second local cloud-storage provider on the same Mac (iCloud Drive and Google Drive
both mounted locally, each wanting an independent copy for redundancy).

**Two use cases, one mechanism:**

1. **Cross-machine (SSH):** A remote machine (Linux VM, Mac mini) has no access to the user's
   iCloud/Google Drive. `notecove link --ssh user@host` replicates one or more SDs to/from that
   machine over an SSH connection, using `notecove sync-agent` as the remote-side peer.
2. **Same-machine (local-fs):** Two paths on one machine (e.g. an iCloud Drive folder and a Google
   Drive folder) should mirror each other, each acting as an independent backup/redundancy copy.
   `notecove link --local <path>` replicates against a second local path directly, no network
   transport involved.

Both cases are driven by the same CLI tool and the same underlying `Transport` abstraction —
only the transport implementation differs (`ssh-frame` vs. `local-fs`).

**Standalone requirement:** `notecove link` and `notecove sync-agent` require **no notecove app
process, headed or headless**, running on either side. `notecove sync-agent` reads and writes the
remote SD's file tree directly (see "notecove sync-agent" below) — it is not a thin proxy to a
running daemon's HTTP API. A user or agent may optionally install a headless daemon (via
`notecove install-headless --ssh host`, shipped — formerly tracked as GH issue #33) to also run on
a remote machine for interactive CLI access, but that is an independent concern, not a dependency
of replication.

**Scope:**

- Multiple remote machines/paths per Mac are a hard requirement (star topology: one `notecove
link` process, many `--ssh`/`--local` destinations via repeated flags, or via a `--config` file
  for multiple SDs — see "Multi-SD Configuration" below).
- Media/attachment files are in scope from the start — replicated as plain file bytes alongside
  CRDT logs, not deferred to a follow-up design.
- True mesh/multi-hop relay (a remote re-forwarding to a third machine) is explicitly out of
  scope — each hop is the user's own responsibility to run as a separate `notecove link`
  invocation.
- Headless daemon mode and `notecove open` command forwarding to a headed peer are out of scope
  for this design (see "Deferred Components"). Near-real-time propagation, however, **is** in
  scope: `notecove link` and `notecove sync-agent` watch their own local SD's activity-log
  directory directly via `fs.watch` and proactively trigger a sync pass on change, with the
  periodic background poll kept only as a backstop (see "Component: File-Watch-Triggered
  Proactive Push"). This has no dependency on any desktop app or event-streaming endpoint — it
  works identically when `notecove sync-agent` is the only notecove process on a machine.

---

## Architecture Overview

### Cross-machine (SSH transport)

```
┌──────────────────────────────────┐          ┌──────────────────────────────────┐
│  Machine A                        │          │  Machine B (remote)               │
│                                    │   SSH    │                                    │
│  notecove link --ssh user@B  ─────┼─────────>│  notecove sync-agent (stdio)       │
│       (one SSH sub-process/peer)  │<─────────┼─────                               │
│            │                      │          │            │                       │
│            ▼                      │          │            ▼                       │
│  SD/{sdId}/                       │          │  SD/{sdId}/                        │
│    notes/ tasks/ activity/        │          │    notes/ tasks/ activity/          │
│    deleted/  attachments/         │          │    deleted/  attachments/           │
└──────────────────────────────────┘          └──────────────────────────────────┘
```

Neither side runs any other notecove process. `notecove link` spawns `ssh user@B notecove
sync-agent` as a child process per remote; the SSH stdio channel carries the binary frame
protocol (Component 2). `notecove sync-agent` on the remote reads/writes its local SD tree
directly (Component 3) — there is no daemon, no HTTP server, no window.

### Same-machine (local-fs transport)

```
┌──────────────────────────────────────────────────────────────┐
│  One machine                                                   │
│                                                                  │
│  notecove link --local /path/to/other-sd                        │
│       (in-process local-fs Transport, no network)               │
│            │                                     │               │
│            ▼                                     ▼               │
│  SD A: ~/Library/.../iCloud Drive/{sdId}/   SD B: ~/Google Drive/{sdId}/ │
│    notes/ tasks/ activity/ deleted/              notes/ tasks/ activity/ deleted/ │
└──────────────────────────────────────────────────────────────┘
```

Both paths are read/written in-process by the same `notecove link` invocation — no subprocess, no
framing is strictly required (though the `local-fs` Transport still implements the same interface
as `ssh-frame` for symmetry; see "Transport Abstraction").

### Multi-SD, mixed-transport (star topology via `--config`)

One `notecove link --config <file>` process can manage several SDs at once, each with its own
independent destination list, transports mixed freely:

```
notecove link --config link.json
│
├── SD "main"   -> local-fs -> ~/Google Drive/{sdId}/          (backup copy, same machine)
└── SD "backup" -> ssh-frame -> user@linux-vm:{sdPath}          (remote agent machine)
```

Running N separate `notecove link` processes (one per SD, using the flags above) remains an
always-available alternative; `--config` is the convenience layer for doing it from one process.
See "Multi-SD Configuration" below for the schema and isolation requirements.

---

## Foundational Decision: Shared sdId, File-Copy Transport

### SD Identity

Both sides of a link use the **same `sdId`** for a given SD. From the CRDT layer's perspective
they are two instances accessing the same storage directory — the same relationship a Mac and an
iPhone share when both access an iCloud-backed SD.

This decision is critical because:

- **No new conflict-resolution logic.** CRDT files are single-writer: each instance authors files
  under its own `instanceId`. Both sides' files coexist cleanly in the same SD tree.
- **Activity logs are already per-instance.** Each side reads the other's activity log as a peer
  instance, exactly as it would read an iPhone's activity log. No new discovery mechanism needed.
- **Deletion log vector clocks work as-is.** Deletion conflicts resolve via the existing vector
  clock mechanism in `sync-coordination.md`.
- **The incremental-sync machinery already handles this.** Once a peer's CRDT files and activity
  log entries are present (delivered via the link's Transport instead of iCloud), the normal
  SDWatcher and activity monitor process them identically to iCloud-delivered files.

### File-Copy Transport (not Y.Doc Apply)

The link copies **raw SD file bytes** — it does not apply CRDT deltas to a Y.Doc and re-encode
them. Concretely:

- CRDT log file segments (new bytes appended to `{instanceId}.{timestamp}.crdtlog` since last
  watermark)
- Activity log tails (new lines in `{profileId}.{instanceId}.{timestamp}.log` since last
  watermark)
- Deletion log entries (new lines in `{profileId}.{instanceId}.{timestamp}.log` under `deleted/`)
- Attachment/media files under `attachments/` (whole-file copy; no delta — these are
  content-addressed and immutable once written)

The receiver writes received bytes into the **exact same SD path structure** as on the sender.
After writing, the receiver's normal incremental-sync path processes the new data.

This preserves the single-writer invariant from `ADR/storage/peer-received-updates.md`: the CRDT
files retain their original `instanceId` authorship tags. The receiver never creates a new CRDT
log file to hold another instance's updates.

**Encryption transparency — corrected (2026-10-23):** when an SD is encrypted at rest (NCE1
format, see `ADR/security/encryption-at-rest.md`), the _wire-level copy_ of CRDT/activity/
attachment file bytes is transparent to encryption — no decrypt/re-encrypt step in transit, and
the `ssh-frame` Transport never needs the peer's key to move those bytes. But this does **not**
mean the sync-agent/Transport layer is encryption-blind end-to-end:

- **Selective discovery requires decryption.** `notecove link`/`notecove sync-agent` decide
  _which_ CRDT log segments and attachments changed by reading the activity log for the SD they
  serve. Activity logs are NCE1 content — they are not on the plaintext allowlist
  (`ADR/security/encryption-at-rest.md`, "Plaintext allowlist") — so discovering what to send
  requires decrypting the local activity log with that SD's content key; it cannot be done by
  scanning raw bytes.
- **Torn-tail detection requires the key.** In a "sloppy sync" deployment — some other mechanism
  (iCloud Drive, Google Drive's own client, etc.) moves SD files between machines outside
  `notecove link` entirely — a reader can observe a partially-written file. The same NCE1 read
  rules the desktop app already follows apply here: an incomplete final frame (short read) is a
  torn tail and is dropped/reported; a complete-but-tag-invalid final frame is tolerated as a torn
  tail only once the key has been verified by an earlier frame, otherwise it's an error
  (`ADR/security/encryption-at-rest.md`, "Format: NCE1"). Making that call requires the key —
  without it, a reader cannot tell a benign torn tail apart from genuine corruption.

So: **the Transport layer never needs the _peer's_ key** (nothing is decrypted or re-encrypted
mid-flight, and a Transport never touches an SD it doesn't itself own), but **`notecove
sync-agent` and `notecove link` each need their own local SD's content key** to read that SD
correctly — the same requirement any other SD reader has. See "Key Access for Standalone
Processes" below.

**Physical vs. logical access — two separate code paths (added 2026-10-23, Phase 3 re-critique).**
The paragraphs above describe _what_ needs the key; they do not by themselves guarantee "no
decrypt/re-encrypt in transit," and a literal reading of "all direct read/write functions go
through the `EncryptingFileSystemAdapter`" (as C1/C2's task bodies originally said) produces
exactly the forbidden pipeline: `EncryptingFileSystemAdapter` presents **plaintext logical
offsets** (`ADR/security/encryption-at-rest.md`, "Logical Offsets") — reading through it yields
decrypted bytes, and writing through it re-encrypts with a **fresh** nonce/salt. Using it for the
actual wire payload would mean the sender decrypts, the plaintext transits inside `sync-batch`
frames, and the receiver re-encrypts into a **different physical ciphertext file** at the same
path — not a byte-for-byte copy, and a security regression (plaintext briefly on the wire/in a
frame buffer). To avoid this, `sync-agent`/`link` implement **two distinct access paths** against
the same SD:

1. **Logical (decrypting) path** — goes through `EncryptingFileSystemAdapter`. Used _only_ to
   _understand_ the SD: reading the activity log to discover which byte ranges changed, and
   reading far enough into a CRDT log segment to classify a final frame as a benign torn tail vs.
   corruption. This path's output (an understanding of _what_ changed and _whether a tail is
   valid_) never itself becomes wire payload.
2. **Physical (raw) path** — plain `fs` read/write at physical byte offsets, no decryption, no
   re-encryption. Used for the actual bytes placed into a `sync-batch` frame and the actual bytes
   the receiver writes to disk. The receiver's physical write is a pure byte copy into the same
   path, preserving the original NCE1 header/salt/nonce/tag exactly as the sender had it — which is
   what makes it a true file-copy transport rather than a decrypt/re-encrypt relay.

C1/C2 (direct SD read/write functions) and D1/D2 (local-fs Transport) must each expose both paths
as distinct functions, and the wire-payload/receiver-write code must call _only_ the physical
path. This is a correctness requirement for the first failing tests in C1/D1, not an implementation
detail to discover later — TDD on the wrong model here would bake in the forbidden pipeline before
anyone notices.

**Torn-tail handling generalizes beyond encryption (added 2026-10-23, Phase 3 re-critique).** The
NCE1 AEAD-tag check above is encryption-specific, but the underlying problem — a reader observing
a partially-written file because some other mechanism (iCloud Drive, Google Drive, `--local`'s
sloppy-sync fixtures) copied it mid-write — applies identically to **plaintext SDs**. That general
case already has an established fix: `ADR/storage/activity-log-consumption.md`'s Key Invariant
(don't treat an activity-log entry as "done" until the CRDT log's own vector-clock sequence
actually reflects it, because append-only files can be read mid-sync). `sync-agent`/`link` must
reuse that verified-consumption pattern for **every** SD, encrypted or not — the NCE1 tag check is
an _additional_, encryption-specific defense layered on top (it can catch a corrupt-but-length-
plausible final frame that a sequence check alone might not), not a replacement for it. A plan that
only wires up NCE1-aware torn-tail logic and never requires the general sequence-verification
pattern for plaintext SDs would leave the plaintext case exposed to exactly the same class of bug
under sloppy-sync (D4).

---

### Key Access for Standalone Processes

Per the "no notecove app process on either side" requirement, `sync-agent`/`link` cannot depend
on `SdKeyService` (`packages/desktop/src/main/storage/sd-key-service.ts`) — it is Electron-main-
process-only (depends on `safeStorage`) and lives in `packages/desktop`. Research into the
existing code (2026-10-23) found:

- `packages/cli`'s `sd unlock`/`lock`/`status` are thin HTTP clients against a **running desktop
  app's** `cli-server.ts`; they have no local crypto code and are useless standalone.
- `SdKeyService` already defines a `KeySource` interface ("a non-interactive source of content
  keys... leaves room for headless unlock") but **it has zero implementations anywhere in the
  codebase** — it's aspirational, not usable as-is.
- `packages/admin-cli` has the one existing standalone pattern: `resolveSecret()`
  (`sd-access.ts`) reads a passphrase or recovery key from `--passphrase-stdin` /
  `--recovery-key-stdin` / the `NOTECOVE_SD_PASSPHRASE` env var (never argv, to avoid shell-
  history/process-listing leaks), then `attachSdAccess()` (`sd-session.ts`) builds a
  `NodeCryptoProvider` + `SdKeyRegistry` + `EncryptingFileSystemAdapter` in-process from that
  secret — no Electron dependency.

**Decision:** `notecove link`/`notecove sync-agent` reuse the admin-cli secret-resolution pattern
(not `SdKeyService`/`KeySource`), since it has no Electron dependency. The secret is supplied once
per encrypted SD at process startup (same `--passphrase-stdin`/`--recovery-key-stdin`/
`NOTECOVE_SD_PASSPHRASE` conventions as admin-cli) and the derived content key is held in memory
for the process's lifetime — admin-cli's pattern has no cross-invocation persistence because its
commands are one-shot, but `sync-agent`/`link` are long-running, so "resolve once at startup, keep
in memory" is the natural extension, not a new caching mechanism. An unencrypted SD needs no
secret. Managing several SDs (multiple `--ssh`/`--local` destinations for one SD, or multiple SDs
via the Phase I `--config` file) may require a secret per SD if they use different passphrases.

**Native keystore as a preferred source (added 2026-10-23, user feedback).** Before falling back
to the stdin/env conventions above, `sync-agent`/`link` probe for a native OS keystore and prefer
it when present: Linux Secret Service (libsecret over D-Bus) or macOS Keychain. This is a genuine
**probe, not an assumption** — a bare headless Linux VM with no logged-in desktop session
typically has no Secret Service provider running at all (gnome-keyring/kwallet need an unlocked
login session to expose the D-Bus service), so the realistic beneficiaries are a Mac-mini-as-remote
(Keychain, logged-in session) or a Linux box that happens to run a standalone keyring daemon — not
the common bare-VM case. The fallback chain, in order: (1) native keystore lookup for this SD's
secret, if a provider is detected as actually running; (2) `--passphrase-stdin` /
`--recovery-key-stdin` / `NOTECOVE_SD_PASSPHRASE` (existing admin-cli convention); (3) interactive
prompt if attached to a TTY and neither above is supplied. After a secret is resolved via (2) or
(3) and a keystore provider is present, offer to store it in the keystore for next time (opt-in,
not automatic) — this is additive convenience, not a new bespoke credential store, since it only
writes to the OS's own existing secret storage.

**Consequence for an always-running process:** restarting `notecove link` (crash, reboot, manual
restart) requires the secret to be resupplied _only when no native keystore holds it_ — there is no
persisted unlock across process restarts for the stdin/env path. When a native keystore is
available and holds the SD's secret (pre-existing, or stored via the opt-in offer above), restart
resolves it automatically from the keystore with no user interaction, closing most of this gap
without a new persistence mechanism. The persistent headless daemon (`notecove install-headless`,
shipped — formerly GH #33) would still be the natural place for a fuller `KeySource`
implementation (e.g. covering remotes with neither a keystore nor an interactive TTY available at
restart time).

---

## Transport Abstraction

`notecove link` and `notecove sync-agent` are built against a pluggable `Transport` interface with
two implementations:

| Transport   | Used by                         | Mechanism                                                                                                             |
| ----------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `ssh-frame` | `notecove link --ssh user@host` | One `ssh` child process per remote running `notecove sync-agent`; binary frame protocol over its stdio (Component 2). |
| `local-fs`  | `notecove link --local <path>`  | In-process file-copy against a second local SD path; no subprocess, no network (Component "Local-fs Transport").      |

### Failure-Signaling Contract

A Transport's errors must surface **per-instance** — a rejected promise or typed error from that
Transport instance's own `send`/`receive` methods — and must **never** manifest as a process-wide
uncaught exception. This is the foundation every isolation guarantee below depends on: without a
pinned-down failure convention, each orchestration layer (multi-remote, multi-destination,
multi-SD) would have to invent its own, and a single Transport implementation bug could crash the
whole `notecove link` process.

### Why This Matters More Than It First Appears

A single `notecove link` process can mix `ssh-frame` and `local-fs` destinations for one SD, and
the multi-SD config (below) extends this across SDs. `ssh-frame` destinations get _partial_
process-boundary isolation for free — the actual sync work for that remote happens inside its own
`ssh` child process, so many failure classes there can't directly corrupt the parent process's
heap. `local-fs` destinations get no such isolation: they run in the same Node.js event loop as
everything else in `notecove link`. An uncaught error or unhandled promise rejection in one
destination's sync loop — local-fs or the frame-parsing/handshake code that runs in the main
process even for `ssh-frame` remotes — must be caught and contained at the orchestration layer, or
it can crash the entire process and silently take down every other destination and every other SD
being managed by that process.

---

## Component: `notecove sync-agent` (Direct SD Access)

`notecove sync-agent` is a new CLI subcommand, run either locally (as the `local-fs` Transport's
peer, in-process) or remotely over SSH (`ssh user@remote notecove sync-agent`, as the `ssh-frame`
Transport's peer). It has **no dependency on any running notecove app**:

1. Resolves the target SD path(s) directly from its own config/args — no socket, no HTTP client.
2. Reads and writes SD files directly via a small set of functions (file read at offset, file
   append, directory listing, watermark get/set) shared with the `local-fs` Transport.
3. Speaks the binary frame protocol (Component 2) over stdio when running as the SSH-side peer.

There is no `/sync/*` HTTP server and no headless Electron process involved anywhere in this path.

**Not a general remote-CLI surface (added 2026-10-23, user feedback).** `sync-agent`'s job is
syncing its local SD's file tree — nothing else. It does not register an `InstanceRegistry` entry,
does not open a control socket, and does not dispatch arbitrary CLI commands. Running `notecove
link --ssh user@host` does **not** make `notecove note list` (or any other read/write command)
work when run _on_ `host` against that SD — there is no remote process backing it. That capability
already exists separately, as `notecove serve --ssh`: a tunnel that projects a _local_ desktop
app's `InstanceRegistry` entry onto the remote host (see
`website/src/content/features/remote-cli-access.md`) so a command typed on the remote reaches the
user's own desktop app back home. The two `--ssh` modes share only the `install-cli` provisioning
step (next section) — they are otherwise unrelated: one syncs an SD between two machines with no
app involved on either side, the other tunnels full CLI command dispatch to a single
already-running desktop app. `sync-agent` never touches the `InstanceRegistry` — its own
fs-watch-triggered push (see "Component: File-Watch-Triggered Proactive Push") talks only over the
already-open link channel, not through any registry or socket discovery mechanism.

---

## Component: `notecove install-cli` — Remote CLI Provisioning (added 2026-10-23, user feedback; revised 2026-11-11 — SEA binary, no Node dependency)

`notecove link --ssh user@host` works by having `notecove link` spawn `ssh user@host notecove
sync-agent` as a child process (see "Wire Protocol" below). That spawn silently assumes the
`notecove` CLI is already reachable on the remote. Nothing earlier in this design says how that
gets there. `notecove install-cli --ssh host` is a standalone command that closes that gap.

**Scope — provisioning only, not a service installer.** `install-cli` gets the `notecove` CLI onto
the remote as a single self-contained SEA (Single Executable Application) binary — no Node runtime
needed on the remote at all, since the binary embeds its own. It does **not** install or start any
persistent service (systemd unit, launchd plist, headless Electron daemon) — that was GH issue
#33's scope, now shipped as `notecove install-headless` (see plans/install-headless/PLAN.md). This
was a deliberate split from the old `notecove serve --install-headless` flow (Phase H2), which
conflated "get the CLI onto the remote" with "stand up and start a headless daemon" in one step.
`install-cli` is mode-agnostic: both `notecove
link --ssh` and `notecove serve --ssh --install-cli` depend on it as a shared prerequisite step, run
once per remote; `notecove install-headless`'s convenience symlink step depends on it too.

The detection/install logic lives in the shared module `packages/cli/src/lib/remote-cli-provision.ts`,
called by `install-cli`'s own command, by `serve.ts`'s `--install-cli` flag, and by
`install-headless`'s post-deploy symlink step — rather than each probing/installing the binary a
second, divergent way.

**Path caching for `link`'s repeated non-interactive invocations.** `serve --install-cli` runs its
remote probe once, at tunnel setup. `notecove link --ssh` is different — it needs to exec
`sync-agent` on the remote on every sync pass (backstop poll tick, plus every fs-watch-triggered
pass), for the life of a long-running process, and re-probing on every single one of those execs is
real, avoidable overhead.
So `install-cli` resolves the CLI's absolute path once and persists it in a small remote-side marker
file (`~/.notecove/remote-install.json`, `{ "cliPath": "..." }`). `notecove link`'s long-running,
per-sync-pass SSH invocations of `sync-agent` then exec via that cached absolute path directly —
avoiding repeated probing on every single invocation. If the cached path later fails (`ENOENT` —
e.g. the binary was moved or removed), `link` re-resolves and refreshes the cached entry rather than
failing outright.

**Fail-fast dependency.** `notecove link --ssh` assumes `install-cli` has already been run for a
given remote. If the cached-path lookup fails and the remote probe also fails at connect time,
`link` fails fast with an explicit "run `notecove install-cli --ssh host` first" error rather than a
confusing raw exec failure. (`serve --ssh` has its own equivalent prompt/warn behavior via
`maybeInstallRemoteCli()`/`installCliOnRemote()` in `remote-cli-provision.ts` — unchanged by this
ticket.)

---

## Component: `notecove link` — Wire Protocol (`ssh-frame` Transport)

### Overview

`notecove link --ssh user@remote` opens one long-lived SSH connection **per remote machine** and
runs `notecove sync-agent` on each. The SSH stdio channel carries bidirectional binary-framed
messages. Multiple remotes run concurrently, each in its own SSH sub-process, orchestrated
independently (see "Failure Isolation" below).

### Framing

Binary length-prefixed frames:

```
┌─────────────────────────────────────────────────────────────────┐
│  4 bytes (uint32 BE)  │  header bytes (JSON)  │  payload bytes  │
│  total frame length   │                       │  (raw binary)   │
└─────────────────────────────────────────────────────────────────┘
```

The JSON header is always compact (no whitespace); the payload carries raw binary data (CRDT log
bytes, activity log text, attachment bytes) without base64 encoding, avoiding ~33% overhead for
binary transfers.

### Message Types

| Type                  | Direction | Header fields                                                                                                                                                                                                  | Payload                                           |
| --------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `handshake`           | both      | `type`, `instanceId`, `sdIds[]`, `watermarks`                                                                                                                                                                  | none                                              |
| `sync-batch`          | both      | `type`, `sdId`, `files[]` (path+offset+len), `dirs[]` (SD-relative empty-leaf-directory paths, re-offered every batch — see gh#111 Phase 1)                                                                    | CRDT/activity/deletion/attachment bytes           |
| `ack`                 | both      | `type`, `watermarks`                                                                                                                                                                                           | none                                              |
| `sync-request`        | both      | `type`, `sdId` — forces an immediate out-of-band sync pass ahead of the periodic poller; sent both on an fs-watch-detected local change and on the periodic backstop poll tick                                 | none                                              |
| `sync-response`       | both      | `type`, `sdId`, acknowledges a `sync-request` once the resulting `sync-batch`/`ack` exchange completes                                                                                                         | none                                              |
| `verify-request`      | both      | `type`, `sdId`, `includeHashes?` (opt into a per-file sha256; default compares path+size only) — gh#111 Phase 3                                                                                                | none                                              |
| `verify-response`     | both      | `type`, `sdId`, `files[]` (`ManifestEntry`: path, size, `hash?`), `dirs[]` (empty-leaf-directory paths, same convention as `sync-batch.dirs`) — gh#111 Phase 3                                                 | none                                              |
| `diagnostic-request`  | both      | `type`, `sdId`, `paths[]` (SD-relative paths whose physical bytes are wanted; a path this side lacks is silently omitted from the response) — gh#111 Phase 5                                                   | none                                              |
| `diagnostic-response` | both      | `type`, `sdId`, `watermarks` (this side's `buildLinkStatusReport()`), `crdtHealth` (this side's `notecove-admin crdt-health --json` stdout, verbatim), `files[]` (path+len, in payload order) — gh#111 Phase 5 | the requested paths' PHYSICAL bytes, concatenated |
| `ping` / `pong`       | both      | `type`                                                                                                                                                                                                         | none                                              |

(`event-push` and `cmd`/`cmd-result` message types from the pre-rewrite design are dropped — see
"Deferred Components".)

A peer that predates the `verify-request`/`verify-response`/`diagnostic-request`/
`diagnostic-response` frame types (gh#111 Phases 3 and 5) throws `MalformedFrameError` on
receiving one it doesn't recognize, exactly like any other unknown frame type — see "Process-Level
Crash Containment" below for why that error reaching a single connection's frame-processing loop
never crashes the whole `notecove link`/`notecove sync-agent` process.

### Watermark Persistence

Each side maintains a `link_watermarks` table in its local SQLite database:

```sql
CREATE TABLE link_watermarks (
  peer_instance_id TEXT NOT NULL,
  sd_id            TEXT NOT NULL,
  activity_seq     INTEGER NOT NULL DEFAULT 0,
  deletion_seq     INTEGER NOT NULL DEFAULT 0,
  updated_at       INTEGER NOT NULL,
  PRIMARY KEY (peer_instance_id, sd_id)
);
```

(Renamed from `ssh_link_watermarks` — the table is transport-agnostic; `local-fs` links use it
identically to `ssh-frame` links.) On reconnect, the handshake is populated from this table so
both sides resume exactly where they left off, across all configured SDs.

### Sync Polling (Backstop Path)

While a link is active, each side runs a background poller (default interval: 30-60 seconds —
lengthened from the original 5s now that fs-watch, below, is the primary low-latency path) that,
per configured SD: reads the local activity log since the peer's last-ACKed sequence, reads the
corresponding CRDT log and attachment bytes since the last known offset, sends a `sync-batch`
frame, waits for `ack`, and updates `link_watermarks`. This exists purely as a backstop against a
missed fs-watch event (see "Component: File-Watch-Triggered Proactive Push") — e.g. an editor's
atomic-rename write pattern that some watchers miss, or a brief network blip.

### Component: Periodic Verify + Diagnostic Bundle Export (gh#111 Phases 3–5)

**Problem:** the file-copy transport above (and the backstop poller/fs-watch push) assumes every
change is eventually discovered and sent. In practice a side can drift — a missed fs-watch event
whose window the backstop poll also somehow missed, a bug in `collectAllSdPaths`, a destination
that silently stopped applying batches — with no built-in way to notice. Before this capability
existed, the only way to find directory/file-level divergence was manual inspection.

**Decision:** an opt-in, off-by-default periodic parity check, layered on top of the existing
sync machinery rather than replacing any of it:

- **`--verify-interval <duration>`** (e.g. `30m`, `1h`) makes `notecove link` additionally send a
  `verify-request` per configured SD on that cadence. `--verify-hash` (requires
  `--verify-interval`) opts the comparison into a per-file sha256 content hash; the default
  compares existence + size only, since hashing is expensive on a large SD. With no
  `--verify-interval`, none of this runs — no timer, no extra frames, identical behavior to
  before gh#111 Phase 3.
- The responding side's `handleVerifyRequest` builds an `SdManifest` (`buildSdManifest` in
  `sd-manifest.ts`) via the **physical (not logical/decrypting) access path** — see "Physical vs.
  logical access" above — excluding macOS noise files (`.DS_Store`, `._*`, `Icon\r`,
  `.Spotlight-V100`, `.fseventsd`, `.TemporaryItems`, `.Trashes`), and replies with a
  `verify-response`.
- **`VerifyMonitor`** (`sync/verify-monitor.ts`), one instance per linked SD, diffs the peer's
  manifest against a freshly-built local one (`diffSdManifests`) on each response. A clean diff
  does nothing. A mismatch schedules exactly one **recheck** after a delay (default 5s) rather
  than reacting immediately — a reader observing a torn tail mid-sync is expected, not
  exceptional (see "Torn-tail handling generalizes beyond encryption" above). If the recheck comes
  back clean, the episode is classified **`transient`** (data-in-motion, logged at low severity
  via `sync-link-event.ts`'s `verify` event, counts only, never paths). If the recheck still
  mismatches, it's classified **`confirmed`** — a real, persistent divergence.
- **`--verify-bundle-dir <path>`**, only meaningful alongside `--verify-interval`: on a
  `confirmed` mismatch, `handleConfirmedMismatch` (`diagnostic-bundle-trigger.ts`) fetches both
  sides' diagnostics in parallel — this side's own directly, the peer's via a
  `diagnostic-request`/`diagnostic-response` round trip (correlated by
  `diagnostic-request-correlator.ts`) — and calls `writeVerifyBundle` (`verify-bundle.ts`) to
  produce a single self-contained `.tar.gz` under that directory: a diff report, both sides'
  watermarks (`buildLinkStatusReport()` output) and `crdt-health --json`, full file listings, and
  **only the mismatched paths'** actual bytes, split by side under `mismatched-content/` — never a
  full SD copy. The archive is built under a `.tmp` name and atomically `rename()`d into place
  once `tar` exits, so a process polling the output directory can never observe a partially-
  written bundle.
- **Manual trigger:** sending `SIGUSR1` to a running `notecove link` process (only meaningful with
  `--verify-interval` set — otherwise nothing is listening on the response side, so the handler
  isn't even registered) immediately triggers a verify pass for every configured SD/destination,
  via the exact same code path (`RemoteLinkSession.triggerVerify`) the periodic timer itself calls
  — useful for interactively exercising a suspected mismatch without waiting out a long
  `--verify-interval`.
- **Diagnostic responder opt-in:** `handleVerifyRequest`/`onDiagnosticRequest` are wired per
  destination only when `--verify-interval`/`--verify-bundle-dir` are supplied; a peer receiving a
  `diagnostic-request` with no responder configured throws `DiagnosticUnsupportedError`.
- **`--verify-notify`** (gh#112, only meaningful alongside `--verify-interval` — fails fast at
  CLI-parse time otherwise): on a `confirmed` mismatch, fires a native desktop notification via
  `sync/desktop-notifier.ts` (`osascript` on macOS, `notify-send` on Linux; a no-op elsewhere),
  independent of and parallel to `--verify-bundle-dir`'s bundle export — both can be enabled
  together. The notification body carries only the mismatch counts (added/removed/changed) and the
  sdId, mirroring the `verify` event's own counts-only privacy design, since a notification can
  land on a lock screen or in Notification Center history. The notifier itself never throws or
  rejects (missing binary, no display server, unsupported platform are all swallowed internally);
  the `onConfirmedNotify` call site adds a second, independent `catch` that logs to stderr, so a
  notification failure can never take down the link session — the same two-layer guarantee
  `onConfirmedBundleExport` already has.

See `ADR/debugging/README.md` for the operational runbook: how to enable this, read a verify-event
log line, and interpret an exported bundle's contents on a machine with no direct SD access.

### Heartbeat and Reconnection

`notecove link` sends `ping` every 10 seconds; if no `pong` arrives within 30 seconds, the
connection is declared dead and the SSH sub-process is torn down. Reconnection retries with
exponential backoff (5 s → 10 s → 20 s → 40 s → 60 s cap), indefinitely, per remote. Each remote's
heartbeat/backoff state is independent of every other remote's — see "Failure Isolation."

---

## Post-Quantum Key Exchange (SSH Transport) (added 2026-12-24, PQ migration Phase 4)

**No new crypto code — delegated entirely to the system `ssh` binary.** The `ssh-frame`
Transport only shells out to the system's `ssh` binary (see "Wire Protocol" above); `notecove
link`/`notecove sync-agent` never negotiate a key exchange themselves. Post-quantum protection for
this transport is therefore a property of the `ssh` binary installed on both ends, not something
this codebase implements or can implement — there is no NoteCove-side KEX code to migrate.

**Already protected on a current OpenSSH.** OpenSSH has shipped the hybrid PQ key exchange
`sntrup761x25519-sha512` as a default-preferred algorithm since 9.0 (2022), and the
NIST-standardized hybrid `mlkem768x25519-sha256` since 9.9 (2024) — both rank ahead of classical
ECDH in OpenSSH's default algorithm preference order when both ends support them, with no
configuration needed. So once both the machine running `notecove link` and the machine running
`notecove sync-agent` (or the headless daemon) are on OpenSSH 9.0+, their connection already
negotiates a post-quantum-safe key exchange automatically — upgrading OpenSSH itself is the entire
migration for this transport. See `website/src/content/howto/access-remotely.md` and
`website/src/content/howto/set-up-headless-daemon.md` for the operator-facing recommendation to keep
OpenSSH current on both ends.

**Client-side warning, not enforcement.** Because the actual KEX algorithm is entirely the
operator's OpenSSH install, not something NoteCove can control or fix, `notecove link --ssh` and
`notecove serve --ssh` perform a one-time, non-fatal check of the local `ssh -V` version string at
startup and print a warning if it predates OpenSSH 9.9 (the version that added the
NIST-standardized `mlkem768x25519-sha256`): a client on 9.0–9.8 still gets the non-standard
`sntrup761x25519-sha512` hybrid, while anything older than 9.0 falls back to classical ECDH with no
post-quantum protection at all. This check is advisory only — it never blocks a connection, runs
once per process startup (not per sync pass), and says nothing about the remote side's version,
which this process has no way to see without actually connecting. It reuses the same
`SCRIPT_DIR`/version-probe style already established for other one-shot environment checks in this
codebase (e.g. `install-cli`'s remote-path probe, above) rather than introducing a new pattern.

---

## Local-fs Transport (Same-Machine Replication)

`notecove link --local <path>` replicates against a second local SD path with no network hop:

- No framing/subprocess is required in principle (both paths are locally readable/writable by the
  same process), but the implementation still conforms to the `Transport` interface (send/receive/
  failure-signaling contract) for symmetry with `ssh-frame` and so the same orchestration code
  (poller, watermarks, multi-destination isolation) works unmodified for both transports.
- Two independent writers, each with its own `instanceId`, each appending to its own CRDT/activity
  log files — the same single-writer model as any other peer relationship.
- Runs **in-process**, sharing the `notecove link` event loop — this is exactly why the
  failure-signaling contract and per-destination crash containment (above) matter: an uncaught
  error in one `local-fs` destination's sync loop must not take down the whole process.

---

## Multi-SD Configuration (`--config <file>`)

For a user managing several SDs on one machine, each with its own destination set (possibly mixed
transports — e.g. the main SD replicated via `local-fs` to a second cloud folder, another SD
replicated via `ssh-frame` to a backup host), `notecove link --config <file>` reads a config file
whose schema is a **list of entries**, each naming an SD and its own independent destination list:

```json
[
  {
    "sd": "main-sd-id",
    "destinations": [{ "type": "local-fs", "path": "/Users/me/Google Drive/notecove" }]
  },
  { "sd": "other-sd-id", "destinations": [{ "type": "ssh", "host": "user@backup-host" }] }
]
```

Running N separate `notecove link` processes (one per SD) remains an always-available
zero-extra-work alternative; `--config` exists purely as a one-process convenience.

### Failure Isolation — Two Independent Axes

1. **Per-SD isolation:** one SD's destinations failing must not affect another SD's destinations.
2. **Per-destination isolation within one SD's set:** one destination (an `ssh-frame` remote or a
   `local-fs` path) failing must not affect another destination belonging to the _same_ SD.

Both axes rely on the Transport failure-signaling contract above, and on each destination's sync
loop being individually wrapped so an uncaught error or rejected promise is caught and logged
locally rather than propagating to crash the shared process or any other destination's loop.

---

## Component: File-Watch-Triggered Proactive Push (added 2026-10-24, replaces `--fresh` and SSE)

**Problem:** the background poller alone means a peer's just-written change may not be visible
locally for a full poll interval. Two earlier designs tried to close this gap and both were
rejected:

- An on-demand `--fresh` CLI flag (`notecove note show --fresh`) that would synchronously pull
  from the peer before reading, reaching an already-running `notecove link` process via a new
  local control channel (`InstanceRegistry` `kind: "link"` entry + Unix socket). Rejected: it only
  helps the one invocation that happens to pass `--fresh`; every other read (and every other
  client, like the desktop app's own live view) still waits out the full poll interval. It also
  added a second local-IPC surface for no real gain.
- An SSE-subscription design (`notecove link` subscribes to the local desktop app's `/events`
  stream and pushes on `note.modified`/`task.modified`) — see "Deferred Components" below.
  Rejected: it depends on a desktop app being installed and running locally, which directly
  contradicts the standalone requirement (e.g. a bare remote machine running only `notecove
sync-agent`, no desktop app anywhere).

**Decision:** both `notecove link` (local side) and `notecove sync-agent` (remote or local-fs peer
side) watch their own local SD's activity-log directory directly via `fs.watch`/chokidar — no
desktop app, no SSE stream, no other notecove process required on either side. On detecting a
local change, the watching side immediately triggers a `sync-request`/`sync-response` exchange
over the **already-open** link channel (the same SSH stdio pipe or in-process local-fs channel
used by the background poller), instead of waiting for the next poll tick. Both directions benefit
automatically: whichever side writes first is the one whose watcher fires and pushes.

Rapid successive local writes are debounced into a single triggered sync pass rather than firing
one `sync-request` per file write. The periodic poll (see "Sync Polling (Backstop Path)") keeps
running at a lengthened interval purely as a safety net against a missed fs-watch event.

This requires no new local-IPC surface: the fs-watch trigger and the resulting `sync-request`/
`sync-response` round trip both happen entirely within the already-running `notecove link` /
`notecove sync-agent` process, over the channel it already owns.

---

## Deferred Components (Not Part of This Design)

The following were part of the pre-2026-10-23 design and remain useful ideas, but are explicitly
out of scope for this ticket. They are listed here only so a future implementer has a pointer to
where the prior thinking lives (`git log -p` on this file for the full pre-rewrite sections).

- **Headless Electron daemon** (`NOTECOVE_HEADLESS=1`, systemd/launchd install) — formerly tracked
  separately as **GH issue #33**, now shipped as `notecove install-headless`. `notecove
sync-agent`/`notecove link` have no dependency on it.
  Note (2026-10-23): the _provisioning_ half of the old `--install-headless` flow (getting the CLI
  - Node runtime onto the remote) has been extracted into this ticket's own `notecove install-cli`
    (see "Component: `notecove install-cli`" above) since Phase C's `--ssh` mode needs it regardless
    of headless-daemon status. The service-installer half (systemd/launchd unit, headless Electron
    startup) now ships as `notecove install-headless` (see plans/install-headless/PLAN.md), which
    calls `install-cli` as its own first step rather than reimplementing provisioning.
- **Event streaming via SSE subscription** (`notecove link` subscribing to a local desktop app's
  `/events` stream to trigger push) — superseded by "Component: File-Watch-Triggered Proactive
  Push" above, which achieves the same low-latency propagation without depending on a desktop app
  being present. Retained here only as a historical record.
- **`notecove open` forwarding** to a headed peer over the link channel — a future plugin
  concern, out of scope here.

---

## Failure Modes

### Link Drops (SSH Disconnects, or a `local-fs` Destination Becoming Unreachable)

- The unaffected side(s) continue operating with their local SD; all CLI operations work.
- Writes accumulate locally; reads serve the last-known state for that destination.
- Changes on either side of the dropped destination are not visible to the other until it
  reconnects — but **other destinations and other SDs managed by the same `notecove link`
  process are unaffected** (see "Failure Isolation").

`notecove link` detects a dead SSH connection via heartbeat timeout and retries with exponential
backoff, independently per remote. A `local-fs` destination whose path becomes unreadable (e.g. an
unmounted drive) is retried on the same poll cadence until the path becomes available again.

### Process-Level Crash Containment

An uncaught exception or unhandled promise rejection inside one destination's sync loop —
especially likely for `local-fs` destinations, which share the process event loop with everything
else — must be caught and logged at that destination's boundary, never allowed to propagate and
crash the shared `notecove link` process. This is validated directly (not just inferred from
timing isolation) by dedicated test scenarios — see "Future Testing Requirements."

### Diverged State (Long Disconnection)

CRDT semantics guarantee convergence on reconnect for both transports. Deletion conflicts resolve
via the existing deletion-log vector clock mechanism (see `ADR/storage/sync-coordination.md`). No
user intervention required.

### Destination Disk Full

The affected destination's sync loop logs an error and stops making progress for that destination
only; other destinations continue. The user must free disk space; the destination resumes once
space is available (watermark-based resume, no data loss for already-ACKed data).

---

## Open Questions (for Implementers)

1. **`--config` file validation details:** exact error messages/behavior for duplicate SD
   entries, unknown SD ids, and malformed destination entries are left to I1/I2's test-driven
   design, not pinned down here.
2. **Local-fs transport exact mechanism:** whether the `local-fs` Transport runs as "two full
   sync-agent instances talking to each other in-process" or a lighter-weight watch+copy loop is
   an implementation-time decision for D1/D2 — the design above only commits to the externally
   observable behavior (two independent writers converging).
3. **Multi-secret supply for `--config`:** when `--config` (Phase I) lists several encrypted SDs
   with different passphrases, exactly how each secret is supplied to the one `notecove link`
   process (one env var can't hold N secrets) is left to I1/I2 — e.g. a secrets map in the config
   file's own schema (pointing at per-SD `--passphrase-stdin`-equivalent files) vs. one prompt per
   SD at startup. Either way, a secret must never be embedded as plaintext directly in the config
   file; it must reference an external source (file, env var name, stdin).

---

## Future Testing Requirements

See `ADR/testing/README.md` for strategy patterns. Phase labels below refer to the Plan note's
task breakdown (Phase B–E, I, J).

| Strategy                | What to Test                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Phase         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| **Unit tests**          | Binary frame parser/serializer; `link_watermarks` table ops; Transport contract incl. failure-signaling; standalone key resolution (native keystore probe with Secret Service/Keychain backends, falling back to passphrase/recovery via stdin/env, reusing the admin-cli pattern) incl. activity-log-based discovery, NCE1 torn-tail classification on an encrypted SD fixture via the _physical_ access path, and the general (non-encrypted) sequence-verified-consumption torn-tail pattern; direct SD read/write functions (physical path distinct from logical/decrypting path); multi-remote/multi-SD orchestration isolation (mocked Transport); fs.watch-triggered immediate sync (debouncing, no-desktop-app case, backstop poll catching a missed event); `install-cli`'s SEA-binary provisioning (mocked SSH), absolute-path cache write/read + staleness fallback+refresh | B, C, E, I, J |
| **Multi-instance**      | Two `sync-agent` processes via mock pipe; SSH convergence with simulated disconnect (incl. attachments, cold-start, and `notecove link` process-level restart/crash resuming from persisted `link_watermarks`); local-fs bidirectional convergence (incl. attachments, cold-start); one `notecove link` process managing two SDs via `--config`, mixed transports, incl. a destination crash                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | C, D, I       |
| **Sloppy-sync**         | `local-fs` Transport under simulated fs delays/races (`FileSyncSimulator`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | D             |
| **Latency**             | fs-watch-triggered propagation delivers well under the old poll interval, over both SSH and local-fs transports, with no desktop app or event-streaming dependency                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | E             |
| **CRDT inspection**     | Not required — no storage format/CRDT structure change; file-copy transport preserves original `instanceId` authorship                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | —             |
| **Unit tests (gh#111)** | Empty-leaf-directory replication in `sync-batch`; `verify-request`/`verify-response` frame encode/decode; `buildSdManifest`/`diffSdManifests` (hash on/off, macOS-noise exclusion, physical-path-only enforcement via `PhysicalAccessViolationError`); `VerifyMonitor`'s transient-vs-confirmed classification and recheck-reentrancy guard (fake-clock driven); `writeVerifyBundle`'s bundle contents and atomic-rename behavior; `diagnostic-request`/`diagnostic-response` round trip via `DiagnosticRequestCorrelator`                                                                                                                                                                                                                                                                                                                                                             | gh#111 1, 3–5 |

---

## Suggested Implementation Phases

(Matches the Plan note's actual phase breakdown; Phases A, G from the original design are
deferred — see "Deferred Components" — and are omitted here. Phase E was originally an
SSE-subscription design, also deferred, then replaced 2026-10-24 with the file-watch mechanism
below — see "Component: File-Watch-Triggered Proactive Push." Phase F, the `--fresh` CLI flag, has
been scrapped entirely in favor of Phase E's always-on propagation; it no longer appears below.)

1. **Transport abstraction, binary frame protocol, watermarks table** — `Transport` interface +
   stub implementations incl. failure-signaling contract; frame parser/serializer;
   `link_watermarks` migration + repository.
2. **`notecove install-cli`** — remote CLI provisioning: ships the self-contained SEA binary to the
   remote via a shared module, with absolute-path caching. Sequenced here, ahead of step 3, because
   `notecove link --ssh`'s implementation (not its tests, which use a mocked SSH transport) calls
   this component's fail-fast cached-path-lookup function before spawning `sync-agent` — step 3
   cannot be correctly implemented until this exists.
3. **`notecove sync-agent` (direct SD access) + `notecove link --ssh`** — direct SD read/write
   functions; `sync-agent` stdio bridge; `ssh-frame` Transport with multi-remote failure isolation
   and crash containment; sync-link observability.
4. **`notecove link --local <path>`** — `local-fs` Transport covering the full SD tree incl.
   attachments; sloppy-sync robustness test.
5. **File-watch-triggered proactive push** — `fs.watch` on both `notecove link`'s and `notecove
sync-agent`'s local SD activity-log directory, triggering an immediate `sync-request`/
   `sync-response` exchange over the already-open channel on detected change; lengthened backstop
   poll interval; latency test over SSH and local-fs transports.
6. **Multi-target config file (`--config`)** — multi-SD, mixed-transport destination sets from one
   process; per-SD and per-destination failure isolation incl. crash containment.

**gh#111 addendum (added 2026-12-04):** a later ticket, filed against this already-shipped
design, added three more capabilities on top of the phases above — tracked under gh#111's own
Phase 1/3/4/5 numbering, unrelated to the Phase B–J lettering above:

- Phase 1: empty-leaf-directory replication (`sync-batch.dirs`), fixing a gap where
  `snapshots/`/`attachments/` directories with zero files never reached a peer.
- Phase 3: the manifest/verify exchange (`verify-request`/`verify-response`).
- Phase 4: the opt-in `--verify-interval` timer and transient-vs-confirmed quiescence
  classification (`VerifyMonitor`).
- Phase 5: diagnostic bundle export on a confirmed mismatch (`--verify-bundle-dir`).

See "Component: Periodic Verify + Diagnostic Bundle Export (gh#111 Phases 3–5)" above for the
full design, and `ADR/debugging/README.md` for the operational runbook.

**gh#112 addendum (added 2026-12-23):** a long-term soak-testing ticket found that everything it
needed already existed under gh#111 except one thing — a way to notice a confirmed mismatch
without watching stderr or a log file. Added a single new opt-in flag, **`--verify-notify`**, which
fires a native desktop notification (`sync/desktop-notifier.ts`) on exactly the same
`VerifyMonitor.onConfirmed` call site `--verify-bundle-dir` already hooks, for both the `--ssh` and
`--local` transports (both delegate to the same `createRemoteLinkSession`, so one wiring site
covers both). See "Component: Periodic Verify + Diagnostic Bundle Export" above for the full
addendum, and `ADR/debugging/README.md` for the updated runbook step.
