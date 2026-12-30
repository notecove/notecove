---
status: active
date: 2026-01-29
tags: [sync, coordination, activity-log, deletion-log, polling]
---

# Sync Coordination Technical Reference

This document provides detailed technical specifications for NoteCove's cross-instance synchronization mechanisms.

## Overview

NoteCove uses three primary mechanisms for cross-instance coordination:

1. **Activity Logs**: Efficient discovery of changes
2. **Deletion Logs**: Conflict resolution for deletions
3. **File Watching**: Real-time detection of cloud storage changes

## Activity Log Format

### File Location

Each instance maintains its own activity log:

```
{SD}/activity/{profileId}.{instanceId}.{timestamp}.log
```

### Format Specification

**Encoding**: UTF-8 text, one entry per line

**Pattern**: `itemtype|itemid|sequenceno`

**Components**:

- `itemtype`: Type of item that changed (see Item Types below)
- `itemid`: Base32 ID of the specific item (or `0` for singletons)
- `sequenceno`: Sequence number for this update (1-indexed, monotonically increasing per file)

### Item Types

| Item Type        | Description                            | Item ID Format    | Example Entry              |
| ---------------- | -------------------------------------- | ----------------- | -------------------------- |
| `note`           | Note CRDT update                       | Note ID (Base32)  | `note\|a1b2c3...\|1`       |
| `task`           | Task CRDT update                       | Task ID (Base32)  | `task\|z9y8x7...\|1`       |
| `folder`         | Folder tree update (singleton)         | `0` (singleton)   | `folder\|0\|1`             |
| `project`        | Projects config update (singleton)     | `0` (singleton)   | `project\|0\|1`            |
| `virtual-folder` | Virtual folder tree update (singleton) | `0` (singleton)   | `virtual-folder\|0\|1`     |
| `media-note`     | Media attached to note                 | Note ID + Ordinal | `media-note\|a1b2c3...\|0` |
| `media-task`     | Media attached to task                 | Task ID + Ordinal | `media-task\|z9y8x7...\|1` |

### Singleton Item Handling

Singleton items (folders, projects, virtual-folders) are stored in a single CRDT document per SD, not one per item. Therefore, they use `0` as the item ID in activity logs:

```
folder|0|1
folder|0|2
project|0|1
```

This indicates "the folder tree changed" or "the projects config changed" without specifying which individual folder or project.

### Media Activity Format

Media attachments use a special format where the third field is the **attachment ID**:

```
media-note|{noteId}|{attachmentId}
media-task|{taskId}|{attachmentId}
```

New attachments use 26-character Crockford base32 IDs. Legacy ordinal-based IDs (0, 1, 2...) are still accepted for backward compatibility.

**Example**:

```
media-note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|01j3k5m7n9p1q3r5s7t9v1w3x5
media-note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|01j4l6n8p0q2r4s6t8v0w2x4y6
```

### Example Activity Log

```
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|2
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|3
task|z9y8x7w6v5u4t3s2r1q0p9n8m7k6|1
task|z9y8x7w6v5u4t3s2r1q0p9n8m7k6|2
folder|0|1
folder|0|2
project|0|1
media-note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|0
media-note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1
```

### Activity Log Benefits

1. **Fast Polling**: Read only new lines since last check (byte offset tracking)
2. **Minimal I/O**: Activity log is small compared to CRDT files
3. **Ordered Playback**: Sequence numbers ensure correct ordering
4. **Type Filtering**: Process only item types you care about
5. **No Parsing Overhead**: Simple pipe-delimited format

## Deletion Log Format

### File Location

Each instance maintains its own deletion log:

```
{SD}/deleted/{profileId}.{instanceId}.{timestamp}.log
```

Note: Legacy locations (`{SD}/deletion/`) and formats (`.jsonl`, `.deletions`) are also read for backward compatibility.

### Format Specification

**Encoding**: Pipe-delimited text, one entry per line

**Pattern**: `{type}|{type_id}|{timestamp}|{vector_clock_json}`

