---
status: active
date: 2026-02-16
tags: [sync, activity-log, consumption, polling, vector-clock, ios, desktop]
---

# Activity Log Consumption Patterns

## Context

The activity log is a lightweight notification mechanism that tells an instance "item X was updated by instance Y, sequence N." It is **not** the data itself — the data lives in `.crdtlog` files which are synced separately via iCloud Drive.

This ADR documents the correct patterns for consuming activity log entries, particularly the relationship between activity log processing and CRDT file availability.

## Key Invariant

**An activity log entry must not be considered "done" until the consumer has verified that the expected sequence number from the entry is reflected in the local CRDT state.**

The activity log tells you _what changed_. The CRDT log files contain the _actual changes_. These are synced independently:

```
Desktop writes:
  1. Append operation to {profileId}.{instanceId}.{timestamp}.crdtlog  (sequence 23)
  2. Append "task|{taskId}|23" to activity log

iCloud syncs (independently, different timing):
  - Activity log file → arrives first (small, fast)
  - CRDT log file → arrives later (larger, append-only)
```

## Why Existence Checks Are Insufficient

CRDT log files are **append-only**. A file from instance Y already exists locally from previous syncs — it contained 20 entries. The desktop appended 3 more entries (bringing it to 23). iCloud must sync the updated file content, not a new file.

This means:

- `hasFilesFromInstance(instanceId)` returns `true` **before** the update arrives
- Reading the file produces stale data (20 entries instead of 23)
- The database is written with stale metadata
- The UI shows old state

## Correct Consumption Pattern

### Step 1: Receive activity entry

```
Activity entry: task|{taskId}|23  (from instance Y)
```

This tells us: "instance Y has written sequence 23 for this task."

### Step 2: Trigger iCloud download (non-blocking)

Dispatch `startDownloadingDirectory()` on a background thread to ensure iCloud materializes any placeholder files. Do not block the UI thread.

### Step 3: Apply CRDT log files with tracking

Use `applyLogFileWithTracking(itemId, data, filename)` — **not** `applyLogFile(itemId, data)`. The tracking variant:

- Parses the filename to extract the source `instanceId`
- Counts records and tracks the highest `sequence` number per instance
- Stores the result in the vector clock: `{instanceId: {sequence, offset, file}}`

### Step 4: Verify sequence

After applying all log files, query `getVectorClock(itemId)` and check:

```
vectorClock[instanceId].sequence >= expectedSequence
```

If `true`: the sync is complete. Write to database, post notifications.
If `false`: the CRDT log file hasn't been fully updated yet. Add to polling group for retry.

### Step 5: Polling group retry

The polling group retries periodically (every ~3 seconds). On each tick:

1. Trigger iCloud download (background thread) — idempotent, ensures downloads are progressing
2. Re-apply log files with tracking
3. Re-check vector clock sequence
4. Only mark as "hit" and exit polling group when sequence is met

## Anti-Patterns

### Don't: Sync eagerly with stale data

```swift
// WRONG: reads whatever files are available, writes stale data to DB
_ = try await syncTask(taskId: taskId, sdId: sdId, sdURL: sdURL)
syncedTasks = true  // claimed success with stale data
```

### Don't: Check file existence as a proxy for data freshness

```swift
// WRONG: file exists but may contain fewer entries than expected
if hasTaskFilesFromInstance(taskId: taskId, sdURL: sdURL, instanceId: entry.instanceId) {
    // This is true even when the file is stale
}
```

### Don't: Block the UI thread on iCloud downloads

```swift
// WRONG: synchronous directory listing + download on main actor
iCloudFileHelper.startDownloadingDirectory(logsDir)  // on @MainActor
```

## Sequence Number Semantics

The sequence number in the activity log corresponds to the sequence number stored in each CRDT log record's binary header:

```
CRDT Log Record:
  [varint: payload_length]
  [8 bytes: timestamp]
  [varint: sequence_number]  ← this is what the activity log references
  [N bytes: Yjs update data]
```

Each instance increments its sequence counter per item. The vector clock tracks the highest sequence seen from each instance. The activity log entry's sequence must match or be exceeded by the vector clock's sequence for that instance.

## Platform Notes

### iOS

- CRDT log files are in iCloud Drive; they appear as `.icloud` placeholders until explicitly downloaded
- `startDownloadingDirectory()` must be called to trigger downloads
- The JS bridge runs in a `JSContext` — all bridge calls must happen on the main actor, but iCloud download triggers should be dispatched to a background thread
- Tasks and notes share the same vector clock infrastructure (`noteVectorClocks` map in the bridge)

### Desktop

- Files are watched via `FSEvents` / file system watchers
- The same sequence verification applies but file delivery is typically faster (local filesystem)
- The `AppendLogManager` handles vector clock tracking natively

## Related ADRs

- [sync-coordination.md](./sync-coordination.md) — Activity log format specification
- [startup-sync-strategy.md](./startup-sync-strategy.md) — Watermark tracking, polling groups
- [format-design.md](./format-design.md) — CRDT log binary format
- [yjs-sync-architecture.md](./yjs-sync-architecture.md) — Yjs sync flows
