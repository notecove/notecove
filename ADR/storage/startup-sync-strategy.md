---
status: active
date: 2026-01-31
tags: [sync, startup, performance, activity-log, incremental-sync]
---

# Startup Sync Strategy

This document specifies how NoteCove initializes its local database from CRDT storage at app startup, balancing speed (show cached data immediately) with correctness (catch up on changes from other instances).

## Scope

This strategy applies to all high-cardinality item types stored per-item on disk: **notes** and **tasks** today, and any future item types that follow the same pattern (per-item directory under `{SD}/{type}/{shard1}/{shard2}/{itemId}/`). Low-cardinality singletons (folders, projects) are always synced on startup as they are fast to process.

## Definitions

- **Cold start**: The local database has no item records for the active storage directory. This occurs on first SD attachment, after DB reset, or after data migration.
- **Warm start**: The local database already has item records from a previous session.
- **Full sync**: Enumerate every item on disk, load CRDT state, extract metadata, upsert to database. Covers notes, tasks, folders, projects.
- **Incremental sync**: Process only new activity log entries since the last watermark, syncing only the items that changed.
- **Reconciliation**: Compare item IDs on disk against item IDs in the database, syncing only the delta. Does not block UI.

## Startup Behavior

### Cold Start (Empty DB)

**Trigger**: No item records exist in the database for the active SD.

**Behavior**:

1. Run `fullSync()` — enumerate all items, load CRDT, extract metadata, populate DB.
2. Show sync progress UI (e.g., `SyncProgressView` on iOS).
3. After completion, start activity monitor polling and polling groups for ongoing changes.

Full sync is expected to be slow (proportional to item count). The progress UI sets user expectations.

### Warm Start (Populated DB)

**Trigger**: Item records already exist in the database for the active SD.

**Contract**: The database cache is trusted for display. The item list is shown immediately from cached data. Only activity log deltas are processed to catch up on changes from other instances.

**Behavior**:

1. Show the item list immediately from DB cache.
2. Initialize the CRDT bridge (required for activity processing).
3. Yield to the main thread / run loop so that database observation callbacks can deliver cached data to the UI before any expensive work begins.
4. Process activity logs since last watermark (incremental sync) — only changed notes, tasks, folders, and projects are synced.
5. Run activity log verification (Layer 1.5) — scan activity logs backwards, compare against vector clocks, re-add stale items to polling groups.
6. Start activity monitor polling for ongoing changes.
7. Start polling groups for items with pending file arrivals (see Polling Groups below).
8. Run staleness detection (see below). If stale, trigger background reconciliation.

### User-Triggered Full Re-sync

**Trigger**: User explicitly requests a full re-sync from app settings.

**Behavior**:

1. Show confirmation dialog.
2. Run `fullSync()` with a non-blocking progress indicator — user can dismiss and continue using the app while re-sync runs in the background.
3. Reset activity watermarks so incremental sync starts fresh after re-sync completes.

**Platform UI**:

- iOS: "Re-sync All Notes" in Settings pane.
- Desktop: `Tools > Advanced > Re-sync All Notes` (note: the existing "Reindex Notes" only rebuilds the FTS5 search index — it does not re-sync from CRDT files).

### When Full Sync Is Appropriate

Full sync should only run in these situations:

| Situation                                        | Trigger                    |
| ------------------------------------------------ | -------------------------- |
| First SD attachment                              | Cold start (empty DB)      |
| DB reset / corruption                            | Cold start (empty DB)      |
| User-triggered re-sync                           | Explicit user action       |
| DB schema migration that invalidates cached data | Migration code sets a flag |

Full sync must **never** run automatically on warm start. The activity log + watermark system provides correct incremental catch-up.

## Correctness Layers

Four mechanisms work together to ensure the database stays in sync with the filesystem. Each layer catches a different class of missed changes:

```
┌──────────────────────────────────────────────────────────────────┐
│ Layer 1: Activity Log Incremental Sync                          │
│  Discovers WHICH items changed. Processes only new entries       │
│  since last watermark. Primary catch-up mechanism.               │
├──────────────────────────────────────────────────────────────────┤
│ Layer 1.5: Activity Log Verification                             │
│  Backstop for watermark advancement without successful sync.     │
│  Scans activity logs backwards, compares expected sequences      │
│  against local vector clocks, re-adds stale items to polling.    │
├──────────────────────────────────────────────────────────────────┤
│ Layer 2: Polling Groups                                          │
│  Backstop for KNOWN items. Ensures CRDT files actually arrive    │
│  for items already in the DB. Catches file sync delays and       │
│  file watcher edge cases.                                        │
├──────────────────────────────────────────────────────────────────┤
│ Layer 3: Reconciliation                                          │
│  Backstop for UNKNOWN items. Compares item IDs on disk vs DB.    │
│  Catches items whose activity entries were compacted away         │
│  before this instance could see them.                            │
└──────────────────────────────────────────────────────────────────┘
```

