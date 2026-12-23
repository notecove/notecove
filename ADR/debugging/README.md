# Debugging Runbook

This document helps agents diagnose and resolve data issues in NoteCove Storage Directories. It maps symptoms to diagnostic tools and provides step-by-step workflows.

## Quick Reference

| Tool                                                             | Purpose                                                                                                                        | Location                                                      |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `notecove-admin crdt-health <sd-path>`                           | Comprehensive SD health check                                                                                                  | `packages/admin-cli/`                                         |
| `dump-crdtlog`                                                   | Inspect individual CRDT log files                                                                                              | `packages/shared/tools/dump-crdtlog.ts`                       |
| `dump-snapshot`                                                  | Inspect snapshot files                                                                                                         | `packages/shared/tools/dump-snapshot.ts`                      |
| `dump-activity`                                                  | Inspect activity logs                                                                                                          | `packages/shared/tools/dump-activity.ts`                      |
| `dump-deletion`                                                  | Inspect deletion logs                                                                                                          | `packages/shared/tools/dump-deletion.ts`                      |
| `notecove-admin crdt-surgery remove`                             | Remove destructive log entries                                                                                                 | `packages/admin-cli/`                                         |
| `notecove-admin crdt-restore`                                    | Point-in-time CRDT recovery                                                                                                    | `packages/admin-cli/`                                         |
| `NOTECOVE_LOG_LEVEL=debug`                                       | Enable verbose desktop logging                                                                                                 | Environment variable at launch                                |
| `notecove link --status`                                         | SD key state + per-destination watermarks for a sync-link (never connects to a remote)                                         | `packages/cli/src/commands/link.ts`                           |
| `notecove link --verify-interval <d> --verify-bundle-dir <path>` | Periodic cross-peer manifest verification; auto-exports a diagnostic bundle on a confirmed mismatch (gh#111)                   | `packages/cli/src/sync/verify-monitor.ts`, `verify-bundle.ts` |
| `notecove link --verify-interval <d> --verify-notify`            | Same periodic verification; fires a native desktop notification on a confirmed mismatch instead of/alongside a bundle (gh#112) | `packages/cli/src/sync/desktop-notifier.ts`                   |

## Verbose Logging

The desktop app defaults to INFO-level logging, which suppresses high-frequency debug traces from CRDT Manager and Activity Sync. To enable verbose output for debugging:

```bash
NOTECOVE_LOG_LEVEL=debug /path/to/NoteCove.app/Contents/MacOS/NoteCove
```

Valid levels: `debug`, `info` (default), `warn`, `error`.

This is useful when investigating sync issues, idle CPU usage, or tracing which activity log files are being read on each polling tick.

## `notecove-admin crdt-health`

The primary diagnostic tool. Runs all checks against one or more Storage Directories.

### Usage

```bash
# Basic health check
notecove-admin crdt-health /path/to/sd

# Multiple SDs
notecove-admin crdt-health /path/to/sd1 /path/to/sd2

# Only show warnings and errors
notecove-admin crdt-health --level WARNING /path/to/sd

# Machine-readable output
notecove-admin crdt-health --json /path/to/sd
```

### What It Checks

| Check                         | Category     | What It Detects                                                      |
| ----------------------------- | ------------ | -------------------------------------------------------------------- |
| SD validation                 | `structure`  | Missing SD_ID/SD_VERSION, missing directories                        |
| Singleton CRDT loading        | `singleton`  | Entry counts for folders/projects/virtual-folders, sdId consistency  |
| Storage structure             | `structure`  | Invalid Base32 IDs, incorrect sharding, broken attachment metadata   |
| Entity enumeration            | `content`    | Note/task counts on disk vs deletion logs                            |
| Content validity              | `content`    | Empty content notes, notes without folder assignment                 |
| Cross-reference validation    | `reference`  | Orphaned folder/project/state/type/parent-task references            |
| Full state snapshot detection | `snapshot`   | Log entries that are full state dumps (destructive potential)        |
| Cross-instance divergence     | `divergence` | Sequence gaps, entry count differences, merged state inconsistencies |

### Severity Levels

| Level     | Meaning                                     | Action Required                   |
| --------- | ------------------------------------------- | --------------------------------- |
| `INFO`    | Normal status report                        | None — informational only         |
| `WARNING` | Potential issue that may not cause problems | Investigate if symptoms match     |
| `ERROR`   | Definite data integrity issue               | Must be investigated and resolved |

### Output Interpretation

#### Singleton Findings

- **"No log records found"** (WARNING): The singleton CRDT directory has no .crdtlog files. Could indicate a fresh/empty SD or missing data.
- **"Multiple sdId values"** (WARNING): Folder entries reference different SDs. This shouldn't happen in a healthy SD.
- **Entry counts** (INFO): Shows total/active/deleted for each singleton type.

#### Structure Findings

- **"Invalid Base32 ID"** (ERROR): Item ID doesn't match the Crockford Base32 format (26 chars, lowercase, excludes i/l/o/u). May indicate data corruption or manual file creation.
- **"Item in wrong shard directory"** (ERROR): Item's directory doesn't match the first two chars of its ID. Can cause items to be invisible to the app.
- **"Missing attachment metadata"** (ERROR): A media file exists without its corresponding `.meta.json`. The attachment won't display correctly.

#### Reference Findings

- **"references non-existent project"** (ERROR): A task points to a project that doesn't exist in the singleton CRDT.
- **"references non-existent folder"** (WARNING): An entity's folder reference doesn't exist. Notes still appear in "All Notes"; tasks still appear in their project.
- **"references deleted folder/project"** (WARNING): An entity points to a soft-deleted parent. May be intentional (cascade not yet applied).
- **"references non-existent state/type"** (WARNING): A task's state or type ID doesn't match any state/type defined in its project. Invalid states are auto-defaulted to the first non-terminal state during sync.
- **"references non-existent parent task"** (WARNING): A subtask's parent doesn't exist. The subtask still appears in its project, just not nested.

#### Snapshot Findings

- **"Full state snapshot detected"** (ERROR): A log entry contains a complete state dump instead of an incremental update. This can be destructive if it overwrites concurrent changes from other instances. The details include the file, record index, and coverage ratio.

#### Divergence Findings

- **"Sequence gap detected"** (WARNING): An instance's sequence numbers have gaps, indicating missing updates. Could be caused by incomplete sync.
- **"Instance subset has N entries vs M fully merged"** (WARNING): Loading only one instance's logs produces fewer entries than the full merge. Indicates the instances haven't fully converged.

## Symptom -> Tool Mapping

### "Notes/tasks disappeared"

1. Run `notecove-admin crdt-health /path/to/sd` — check for orphaned references
2. Check deletion logs: look for `content` findings showing deletion counts
3. If notes are on disk but not visible, check `reference` findings for broken folder references

### "Folder tree looks wrong"

1. Run `notecove-admin crdt-health --level WARNING /path/to/sd`
2. Look for `singleton` findings about folder counts
3. Look for `reference` findings about orphaned folders (non-existent/deleted parents)
4. Check `singleton` findings for multiple sdId values

### "Sync issues between devices"

1. Run `notecove-admin crdt-health /path/to/sd` on each device's SD
2. Compare `divergence` findings — look for sequence gaps and entry count differences
3. Check `snapshot` findings — full state snapshots can cause sync conflicts
4. Compare singleton entry counts between devices

### "Data corruption suspected"

1. Run full health check: `notecove-admin crdt-health /path/to/sd`
2. Focus on `ERROR` level: `notecove-admin crdt-health --level ERROR /path/to/sd`
3. Check `structure` findings for invalid IDs and sharding errors
4. Check `snapshot` findings for destructive full-state entries
5. For individual log inspection: `npx ts-node packages/shared/tools/dump-crdtlog.ts <log-file>`

### "Project/task states seem broken"

1. Run health check and look for `reference` findings
2. Specifically check for "non-existent state in project" and "non-existent type in project" errors
3. These indicate the project's state/type configuration was modified after tasks were created

### "sync-link not progressing / destination stuck"

1. Run `notecove link --status --root /path/to/sd --sd-id <id>` — prints key state
   (`unencrypted` / `awaiting-secret` / `unlocked`, with which source resolved it:
   `keystore` / `stdin-or-env` / `prompt`) and, per remote peer, the watermark this
   instance has recorded (`activitySeq`/`deletionSeq`/`updatedAt`). It never connects to
   any remote, never blocks on a prompt, and never prints the passphrase/recovery
   key/content key.
2. `key.state: "awaiting-secret"` means the local SD can't be unlocked with what's
   available non-interactively (no keystore entry, no env var, no `--*-stdin` flag) —
   the real `notecove link`/`sync-agent` process is stuck waiting on a TTY prompt.
3. If a destination is missing from `destinations` entirely, this instance has never
   received an `ack` from that peer — check that peer's reachability/handshake instead
   of assuming data loss.
4. A watermark present but not advancing across repeated `--status` calls points to a
   stalled link; cross-check against the structured JSON log lines `notecove link`/
   `notecove sync-agent` write to stderr (`handshake`/`sync-batch`/`ack`/`heartbeat`/
   `reconnect` events, one per line, tagged with `host` for `notecove link`) for the
   last activity on that connection.

### "Two linked SDs look like they've silently diverged" (gh#111)

`notecove link`/`notecove sync-agent` copy files opportunistically on fs-watch events; by
design there's no guarantee a given mutation ever reaches the other side (a missed watch
event, a destination that was offline during the write, a transport hiccup). Use the
opt-in verify/diagnostic machinery in
[`architecture/headless-disconnected-mode.md`](../architecture/headless-disconnected-mode.md#component-periodic-verify--diagnostic-bundle-export-gh111-phases-35)
to confirm or rule out real divergence without logging into the remote host:

1. **Turn on periodic verification** (if not already running). Restart the link/agent
   process with `--verify-interval <duration>` (e.g. `--verify-interval 1h`), adding
   `--verify-hash` if you need to catch same-size content drift, not just size/presence
   mismatches. This has no effect on replication itself — it only adds a periodic
   manifest exchange.
2. **Don't react to the first mismatch report.** Every mismatch goes through one
   automatic recheck after `DEFAULT_RECHECK_DELAY_MS` (5s, `verify-monitor.ts`) before
   it's reported. The `verify` line in `sync-link-event.ts`'s structured log tells you
   which it was:
   - `transient` — resolved on recheck. This is expected and not a bug; a write was
     simply in flight when the first manifest was taken. No action needed.
   - `confirmed` — still mismatched on recheck. This is the one worth investigating.
3. **If you need an immediate check** rather than waiting for the next interval tick,
   send `SIGUSR1` to the running `notecove link` process (only registered when
   `--verify-interval` is set) to trigger verification on every live session now.
   **`notecove sync-agent` does not support `--verify-interval`, `--verify-bundle-dir`,
   or `SIGUSR1`** — the verify/diagnostic-bundle machinery described in this section is
   `notecove link`-only.
4. **For a `confirmed` mismatch, get a diagnostic bundle.** If the process was started
   with `--verify-bundle-dir <path>`, a confirmed mismatch automatically writes a
   self-contained `.tar.gz` there (via `writeVerifyBundle`/`diagnostic-request-correlator.ts`)
   with no further action required. It contains, without ever including a full copy of
   the SD:
   - `diff-report.json` — added/removed/changed paths with both sides' manifest entries
   - `local-watermarks.json` / `remote-watermarks.json` — each side's `SdStatusReport`
     (activitySeq/deletionSeq/updatedAt per peer)
   - `local-crdt-health.json` / `remote-crdt-health.json` — each side's
     `notecove-admin crdt-health` output (requires the remote peer to support diagnostic
     requests; see below)
   - `local-file-listing.txt` / `remote-file-listing.txt` — the full manifest listing for
     both sides (paths and sizes/dirs only, not content)
   - `mismatched-content/local/...` and `mismatched-content/remote/...` — the actual
     bytes, but **only for the paths that appeared in the diff**, never the whole SD
   - A bundle can be inspected on a third machine with no access to either SD — this is
     the point of the format.
   - **If the remote peer predates gh#111's diagnostic support** (or wasn't started with
     diagnostic responses enabled), the exchange fails with `DiagnosticUnsupportedError`
     and no bundle is written. This does **not** appear in the structured JSON event
     stream (`handshake`/`sync-batch`/`ack`/`heartbeat`/`reconnect`/`verify`) —
     `notecove link` logs it as a plain stderr line instead: `link[<host>]: error
exporting diagnostic bundle: <message>`. Grep stderr for that prefix rather than
     looking for it among the structured log lines.
5. **Want to be paged instead of polling?** Add `--verify-notify` (gh#112, also requires
   `--verify-interval`) to fire a native desktop notification (macOS/Linux) the moment a
   mismatch is `confirmed` — no need to watch stderr or re-run `notecove link --status`.
   It's independent of `--verify-bundle-dir`; run both together to get notified AND have
   a bundle waiting. The notification body is counts-only (added/removed/changed) plus
   the sdId, never file paths, same privacy rule as the `verify` event itself.
6. **Cross-check with `notecove-admin crdt-health`** on each side's SD directly (see
   above) — a confirmed file-level mismatch alongside a `divergence` finding (sequence
   gaps, differing entry counts) points to a sync/replication bug; a confirmed mismatch
   with clean `crdt-health` on both sides more likely points to a transport/file-copy bug
   in `notecove link` itself rather than a CRDT-layer problem.
