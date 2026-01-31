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
5. Start activity monitor polling for ongoing changes.
6. Start polling groups for items with pending file arrivals (see Polling Groups below).
7. Run staleness detection (see below). If stale, trigger background reconciliation.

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

Three mechanisms work together to ensure the database stays in sync with the filesystem. Each layer catches a different class of missed changes:

```
┌──────────────────────────────────────────────────────────────────┐
│ Layer 1: Activity Log Incremental Sync                          │
│  Discovers WHICH items changed. Processes only new entries       │
│  since last watermark. Primary catch-up mechanism.               │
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

- **Storage**: SQLite `activity_log_state` table, keyed by `(sd_id, instance_id)`.
- **Format**: Line count (not byte offset).
- **Lifecycle**: Loaded into memory on CRDT bridge init (`initActivityWatermarks()`), updated after each sync pass, persisted to SQLite after each update.

### Incremental Sync Flow

1. For each other instance's activity log, read from line `watermark` to end of file.
2. Parse new entries: `itemtype|itemid|sequenceno`.
3. For each unique item in new entries, load its CRDT state and update the DB cache.
4. Save updated watermark to SQLite.

This processes only the delta — typically a handful of entries rather than hundreds of items.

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

On warm start, polling groups are started after incremental sync (step 6). Any items from incremental sync whose CRDT files haven't arrived are automatically added to the polling group for continued monitoring.

## Staleness Detection

### The Problem

Activity log compaction keeps only the last ~10,000 entries (deduplicated by `(itemtype, itemid)`). If this instance has been offline long enough that:

1. Another instance created new items AND
2. The activity entries for those items were compacted away (deduplicated out because newer entries for the same items replaced them, or the entries aged out)

...then incremental sync would miss those items entirely, because the watermark-based processing would never see them. Polling groups also cannot help here — they only track items already known to the system.

### Detection Strategy

Staleness is not reliably detected from the watermark position alone. The compaction boundary is not the right trigger — a watermark past the compaction point simply means the compacted log was re-scanned, not that everything was caught.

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
4. For items present in both: no action needed — activity log processing and polling groups handle content updates.

### Constraints

- Must not block the UI. Runs entirely in the background.
- Must yield periodically to avoid starving the main thread (on platforms where CRDT operations require the main thread).
- Should log progress for debugging: `[Reconciliation] Found X notes on disk, Y in DB, syncing Z missing`.

## Implementation Files

### iOS

| File                          | Role                                                              |
| ----------------------------- | ----------------------------------------------------------------- |
| `ContentView.swift`           | Orchestrates startup: decides cold vs warm start                  |
| `BackgroundSyncService.swift` | `fullSync()`, `incrementalSync()` (new), polling group management |
| `ActivitySync.swift`          | Processes activity logs via JS bridge                             |
| `ActivityMonitor.swift`       | Polls activity directory for changes                              |
| `CRDTManager.swift`           | Bridge init, watermark callbacks                                  |
| `DatabaseManager.swift`       | Watermark persistence, item record queries                        |

### Desktop

| File                        | Role                                                           |
| --------------------------- | -------------------------------------------------------------- |
| `activity/activity-sync.ts` | Processes activity logs, hands off to polling group on timeout |
| `sd-watcher-manager.ts`     | File system watching, polling group coordination, full repoll  |
| `storage/polling-group.ts`  | Rate-limited priority-based polling group implementation       |

### Shared

| File                         | Role                                                |
| ---------------------------- | --------------------------------------------------- |
| `ios-bridge.ts`              | `processActivityFile()`, `initActivityWatermarks()` |
| `storage/activity-logger.ts` | Activity log writing and compaction                 |

## Design Compliance

This ADR is consistent with:

- **`format-design.md`**: No file format changes. Only changing when/how files are read at startup.
- **`yjs-sync-architecture.md`**: Sync flow unchanged. "Applying the same update twice is safe" provides safety margin for reconciliation.
- **`sync-coordination.md`**: Activity log format and watermark semantics preserved. Polling group architecture preserved. Reconciliation is additive — it doesn't modify existing protocols.