**Components**:

- `type`: Item type — **`note`, `task`, `reference`, or `chat-channel`**: the non-singleton, individually-creatable entity types with their own file set. Singleton items (folder, project, virtual-folder) are **not** recorded in the deletion log; their individual deletions are encoded in the CRDT document and propagate via the activity log.
- `type_id`: Base32 ID of the deleted item
- `timestamp`: Unix milliseconds when deletion occurred
- `vector_clock_json`: JSON object with the vector clock at deletion time

**Vector Clock Structure**:

```typescript
interface VectorClock {
  [instanceId: string]: {
    sequence: number; // Highest applied sequence number
    offset: number; // Byte offset in the log file
    file: string; // Log file name
  };
}
```

### Example Deletion Log

```
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1702234567890|{"macbook-abc123":{"sequence":42,"offset":8192,"file":"macbook-abc123.1702234567890.crdtlog"}}
task|z9y8x7w6v5u4t3s2r1q0p9n8m7k6|1702234600000|{"macbook-abc123":{"sequence":17,"offset":2048,"file":"macbook-abc123.1702234600000.crdtlog"},"iphone-xyz789":{"sequence":5,"offset":1024,"file":"iphone-xyz789.1702234590000.crdtlog"}}
```

### Vector Clock Conflict Resolution

The vector clock determines which updates were included when the item was deleted. This enables conflict resolution:

**Scenario 1: Delete vs. Update (Same Instance)**

```
Instance A:
  - Sequence 10: Edit note
  - Sequence 11: Delete note (vectorClock: {A: {sequence: 11, ...}})

Instance B:
  - Sees deletion with vectorClock indicating sequence 11
  - B's last update was sequence 10
  - Deletion wins (B discards local changes)
```

**Scenario 2: Concurrent Delete and Update (Different Instances)**

```
Instance A:
  - Sequence 10: Delete note (vectorClock: {A: {sequence: 10, ...}, B: {sequence: 5, ...}})

Instance B:
  - Sequence 6: Edit note (while A was deleting)
  - Sees deletion but notice B's sequence 6 > vectorClock.B.sequence 5
  - Update wins (B resurrects the note)
```

### Deletion Log Benefits

1. **Conflict Resolution**: Vector clock determines delete vs. update precedence
2. **Garbage Collection**: Safely clean up old CRDT files after deletion syncs
3. **Audit Trail**: Full history of deletions with timestamps
4. **Idempotent**: Re-applying same deletion is safe
5. **Atomic**: Each deletion entry is a complete, self-contained record

## Polling Groups and Fallback Strategy

### Polling Group Architecture

NoteCove uses a "polling group" system to efficiently scan activity logs across multiple instances:

```typescript
interface PollingGroup {
  instanceIds: string[]; // Instances to poll
  lastPollPositions: Map<string, number>; // Byte offset per instance
  pollInterval: number; // Milliseconds between polls
}
```

### Fast Path vs. Polling

**Fast Path (File Watching)**:

- File system watching detects new CRDT log files
- Triggers immediate sync for that specific item
- Low latency (< 1s typically)

**Polling Fallback**:

- Activity log polling runs on fixed interval (default: 5s)
- Discovers changes missed by file watching
- Handles edge cases (file watching failures, network interruptions)

### Polling Strategy

1. **Read activity log**: From last known byte offset to end
2. **Parse new entries**: Extract item type, item ID, sequence
3. **Determine relevance**: Filter by item types this instance cares about
4. **Load CRDT updates**: Read corresponding .crdtlog files
5. **Apply updates**: Merge into local Y.Doc instances
6. **Update cache**: Sync to SQLite for quick queries

### Polling Interval Tuning

- **Default**: 5 seconds (balance between latency and I/O)
- **Heavy usage**: Increase interval to reduce I/O overhead
- **Real-time collaboration**: Decrease interval for lower latency

### Handoff from Polling to Fast Path

When polling discovers a new activity entry:

1. **Polling detects**: `note|{noteId}|1`
2. **Load CRDT file**: Read `{SD}/notes/{first}/{second}/{noteId}/logs/*.crdtlog`
3. **Set up file watch**: Start watching the note's logs directory
4. **Handoff complete**: Future updates use fast path (file watching)

This ensures:

- **Quick discovery**: Polling finds new items within interval
- **Low latency updates**: File watching handles subsequent changes
- **Resource efficiency**: Don't watch every possible note path

### Polling Group Priority System

The polling group uses a **two-tier priority system** to allocate polling bandwidth:

- **High priority** (80% of capacity): Items the user is actively viewing — open in an editor, visible in a list, or displayed on a kanban board
- **Normal priority** (20% of capacity): All other items (from full repolls, fast-path handoffs not yet promoted)

The `normalPriorityReserve` setting (default `0.2`) controls this split. When both queues have items, high-priority items get `1 - normalPriorityReserve` of the batch capacity.

**Priority registration pipeline:**

Items become high priority when the renderer reports them as visible:

1. **Renderer** calls `reportVisibleNotes()` / `reportVisibleTasks()` via `useWindowState` hook
2. **Preload/IPC** forwards to main process via `windowState:reportVisibleNotes` / `windowState:reportVisibleTasks`
3. **WindowStateManager** tracks visible items per window, deduplicates across windows
4. **SDWatcherManager** calls `updateHighPriorityNotes()` / `updateHighPriorityTasks()` which group by SD and call `pollingGroup.setItemsInLists(sdId, itemType, itemIds)`
5. **PollingGroup** promotes matching items to the high-priority queue

**Checklist for adding new item types:**

When adding a new item type that uses CRDT sync (like notes and tasks do), ensure it gets priority tracking:

- [ ] Add `reportVisible{ItemType}s` to the preload API (`window-api.ts`)
- [ ] Add type declaration in `electron.d.ts` and stubs in `browser-stub.ts` / `web-client.ts`
- [ ] Add `updateVisible{ItemType}s` and `getAllVisible{ItemType}s` to `WindowStateManager`
- [ ] Add `updateHighPriority{ItemType}s` to `SDWatcherManager`
- [ ] Wire up the IPC handler and sync helper in `index.ts`
- [ ] Add `reportVisible{ItemType}s` to `useWindowState` hook
- [ ] Call `reportVisible{ItemType}s` from renderer components that display the items

Without this wiring, the new item type will only get 20% of polling bandwidth and will sync noticeably slower than prioritized types.

## Directory Sharding for Scalability

### Problem: Large Directory Performance

File systems degrade with many entries in a single directory:

- **Listing**: O(n) or worse on many filesystems
- **Lookup**: Can be slow with 10,000+ entries
- **Cloud sync**: Some providers struggle with large directories

### Solution: Two-Level Sharding

Use first two characters of Base32 IDs for directory structure:

```
{SD}/notes/{first}/{second}/{noteId}/
{SD}/tasks/{first}/{second}/{taskId}/
```

Attachments are stored within each item's directory:

```
{SD}/notes/{first}/{second}/{noteId}/attachments/
{SD}/tasks/{first}/{second}/{taskId}/attachments/
```

### Sharding Benefits

**Performance**:

- Each directory contains ~20-100 items (instead of 10,000+)
- Fast listing and lookup operations
- Better cloud sync performance

**Example with 10,000 notes**:

- **Without sharding**: 10,000 entries in `notes/` directory
- **With sharding**: 26 × 26 = 676 directories, ~15 notes per directory

### Sharding Implementation

```typescript
/**
 * Get sharded path for an item
 * @param baseDir - 'notes' or 'tasks'
 * @param id - Base32 ID (26 characters)
 * @returns Path like 'notes/a/b/a1b2c3.../
 */
export function getShardedPath(baseDir: string, id: string): string {
  const first = id[0];
  const second = id[1];
  return `${baseDir}/${first}/${second}/${id}/`;
}
```