7. **Never assume data loss from a `confirmed` classification alone** — `diff-report.json`
   tells you which side has which paths; a file only `removed` (present locally, absent
   remotely) may simply not have replicated yet rather than having been deleted.

## Finding the SD Path

Storage Directories are located in the cloud sync folder configured by the user. Common locations:

- **Google Drive**: `~/Google Drive/My Drive/NoteCove/` or similar
- **Dropbox**: `~/Dropbox/NoteCove/`
- **iCloud**: `~/Library/Mobile Documents/com~apple~CloudDocs/NoteCove/`
- **Local**: Wherever the user configured it

Each SD has an `SD_ID` file at its root that identifies it.

### "Need to recover to a previous point in time"

1. Identify the target timestamp (when was the data last known to be good?)
2. Preview the restore: `notecove-admin crdt-restore /path/to/sd --before "2026-03-10T14:30:00Z" --output /tmp/restored --dry-run`
3. For a single note: `notecove-admin crdt-restore /path/to/sd --before <timestamp> --note <noteId> --output /tmp/restored`
4. For a single task: `notecove-admin crdt-restore /path/to/sd --before <timestamp> --task <taskId> --output /tmp/restored`
5. For a singleton (folders/projects/virtual-folders): `notecove-admin crdt-restore /path/to/sd --before <timestamp> --type folders --output /tmp/restored`
   - Also valid: `--type projects` or `--type virtual-folders`