## Activity Log Watermarks

### How They Work

Each instance maintains an activity log file (`{SD}/activity/{profileId}.{instanceId}.{timestamp}.log`). Watermarks track how many lines of each other instance's activity log have been processed.

- **Format**: Line count (not byte offset).
- **In-memory state**: Both platforms load watermarks into a `Map<instanceId, lineCount>` for use during a session.

### Platform-Specific Persistence

Both platforms use **in-memory only** watermarks — there is no SQLite persistence.

- **Startup behavior**: The map starts empty on every app/process restart. All activity log entries are re-read from scratch on each launch (watermarks implicitly reset to 0).
- **Why this is correct**: Any item that was in the polling group when the app was killed gets re-discovered naturally during the next startup's incremental sync pass. No special recovery is needed.
- **Why this is safe**: Activity logs are compacted to ~10,000 entries, so re-scanning from scratch has bounded cost. On iOS, the per-startup overhead is similar to what Layer 1.5 backward-scan already performs.

> **Historical note**: iOS previously persisted watermarks to a SQLite `activity_log_state` table. This optimization introduced a correctness bug: if the app was killed while items were in the polling group, those items were silently lost on restart (the watermarks skipped their activity log entries). Layer 1.5 was added to paper over this bug. The SQLite persistence was removed in favor of the simpler, always-correct in-memory approach (v23 DB migration drops the table).

### Incremental Sync Flow

1. For each other instance's activity log, read from line `watermark` to end of file.
2. Parse new entries: `itemtype|itemid|sequenceno`.
3. **Pre-load vector clocks** from `note_sync_state` into a map of `itemId → instanceId → sequence`.
4. For each unique item in new entries, check the pre-loaded vector clock: if `vectorClock[itemId][instanceId] >= entry.sequence`, **skip the CRDT load** (the DB already has this data). Otherwise, load its CRDT state and update the DB cache.
5. Update the in-memory watermark map.

This processes only the delta — typically a handful of entries rather than hundreds of items. The vector clock check (step 4) is critical for warm-start performance: because watermarks are in-memory only and reset to 0 on restart, all activity log entries are re-read from scratch. Without the check, every note and task referenced in the activity log would trigger an expensive CRDT load even when the DB is already current. The pre-loaded vector clock allows skipping these redundant loads in O(1) per entry.

### Gap Detection

When activity log compaction shrinks a file below the stored watermark (`lines.length < lastSeenCount`), the watermark is reset to the new file length and the compacted log is re-scanned on the next pass. This handles the common case but cannot detect items whose entries were compacted away entirely (see Staleness Detection).

## Polling Groups

### Purpose

Polling groups provide persistent polling for **items already known to the system** (already in the database). They ensure that CRDT file changes actually arrive and are applied, even when file watching misses events or cloud sync delays file delivery.

### How They Work

When activity log processing discovers that an item changed but the expected CRDT log files haven't arrived yet (e.g., still downloading from iCloud), the item is handed off to a polling group. The polling group periodically checks whether the expected files have appeared, and syncs the item when they do.

### What Polling Groups Catch

- **File sync delays**: Activity entry exists, but CRDT files not yet downloaded from cloud storage.
- **File watcher edge cases**: File watcher missed or coalesced rapid changes.
- **Open/visible items**: Items currently open in the editor or visible in the list get higher-priority polling to minimize perceived staleness.

### Platform Behavior

Both platforms use the same polling group implementation (`packages/shared/src/storage/polling-group.ts`) with the same priority model, exit criteria, and rate limiting. Polling groups **never give up** — cloud storage sync can take an arbitrary amount of time, and dropping an item means silently missing an update.

**Shared behavior**:

- Priority-based: open items and visible items get higher polling frequency (`high` priority); fast-path handoffs and full repolls get `normal` priority.
- Exit criteria per reason: `fast-path-handoff` exits when expected sequences caught up; `open-item` exits when no longer open in any window; `recent-edit` exits after 5 minutes; `full-repoll` exits after first poll.
- Rate limiting with hit acceleration: base rate ~120 polls/minute, 4x faster when finding data.
- Full repoll every 30 minutes adds all known items for a single poll pass, catching any residual missed changes.