### Sharding Trade-offs

**Advantages**:

- Dramatically improved filesystem performance
- Better cloud sync reliability
- Easier to navigate in file browser (organized structure)

**Disadvantages**:

- More complex path resolution
- Migration required for existing data
- Empty shard directories for unused letter combinations

## Implementation Files

### Desktop (packages/desktop/src/main/)

| File                    | Purpose                           |
| ----------------------- | --------------------------------- |
| `sd-watcher-manager.ts` | File system watching coordination |

### Shared (packages/shared/src/storage/)

| File                        | Purpose                                   |
| --------------------------- | ----------------------------------------- |
| `activity-logger.ts`        | Write activity log entries                |
| `activity-sync.ts`          | Read and process activity logs            |
| `deletion-logger.ts`        | Write deletion log entries                |
| `deletion-sync.ts`          | Read and process deletion logs            |
| `polling-group.ts`          | Polling group orchestration               |
| `activity-log.ts`           | Activity log parsing utilities            |
| `deletion-log.ts`           | Deletion log parsing utilities            |
| `note-storage-manager.ts`   | Note CRDT storage with compression        |
| `folder-storage-manager.ts` | Folder tree CRDT storage with compression |
| `task-storage-manager.ts`   | Task CRDT storage with compression        |
| `project-storage.ts`        | Per-project CRDT storage with compression |
| `projects-storage.ts`       | Projects config CRDT storage              |
| `snapshot-cleanup.ts`       | Deterministic exponential decay cleanup   |
| `append-log-manager.ts`     | High-level orchestrator for all managers  |

### Shared (packages/shared/src/utils/)

| File       | Purpose                   |
| ---------- | ------------------------- |
| `index.ts` | `getShardedPath()` helper |

## Testing Recommendations

### Activity Log Tests

1. **Format validation**: Ensure proper pipe-delimited format
2. **Sequence ordering**: Verify monotonically increasing sequences
3. **Singleton handling**: Test `folder|0|1` pattern
4. **Media format**: Test `media-note|{noteId}|{ordinal}` pattern
5. **Concurrent writes**: Multiple instances writing simultaneously

### Deletion Log Tests

1. **Vector clock resolution**: Delete vs. update conflicts
2. **Concurrent deletions**: Multiple instances deleting same item
3. **Resurrection**: Update after delete (update wins if newer)
4. **JSON parsing**: Malformed entries don't crash sync
5. **Large vector clocks**: Many instances contribute updates

### Polling Tests

1. **Byte offset tracking**: Resume from correct position
2. **Missed changes**: File watching disabled, polling catches changes
3. **Polling interval**: Verify interval respects configured value
4. **Handoff**: Polling → file watching transition
5. **Cleanup**: Old polling groups removed when instances disappear

### Sharding Tests

1. **Path generation**: Verify `getShardedPath()` correctness
2. **Migration**: Flat → sharded structure conversion
3. **Collisions**: Same first two characters don't conflict
4. **Edge cases**: IDs with special characters, unicode
5. **Performance**: Large directory (10,000+ items) vs. sharded

## Performance Characteristics

### Activity Log Polling

- **I/O per poll**: 1 read per active instance (~5-10 instances typical)
- **Parse cost**: O(n) where n = new entries since last poll
- **Memory**: O(1) - streaming parse, no full file load

### Deletion Log Processing

- **I/O per sync**: 1 read per active instance
- **Parse cost**: O(n) JSON parsing where n = deletion entries
- **Memory**: O(n) - must keep vector clock data in memory

### Sharding Overhead

- **Path resolution**: O(1) - simple string manipulation
- **Directory creation**: Lazy - only create shards as needed
- **Migration cost**: O(n) where n = total items (one-time)

## Next Steps

- [Learn about storage architecture](/architecture/storage-architecture)
- [Understand CRDT implementation](/architecture/storage-architecture#crdt-implementation)
- [View storage format specification](./format-design.md)