6. For the entire SD: `notecove-admin crdt-restore /path/to/sd --before <timestamp> --output /tmp/restored`
7. Optionally quarantine excluded records: add `--quarantine /tmp/quarantine`
8. The output directory mirrors the SD structure with `.snapshot.zst` files that can be copied back into the SD
9. Timestamp accepts both ISO 8601 (`2026-03-10T14:30:00Z`) and Unix milliseconds (`1773416200000`)

**Note:** This uses per-record timestamps. A log file written at time T may contain updates with timestamps before T, so recovery is approximate but useful.

### "Full state snapshot detected by crdt-health"

1. Run `notecove-admin crdt-health --level ERROR /path/to/sd` to identify which file and record index contains the snapshot
2. Preview the removal: `notecove-admin crdt-surgery remove --auto-detect --dry-run <log-file>`
3. Review the semantic diff — it shows which entries would be restored or lost
4. Execute the removal: `notecove-admin crdt-surgery remove --auto-detect --confirm <log-file>`
5. The original file is backed up as `<file>.bak`
6. For manual targeting: `notecove-admin crdt-surgery remove --record-index <n> <log-file>`
7. After removal, consider regenerating snapshots (existing snapshots may reference removed data)

## Related Documentation

- [Storage Format Design](../storage/format-design.md) — File format specification
- [Storage Supplemental](../storage/supplemental.md) — Additional storage design decisions
- [Yjs Sync Architecture](../storage/yjs-sync-architecture.md) — How sync works across instances
- [CRDT Inspection Patterns](../testing/crdt-inspection.md) — Testing patterns for CRDT validation
- [Headless/Disconnected Mode](../architecture/headless-disconnected-mode.md) — `notecove link`/`sync-agent` design, including the verify/diagnostic-bundle component