**Platform-specific tuning**:

- Desktop: polling group tick every 500ms.
- iOS: polling group tick every 3 seconds (less aggressive to conserve battery, but same model).

### Relationship to Startup

On warm start, polling groups are started after incremental sync and Layer 1.5 verification. Items from incremental sync whose CRDT files haven't arrived are added to the polling group for continued monitoring. Layer 1.5 verification adds any additional stale items whose activity entries were processed in a previous session but whose CRDT files never arrived (e.g., app was killed while items were in the polling group).

## Activity Log Verification (Layer 1.5)

### The Problem

When the app is killed while items are in the polling group (waiting for iCloud file delivery), those polling group entries are lost. On restart, incremental sync re-discovers these items via the activity log and re-adds them to the polling group. However, if a CRDT file still hasn't arrived by the time the incremental sync pass runs, the item is added to the polling group but with no expected sequence to confirm against — it may sit in a stale state until the 30-minute full repoll.

Layer 1.5 accelerates this recovery: by scanning backwards through activity logs and comparing against persisted vector clocks, it identifies items whose expected sequences are not yet satisfied and immediately adds them to the polling group with the correct expected sequence. This means stale items are caught within seconds of startup rather than waiting up to ~60s for the sync chain to time out.

Both platforms benefit from this optimization, though the mechanism differs (see "When Verification Runs" below).

### Backward-Scan Algorithm

For each other instance's activity log file:

1. Read all lines from the file.
2. Start from the **end**, take the newest `batchSize` entries (default 100).
3. Parse each entry (`itemType|itemId|sequence`), look up local vector clock.
4. Check: `vectorClock[sourceInstanceId] >= expectedSequence`.
5. If **all** entries in the batch are satisfied → done for this file.
6. If **any** are unsatisfied → collect unsatisfied items, read the next-oldest batch, repeat.
7. Stop when finding a fully-satisfied batch or reaching the beginning of the file.
8. Filter out items in the deletion log.
9. Deduplicate across files, keeping the highest expected sequence per (itemId, instanceId).

The algorithm is implemented as a pure async function in shared code (`verifyActivityLogsOnStartup()` in `packages/shared/src/storage/activity-sync.ts`), taking a `StartupVerificationProvider` interface for platform-specific file/DB access.

On iOS, the algorithm is re-implemented in Swift (`BackgroundSyncService.verifyActivityLogsOnStartup()`) due to JavaScriptCore async/Promise limitations.

### Vector Clock Persistence

The verification algorithm requires persisted vector clocks for all item types. Vector clocks track `{instanceId: sequence}` — the highest sequence number seen from each source instance.

| Item Type | Vector Clock Key | Desktop DB Table      | iOS DB Table          | Notes                    |
| --------- | ---------------- | --------------------- | --------------------- | ------------------------ |
| Notes     | `{noteId}`       | `note_sync_state`     | `note_sync_state`     | One per note             |
| Tasks     | `{taskId}`       | `note_sync_state`     | `note_sync_state`     | Uses same table as notes |
| Folders   | `"folders"`      | `folder_sync_state`   | `folder_sync_state`   | Singleton per SD         |
| Projects  | `"projects"`     | `projects_sync_state` | `projects_sync_state` | Singleton per SD         |

Vector clocks are populated by `applyLogFileWithTracking()` for notes/tasks, and equivalent tracking in `applyFolderTreeLogFile()` and `applyProjectsLogFile()` when called with a `filename` parameter (the filename is parsed to extract the source instanceId).

**First startup after migration**: The DB will have no vector clocks for folders or projects (never persisted before). The backward scan treats "no vector clock found" as "needs sync" — these items are added to the polling group. This is correct and cheap (singletons).

### When Verification Runs

- **iOS**: Called in `incrementalSync()` after activity log processing, before polling group timers start. Stale items are added to the polling group with `reason: "startup-verification"`.
- **Desktop**: Called in `runInitialSync()` after `waitForPendingSyncs()`. Notes/tasks are added to the polling group; folders/projects are logged (singletons sync on next activity poll).

### Returned Items

Stale notes and tasks are added to the polling group with `reason: 'startup-verification'` and their expected sequences. This reason uses normal priority and exits when all expected sequences are caught up (same behavior as `fast-path-handoff`).

Stale folders and projects are singletons — they don't need the polling group's per-item retry mechanism. On iOS, they are added to the polling group (which handles all item types). On desktop, they are logged and will sync on the next activity poll cycle.

## Staleness Detection

### The Problem

Activity log compaction keeps only the last ~10,000 entries (deduplicated by `(itemtype, itemid)`). If this instance has been offline long enough that:

1. Another instance created new items AND
2. The activity entries for those items were compacted away (deduplicated out because newer entries for the same items replaced them, or the entries aged out)

...then incremental sync would miss those items entirely — the activity entries for them are simply gone. Polling groups also cannot help here — they only track items already known to the system.

### Detection Strategy

Staleness is not reliably detected from the watermark position alone. Because watermarks are in-memory only and reset to 0 on restart, the compaction boundary is not a useful signal — re-scanning from scratch doesn't guarantee all items were seen if their entries were compacted away before this instance started.

Instead, staleness should be detected by comparing metadata:

- **Item count divergence**: Compare the count of item directories on disk (notes, tasks) against the count of item records in the database. A significant delta suggests missed items.
- **Sampling**: Spot-check a random subset of item IDs on disk against the DB. If any are missing, reconciliation is needed.

The exact heuristic may be refined based on real-world usage patterns. The key requirement is that detection is cheap (no CRDT loading, just directory listing and DB count query) and non-blocking.

### When to Run Staleness Detection

- On every warm start, after incremental sync completes.
- The detection itself should be fast (directory count vs DB count).

### User Notification

If staleness is detected:

- Show a non-blocking notification: e.g., "Your notes view may be out of date. Syncing in background..."
- The notification should not block the item list or prevent user interaction.
- Dismiss automatically when reconciliation completes.

## Reconciliation

### Purpose

Bring the database into full agreement with the filesystem without running a full sync. This is the backstop for items that were never seen by activity log processing.

### Approach

For each high-cardinality item type (notes, tasks):

1. List all item IDs on disk (directory enumeration).
2. List all item IDs in the database for the active SD.
3. Compute the delta:
   - **On disk but not in DB**: Sync these items (load CRDT, extract metadata, insert into DB).
   - **In DB but not on disk**: Mark as deleted or remove from DB (respecting deletion log entries).
4. For items present in both: no action needed — activity log processing, Layer 1.5 verification, and polling groups handle content updates.

### Constraints

- Must not block the UI. Runs entirely in the background.
- Must yield periodically to avoid starving the main thread (on platforms where CRDT operations require the main thread).
- Should log progress for debugging: `[Reconciliation] Found X notes on disk, Y in DB, syncing Z missing`.

## Implementation Files

### iOS

| File                          | Role                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| `ContentView.swift`           | Orchestrates startup: decides cold vs warm start                         |
| `BackgroundSyncService.swift` | `fullSync()`, `incrementalSync()`, polling group, Layer 1.5 verification |
| `ActivitySync.swift`          | Processes activity logs via JS bridge                                    |
| `ActivityMonitor.swift`       | Polls activity directory for changes                                     |
| `CRDTManager.swift`           | Bridge init, watermark callbacks                                         |
| `DatabaseManager.swift`       | Watermark persistence, item record queries                               |

### Desktop

| File                        | Role                                                                     |
| --------------------------- | ------------------------------------------------------------------------ |
| `activity/activity-sync.ts` | Processes activity logs, hands off to polling group on timeout           |
| `sd-watcher-manager.ts`     | File system watching, polling group, full repoll, Layer 1.5 verification |
| `storage/polling-group.ts`  | Rate-limited priority-based polling group implementation                 |

### Shared

| File                         | Role                                                              |
| ---------------------------- | ----------------------------------------------------------------- |
| `ios-bridge.ts`              | `processActivityFile()`, `initActivityWatermarks()`               |
| `storage/activity-sync.ts`   | `verifyActivityLogsOnStartup()`, `StartupVerificationProvider`    |
| `storage/activity-logger.ts` | Activity log writing and compaction                               |
| `storage/polling-group.ts`   | Rate-limited priority-based polling group (shared implementation) |

## Design Compliance

This ADR is consistent with:

- **`format-design.md`**: No file format changes. Only changing when/how files are read at startup.
- **`yjs-sync-architecture.md`**: Sync flow unchanged. "Applying the same update twice is safe" provides safety margin for reconciliation and Layer 1.5 verification.
- **`sync-coordination.md`**: Activity log format and watermark semantics preserved. Polling group architecture preserved. Reconciliation and verification are additive — they don't modify existing protocols.
- **`activity-log-consumption.md`**: Layer 1.5 verification enforces the key invariant: an entry is not "done" until its expected sequence is verified against the local vector clock. Vector clock tracking extended to folders and projects per the ADR's `applyLogFileWithTracking` mandate.
