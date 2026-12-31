---
status: active
date: 2026-01-29
tags: [storage, crdt, yjs, file-format, sync]
---

# NoteCove Storage Format Design Document

Version: 3.0
Date: 2026-01-29
Status: Final Design

## Overview

NoteCove uses a file-based CRDT storage system designed for reliable sync across cloud storage providers (Google Drive, Dropbox, iCloud, OneDrive). This document specifies the storage format, sync behavior, and error handling for implementation across platforms (Desktop/Electron, iOS).

### Design Goals

1. **Minimal file churn** - Reduce create/delete operations that trigger cloud sync noise
2. **Crash resilience** - Recover gracefully from incomplete writes
3. **Fast startup** - Display cached state immediately, sync in background
4. **History preservation** - Retain full edit history for timeline scrubbing
5. **Cross-platform** - Format must work identically on all platforms

---

## Directory Structure

### Storage Directory (SD) Layout

```
{SD_ROOT}/
├── SD_ID                           # UUID identifying this storage directory
├── SD_VERSION                      # Format version ("1"; "2" for encrypted SDs, see below)
├── profiles/
│   └── {profileId}.json            # Profile presence announcement
├── notes/
│   └── {first}/{second}/{noteId}/  # Two-level sharding: first=noteId[0], second=noteId[1]
│       ├── logs/                    # Example: "5Xwulp..." → notes/5/x/5Xwulp.../
│       │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│       │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│       ├── snapshots/
│       │   └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
│       └── attachments/
│           ├── {attachmentId}.meta.json
│           └── {attachmentId}.{ext}
├── tasks/
│   └── {first}/{second}/{taskId}/  # Two-level sharding: first=taskId[0], second=taskId[1]
│       ├── logs/
│       │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│       │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│       ├── snapshots/
│       │   └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
│       └── attachments/
│           ├── {attachmentId}.meta.json
│           └── {attachmentId}.{ext}
├── channels/
│   └── {first}/{second}/{channelId}/  # Two-level sharding: first=channelId[0], second=channelId[1]
│       ├── logs/
│       │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│       │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│       ├── snapshots/
│       │   └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
│       └── attachments/
│           ├── {attachmentId}.meta.json
│           └── {attachmentId}.{ext}
├── folders/                        # Singleton (one CRDT doc per SD)
│   ├── logs/
│   │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│   │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│   └── snapshots/
│       └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
├── projects/                       # Singleton (one CRDT doc per SD)
│   ├── logs/
│   │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│   │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│   └── snapshots/
│       └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
├── virtual-folders/                # Singleton (one CRDT doc per SD) - Smart Folders
│   ├── logs/
│   │   ├── {profileId}.{instanceId}.{timestamp}.crdtlog
│   │   └── {profileId}.{instanceId}.{timestamp}.crdtlog.zst
│   └── snapshots/
│       └── {profileId}.{instanceId}.{timestamp}.snapshot.zst
├── activity/
│   └── {profileId}.{instanceId}.{timestamp}.log
└── deleted/
    └── {profileId}.{instanceId}.{timestamp}.log
```

### Path Conventions

| Component    | Format                       | Example                                |
| ------------ | ---------------------------- | -------------------------------------- |
| SD_ID        | UUID v4                      | `550e8400-e29b-41d4-a716-446655440000` |
| profileId    | 26-char Crockford base32     | `01h5t3e7k2m4n6p8q0r2s4t6v8`           |
| instanceId   | 26-char Crockford base32     | `01h9a3b5c7d9e1f3g5h7j9k1m3`           |
| noteId       | 26-char Crockford base32     | `01hx2y4z6a8b0c2d4e6f8g0h2j`           |
| attachmentId | 26-char Crockford base32     | `01j3k5m7n9p1q3r5s7t9v1w3x5`           |
| timestamp    | Unix milliseconds (UTC)      | `1699028345123`                        |
| first/second | First/second char of item ID | `0/1` (from `01hx...`)                 |

#### Directory Sharding Convention

**CRITICAL**: Sharding uses **single characters**, not multi-character prefixes.

Notes and tasks use two-level directory sharding to avoid filesystem performance issues with large numbers of items in a single directory:

- **Pattern**: `{baseDir}/{firstChar}/{secondChar}/{itemId}/`
- **firstChar**: The first character of the item ID (index 0), lowercased
- **secondChar**: The second character of the item ID (index 1), lowercased

**Examples**:

| Item ID                      | Sharded Path                            |
| ---------------------------- | --------------------------------------- |
| `5Xwulp7vQOCoGo-BCzIxFA`     | `notes/5/x/5Xwulp7vQOCoGo-BCzIxFA/`     |
| `1vf4rw7mqj4zjwmqw41ym2nh0c` | `notes/1/v/1vf4rw7mqj4zjwmqw41ym2nh0c/` |
| `AUFfEd1mRyiqGN7PLsSE8w`     | `notes/a/u/AUFfEd1mRyiqGN7PLsSE8w/`     |
| `task-abc123`                | `tasks/t/a/task-abc123/`                |

**Implementation Reference**:

- TypeScript: `packages/shared/src/utils/sharding.ts` (`getShardedPath()`)
- iOS Swift: `packages/ios/NoteCove/Storage/StorageDirectoryManager.swift` (various path methods)

This distributes items across up to 36×36 = 1,296 directories (for alphanumeric IDs), keeping directory sizes manageable even with millions of items.

**Common Implementation Error**: Using multi-character prefixes (e.g., `notes/1v/f4/`) is INCORRECT and will cause files to be written to different locations than expected, breaking snapshot loading and cross-platform sync.

### Filename Format

**Log files:** `{profileId}.{instanceId}.{timestamp}.crdtlog`

- `profileId`: The profile that owns this log
- `instanceId`: The app instance that created/owns this log
- `timestamp`: Creation time in milliseconds since Unix epoch (UTC)
- Dot-separated (not underscore-separated)

**Snapshot files:** `{profileId}.{instanceId}.{timestamp}.snapshot.zst`

- Same convention as log files, with `.zst` extension for zstd compression
- Timestamp indicates when snapshot was created

**Activity log files:** `{profileId}.{instanceId}.{timestamp}.log`

- Plain text, one entry per line
- Timestamped to support rollover

**Deletion log files:** `{profileId}.{instanceId}.{timestamp}.log`

- Stored in `{SD}/deleted/`
- Pipe-delimited format (see Deletion Log section)

**Dropped-activity sidecar files:** `{profileId}.{instanceId}.dropped.jsonl` (gh#92)

- Stored in `{SD}/activity/`, alongside the timestamped activity logs
- Deliberately deviates from the timestamped-rollover convention above:
  - **Not timestamped** — one file per profile/instance, appended to for the
    instance's lifetime. These records are an exceptional/diagnostic path (an
    activity-log write that exhausted its retries), expected to be rare, so
    there's no volume to roll over and a single file is simpler for the admin
    CLI to scan (`checkDroppedActivityEntries`).
  - **`.jsonl` not `.log`** — one JSON object per line (`DroppedActivityRecord`
    in `packages/shared/src/storage/activity-logger.ts`), not the activity
    log's pipe-delimited plain-text format, since each record carries a
    free-form error message that needs unambiguous encoding.
  - Not consumed by `ActivitySync` / peer sync at all — it's a local
    operator-visibility trail, read only by the admin CLI's health check.

**Timestamp collision handling:** If an instance would create a file with a timestamp <= any existing file it created, use `max(existing_timestamps) + 1`.

---

## File Formats

### CRDT Log File Format (.crdtlog)

Append-only log containing CRDT update records.

#### File Header (5 bytes)

| Offset | Size | Description                                |
| ------ | ---- | ------------------------------------------ |
| 0      | 4    | Magic number: `NCLG` (0x4E 0x43 0x4C 0x47) |
| 4      | 1    | Version: `0x01`                            |

#### Record Format

Records immediately follow the header. Each record:

| Field     | Encoding        | Description                                              |
| --------- | --------------- | -------------------------------------------------------- |
| length    | varint (LEB128) | Length of remaining fields (timestamp + sequence + data) |
| timestamp | fixed 64-bit BE | Unix milliseconds (UTC) when change was made             |
| sequence  | varint (LEB128) | Per-instance sequence number (starts at 1)               |
| data      | bytes           | Raw Yjs update (`Y.encodeStateAsUpdate()` differential)  |

#### Termination Sentinel

A record with `length = 0` indicates the log is finalized (no more appends):

| Field  | Value                         |
| ------ | ----------------------------- |
| length | `0x00` (varint encoding of 0) |

#### Example Binary Layout

```
Offset  Bytes           Description
------  --------------  ----------------------------------
0x0000  4E 43 4C 47     Magic "NCLG"
0x0004  01              Version 1
0x0005  8F 01           Varint: length = 143 bytes
0x0007  00 00 01 8C...  64-bit timestamp (8 bytes)
0x000F  01              Varint: sequence = 1
0x0010  [135 bytes]     Yjs update data
0x009D  A2 03           Varint: length = 418 bytes
...
0xNNNN  00              Termination sentinel (length = 0)
```

#### Size Limit

When a log file exceeds **10 MB**, the instance:

1. Writes termination sentinel (length = 0)
2. Creates a new log file with current timestamp
3. Compresses the old log to `.crdtlog.zst` using zstd

---

### Compressed CRDT Log File Format (.crdtlog.zst)

A `.crdtlog.zst` file is a standard zstd-compressed `.crdtlog` file. When decompressed, it contains the exact same binary format as `.crdtlog` (header + records + termination sentinel).

**Compression details:**

- Compression occurs after log rotation (old log finalized, new log created)
- Desktop uses native `zstd` Node.js bindings
- iOS uses `zstd.swift` SPM package (wraps facebook/zstd C library, iOS 13+)
- Original `.crdtlog` file is deleted after successful compression
- Compressed files are never appended to (they are read-only)

**Reading compressed files:**

1. Detect `.crdtlog.zst` extension
2. Read entire file into memory
3. Decompress with zstd
4. Parse decompressed bytes as standard `.crdtlog` format

---

### Snapshot File Format (.snapshot / .snapshot.zst)

Full document state at a point in time, with vector clock.

#### File Header (6 bytes)

| Offset | Size | Description                                 |
| ------ | ---- | ------------------------------------------- |
| 0      | 4    | Magic number: `NCSS` (0x4E 0x43 0x53 0x53)  |
| 4      | 1    | Version: `0x01`                             |
| 5      | 1    | Status: `0x00` = writing, `0x01` = complete |

#### Vector Clock Section

| Field       | Encoding | Description                    |
| ----------- | -------- | ------------------------------ |
| entry_count | varint   | Number of vector clock entries |

For each entry:

| Field           | Encoding    | Description                                        |
| --------------- | ----------- | -------------------------------------------------- |
| instance_id_len | varint      | Length of instance ID string                       |
| instance_id     | UTF-8 bytes | Instance ID (26-char Crockford base32)             |
| sequence        | varint      | Highest sequence number seen from this instance    |
| offset          | varint      | Byte offset in that instance's log file            |
| filename_len    | varint      | Length of log filename                             |
| filename        | UTF-8 bytes | Log filename (e.g., `abc123.def456.1699028345123`) |

#### Document State Section

| Field           | Encoding | Description                                       |
| --------------- | -------- | ------------------------------------------------- |
| remaining bytes | raw      | Yjs document state (`Y.encodeStateAsUpdate(doc)`) |

#### Snapshot Compression

New snapshots are written with zstd compression (`.snapshot.zst`). The entire file (header + vector clock + document state) is compressed as a single zstd frame. Uncompressed `.snapshot` files are supported for backward compatibility.

#### Write Protocol

**Compressed snapshots (`.snapshot.zst`):**

1. Assemble complete file in memory (header + vector clock + document state) with status = `0x01`
2. Compress the entire file as a single zstd frame
3. Write compressed data to temporary file (`{filename}.tmp`)
4. Atomically rename temp file to final path

**Uncompressed snapshots (`.snapshot`, legacy):**

1. Write header with status = `0x00`
2. Write vector clock
3. Write document state
4. `fsync()` to disk
5. Seek to offset 5, write status = `0x01`
6. `fsync()` to disk

**Readers MUST skip snapshots with status = `0x00`** (incomplete write).

#### Snapshot Selection Algorithm

When loading a document, select the best snapshot:

1. List all snapshot files in `snapshots/` directory (both `.snapshot` and `.snapshot.zst`)
2. Sort by timestamp (extracted from filename) descending (newest first)
3. For each snapshot in order:
   - Read header (decompress first if `.zst`)
   - If status = `0x01` (complete), use this snapshot
   - If status = `0x00` (incomplete), skip and try next
4. If no complete snapshots found, load from logs only

**Rationale:** Most recent timestamp correlates with highest vector clock coverage (more changes incorporated). Filename-based sorting is fast -- no need to read file contents to rank candidates.

#### Snapshot Cleanup (Exponential Decay)

Snapshots are retained with exponential decay -- more recent snapshots are kept at higher frequency, older ones are thinned out:

- Most recent snapshot from each instance
- One snapshot every ~7 days for the past 4 weeks
- One snapshot per month for the past 12 months
- One snapshot per year beyond that

**Critical:** The cleanup algorithm is **deterministic** -- given the same set of snapshot files, all instances must independently select the same files for deletion. This prevents race conditions since snapshot cleanup is an exception to the single-writer rule (any instance may delete any snapshot).

Implementation uses consistent time boundaries (ISO week numbers, month starts) and always selects the earliest snapshot per bucket.

---

### Activity Log Format (.log)

Plain text, one entry per line. Each instance writes only to its own log file.

#### File Location

```
{SD}/activity/{profileId}.{instanceId}.{timestamp}.log
```

#### Entry Format

```
{itemtype}|{itemid}|{sequenceno}\n
```

| Field      | Description                                                      |
| ---------- | ---------------------------------------------------------------- |
| itemtype   | Type of item modified (see Item Types below)                     |
| itemid     | Base32 ID of the item, or `0` for singletons (folders, projects) |
| sequenceno | CRDT sequence number for this update                             |

#### Item Types

| Item Type       | Description                        | Item ID Format      | Example Entry                              |
| --------------- | ---------------------------------- | ------------------- | ------------------------------------------ |
| `note`          | Note CRDT update                   | Note ID (base32)    | `note\|a1b2c3...\|1`                       |
| `task`          | Task CRDT update                   | Task ID (base32)    | `task\|z9y8x7...\|1`                       |
| `folder`        | Folder tree update (singleton)     | `0`                 | `folder\|0\|1`                             |
| `project`       | Projects config update (singleton) | `0`                 | `project\|0\|1`                            |
| `media-note`    | Media attached to note             | Note ID             | `media-note\|a1b2c3...\|{attachmentId}`    |
| `media-task`    | Media attached to task             | Task ID             | `media-task\|z9y8x7...\|{attachmentId}`    |
| `chat-channel`  | Chat channel CRDT update           | Channel ID (base32) | `chat-channel\|c4d5e6...\|1`               |
| `media-channel` | Media attached to chat channel     | Channel ID          | `media-channel\|c4d5e6...\|{attachmentId}` |

#### Write Behavior

Every write **always appends** a new line, even for consecutive edits to the same item.

**Rationale:** A pure append-only write path is simpler and safer:

- Avoids read-modify-write complexity (no truncation, no atomic rewrite needed).
- Cloud sync services (iCloud, Dropbox) handle append-only files efficiently; rewriting file content can cause unnecessary full-file syncs.
- Compaction (at 100,000 entries) handles log growth — unbounded growth from rapid typing is not a practical concern.

Readers already deduplicate by `(itemtype, itemid)` during compaction, so redundant entries for the same item are harmless.

#### Example

User edits note A (seq 1), then note A (seq 2), then task B (seq 1), then note A (seq 3):

```
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1      # Note A, seq 1
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|2      # Note A, seq 2 (appended, not replaced)
task|z9y8x7w6v5u4t3s2r1q0p9n8m7k6|1      # Task B, seq 1
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|3      # Note A, seq 3
```

Compaction will later deduplicate this to keep only the last entry per `(itemtype, itemid)`.

#### Compaction

When activity log reaches **100,000 entries**, compact the file:

1. For each `(item_id, type_name)` pair, retain only the line with the highest `sequence_no`
2. Sort retained entries by original line number
3. Keep the most recent 10,000 entries
4. Write to a new file, then delete the prior activity file

See `ADR/storage/Storage_Implementation_Tenets.md` for the full compaction algorithm.

---

### Deletion Log Format

Stored in `{SD}/deleted/{profileId}.{instanceId}.{timestamp}.log`

#### Entry Format

Pipe-delimited, one entry per line:

```
{type}|{type_id}|{timestamp}|{vector_clock_json}
```

| Field             | Description                                                                                                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| type              | Item type (`note`, `task`, `reference`, `chat-channel`) — non-singleton, individually-creatable types only; singletons (folder, project, virtual-folder) are not recorded here (see `sync-coordination.md`) |
| type_id           | Item ID (base32), or `0` for singletons                                                                                                                                                                     |
| timestamp         | Unix milliseconds when deletion occurred                                                                                                                                                                    |
| vector_clock_json | JSON object with the vector clock at deletion time                                                                                                                                                          |

#### Example

```
note|a1b2c3d4e5f6g7h8j9k0m1n2p3q4|1702234567890|{"macbook-abc123":{"sequence":42,"offset":8192,"file":"macbook-abc123.1702234567890.crdtlog"}}
```

#### Vector Clock Conflict Resolution

See `ADR/storage/Storage_Implementation_Tenets.md` for the full deletion conflict resolution algorithm, including the decision tree for concurrent delete-vs-update scenarios.

---

## Encrypted Storage Directories (SD_VERSION 2)

An SD whose `SD_VERSION` is `2` is encrypted at rest. Every file except `SD_ID`, `SD_VERSION`,
`keys/KEYINFO`, `keys/{slotId}.slot` and `MIGRATED_TO` is wrapped in the NCE1 frame format
(per-file HKDF key, random per-frame nonce, AES-256-GCM). The formats described in this document
(crdtlog, snapshot, activity log, deletion log, media) describe the **logical (plaintext)
content**, unchanged: offsets, sizes, vector clocks and watermarks are all logical, and NCE1 is
applied and removed below the storage layer by the encrypting file system adapter.

The activity log is plain text only on `SD_VERSION` 1 SDs; on version 2 SDs it is encrypted like
everything else. See `security/encryption-at-rest.md` for the format, key model and conversion
protocol.

---

## Encoding Details

### Variable-Length Integer (Varint / LEB128)

Unsigned LEB128 encoding for length and sequence fields:

```
Value       Encoded Bytes
-------     -------------
0           00
1           01
127         7F
128         80 01
16383       FF 7F
16384       80 80 01
```

**Decoding algorithm:**

```
result = 0
shift = 0
while true:
    byte = read_byte()
    result |= (byte & 0x7F) << shift
    if (byte & 0x80) == 0:
        break
    shift += 7
return result
```

### Fixed 64-bit Timestamp

Big-endian, unsigned, milliseconds since Unix epoch (UTC).

```
Timestamp: 1699028345123 (2023-11-03T15:19:05.123Z)
Encoded:   00 00 01 8B E8 2D 8D 23
```

---

## Vector Clock

### Structure

```typescript
type VectorClock = {
  [instanceId: string]: {
    sequence: number; // Highest sequence number seen
    offset: number; // Byte offset after that record in log file
    file: string; // Log filename (without extension)
  };
};
```

### Example

```json
{
  "01h5t3e7k2m4n6p8q0r2s4t6v8": {
    "sequence": 150,
    "offset": 48230,
    "file": "abc123.01h5t3e7k2m4n6p8q0r2s4t6v8.1699028345123"
  },
  "01h9a3b5c7d9e1f3g5h7j9k1m3": {
    "sequence": 42,
    "offset": 12500,
    "file": "def456.01h9a3b5c7d9e1f3g5h7j9k1m3.1699100000000"
  }
}
```

### Semantics

- **sequence**: Per-instance, per-document, monotonically increasing (no holes)
- **offset**: Byte position immediately after the last processed record
- **file**: Which log file contains that sequence number

This allows an instance to resume reading from exactly where it left off without re-scanning.

**Not the same type as `packages/shared/src/utils/vector-clock.ts`'s `VectorClock`.** That module exports a simpler `Record<instanceId, number>` shape (just the sequence, no offset/file) used for causality comparisons that don't need log-resume bookkeeping — e.g. deletion-log entries and any feature comparing "has instance X seen at least sequence N from instance Y" without needing to resume reading a log file. Both are called "vector clock" in this codebase; there is no automatic conversion between them. A per-item cache (e.g. a `*_sync_state` table) that needs both — the rich resumable-read clock above for its own polling, and the simple comparable clock for exposing to a feature that only needs causality comparison — must store or derive both explicitly; don't assume one can be read as the other.

---

## Sync and Polling Behavior

### Startup Sequence

1. **Load from database** - Display cached states immediately
2. **Scan activity logs** - Check for changes since last run
3. **For each changed item:**
   - Read new log entries (using stored vector clock to skip already-seen)
   - Apply Yjs updates to in-memory document
   - Update display
4. **Background polling** - Continue checking for changes periodically

### Polling Algorithm

```
every POLL_INTERVAL (e.g., 5 seconds):
    for each registered SD:
        scan activity/ directory for all .log files
        for each activity log:
            read entries after last_seen_offset
            for each new entry (itemtype, itemid, seq):
                if item is open or cached:
                    check log files for that item
                    apply any new updates
        update last_seen_offset for each activity log
```

### Writing Changes

When the user edits an item:

1. Generate Yjs update (`Y.encodeStateAsUpdate(doc, prevState)`)
2. Increment sequence number for this item
3. Append record to current log file:
   - If no current log file, create one
   - If current log file exceeds 10MB, finalize, compress old, and create new
4. Append new line to activity log (always append, regardless of last item written)
5. Update database snapshot (debounced, or on item close)

### Cross-Instance Coordination

Instances coordinate via activity logs:

- Each instance writes only to its own activity log
- All instances read all activity logs
- No locking required (single writer per file)

---

## Error Handling

### Incomplete Log Record

**Detection:** `length` field indicates more bytes than remaining in file.

**Cause:** Crash during write, or sync completed before write finished.

**Handling (reading instance):**

- Stop reading at the incomplete record
- Record the offset of the incomplete record
- Check back later (record may complete after sync)
- For truncated files during cloud sync, throw error to trigger retry with exponential backoff

**Handling (writing instance on restart):**

- Detect own incomplete record (compare expected offset in DB vs actual file size)
- Truncate file to last complete record
- Continue appending

### Incomplete Snapshot

**Detection:** Status byte = `0x00`

**Handling:** Skip this snapshot, use next best available.

### Missing Log File

**Cause:** File deleted, sync incomplete, or corruption.

**Handling:**

- If snapshot exists, load from snapshot
- Log warning
- Continue operation (data from that instance may be incomplete)

### Activity Log Rolled

**Detection:** Instance's recorded offset exceeds current activity log size.

**Handling:**

1. Show progress bar explaining rescan needed
2. Scan all item directories to rebuild state
3. Update recorded offsets

### Corrupt Magic Number

**Detection:** First 4 bytes don't match expected magic.

**Handling:**

- Log error with filename
- Skip file entirely
- Alert user if persistent

---

## Database Schema

### Instance Identity

```sql
-- Stored in app_state table
-- Key: 'instance_id'
-- Value: 26-char Crockford base32 string, generated on first run
```

### Note Sync State

```sql
CREATE TABLE note_sync_state (
  note_id TEXT PRIMARY KEY,
  sd_id TEXT NOT NULL,
  vector_clock TEXT NOT NULL,      -- JSON: VectorClock structure
  document_state BLOB NOT NULL,    -- Yjs encoded state
  updated_at INTEGER NOT NULL      -- Unix timestamp of last update
);

CREATE INDEX idx_note_sync_state_sd ON note_sync_state(sd_id);
```

### Folder Sync State

```sql
CREATE TABLE folder_sync_state (
  sd_id TEXT PRIMARY KEY,
  vector_clock TEXT NOT NULL,
  document_state BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### Task Sync State

```sql
CREATE TABLE task_sync_state (
  task_id TEXT NOT NULL,
  sd_id TEXT NOT NULL,
  vector_clock TEXT NOT NULL,
  document_state BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (task_id, sd_id)
);
```

### Chat Channel Sync State

```sql
CREATE TABLE chat_channel_sync_state (
  channel_id TEXT NOT NULL,
  sd_id TEXT NOT NULL,
  vector_clock TEXT NOT NULL,
  document_state BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, sd_id)
);

CREATE INDEX idx_chat_channel_sync_state_sd_id ON chat_channel_sync_state(sd_id);
CREATE INDEX idx_chat_channel_sync_state_updated_at ON chat_channel_sync_state(updated_at);
```

> **Not yet wired into the load path.** This table is created by migration v58 and
> exercised by a migration test, but `channel-storage-manager.ts`'s channel-load path
> does not yet consult or populate it — every channel load still replays the log files
> directly. It exists as scaffolding for a future fast-load cache tier; see the
> `channel-storage-manager.ts` header comment for the current (not-yet-connected) state.

### Projects Sync State

```sql
CREATE TABLE projects_sync_state (
  sd_id TEXT PRIMARY KEY,
  vector_clock TEXT NOT NULL,
  document_state BLOB NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### Project Sync State (DEPRECATED)

> **Deprecated.** This table was introduced in desktop v12 for per-project CRDT sync
> state but was superseded by `projects_sync_state` (above), which stores all projects
> in a single CRDT document per SD. The table still exists on desktop (created by the
> v12 migration) but is unused — no code reads from or writes to it. It was never
> created on iOS.

### Activity Log Tracking

```sql
CREATE TABLE activity_log_state (
  sd_id TEXT NOT NULL,
  instance_id TEXT NOT NULL,
  last_offset INTEGER NOT NULL,    -- Byte offset in activity log
  log_file TEXT NOT NULL,          -- Current log filename being tracked
  PRIMARY KEY (sd_id, instance_id)
);
```

### Sequence Number Tracking

Tracks per-instance sequence numbers for each document.

```sql
CREATE TABLE sequence_state (
  sd_id TEXT NOT NULL,
  document_id TEXT NOT NULL,       -- noteId, taskId, 'folder-tree', 'projects', or projectId
  current_sequence INTEGER NOT NULL,
  current_file TEXT NOT NULL,      -- Log filename we're writing to
  current_offset INTEGER NOT NULL, -- Byte offset after last write
  PRIMARY KEY (sd_id, document_id)
);
```

**Verification on startup:**

1. Load sequence_state from DB
2. Check if `current_file` exists and has length >= `current_offset`
3. If yes, use DB values (fast path)
4. If no (file shorter or missing), rescan log files to rebuild state

---

## Snapshot Triggers

### File Snapshots (in SD)

Created when:

- Log file is rotated (exceeds 10MB) - snapshot captures all changes seen so far
- Manual trigger (future feature)

Snapshots are compressed with zstd on both desktop and iOS.

### Database Snapshots

Updated when:

- Item is closed after editing
- Periodically during editing (debounced, e.g., every 30 seconds of idle)
- App shutdown (with progress bar if >5 items pending)

---

## History Viewer Support

### Timeline Reconstruction

1. List all log files for item (all instances), including `.crdtlog.zst`
2. Parse all records (decompress if needed), extract: instance, timestamp, sequence, data
3. Sort by timestamp
4. Group into sessions (gaps > 5 minutes = new session)

### Keyframe Caching

For efficient scrubbing:

1. Generate keyframe snapshots at intervals (every 500 changes or 1 hour of activity)
2. Store in memory (LRU cache)
3. To reconstruct state at time T:
   - Find nearest keyframe before T
   - Apply updates from keyframe to T

### JIT Snapshots

Temporary snapshots generated on-demand for history viewer:

- Stored in memory or temp directory
- Cleaned up when history viewer closes
- Not persisted to SD

---

## Implemented Features

### zstd Compression

Finalized CRDT log files are compressed to `.crdtlog.zst` on log rotation:

- **Desktop**: Uses native `zstd` Node.js bindings (`compress` / `decompress`)
- **iOS**: Uses `zstd.swift` SPM package (wraps facebook/zstd C library, iOS 13+)
  - Compression: Native Swift via `ZstdCompression.swift`
  - Decompression: Pure JS via `fzstd` library in JavaScriptCore bridge

Snapshot files are written as `.snapshot.zst` (zstd compressed).

### Snapshot Cleanup (Exponential Decay)

All platforms implement deterministic snapshot cleanup:

- `snapshot-cleanup.ts` in shared package
- iOS calls via JS bridge (`SnapshotManager.cleanupSnapshotsWithDecay()`)
- Retention: most recent per instance, weekly (4w), monthly (12m), yearly

### iOS Filesystem Snapshots

iOS writes filesystem snapshots (not just database snapshots):

- `SnapshotManager.swift` handles writing and reading
- Triggered on log rotation and periodic intervals
- Cleanup integrated automatically after snapshot write

## Future Considerations

### Garbage Collection (Deferred)

Possible future options:

- Tiered retention (full history recent, snapshots-only older)
- User-initiated archival
- Configurable retention period

### Activity Log Compaction (Phase 15)

Implement the 100,000-entry compaction algorithm described in the Activity Log section. Currently activity logs grow without compaction.

---

## Appendix: Quick Reference

### Magic Numbers

| Type     | Magic  | Hex           |
| -------- | ------ | ------------- |
| Log file | `NCLG` | `4E 43 4C 47` |
| Snapshot | `NCSS` | `4E 43 53 53` |

### File Extensions

| Extension       | Purpose                            |
| --------------- | ---------------------------------- |
| `.crdtlog`      | CRDT update log (append-only)      |
| `.crdtlog.zst`  | Compressed CRDT log (zstd)         |
| `.snapshot`     | Document state snapshot (legacy)   |
| `.snapshot.zst` | Compressed document state snapshot |
| `.log`          | Activity or deletion log (text)    |

### Size Limits

| Item                       | Limit           |
| -------------------------- | --------------- |
| Log file rotation          | 10 MB           |
| Activity log compaction    | 100,000 entries |
| Database snapshot debounce | 30 seconds      |

### Byte Order

| Field         | Order                            |
| ------------- | -------------------------------- |
| Magic numbers | ASCII (big-endian)               |
| Timestamps    | Big-endian                       |
| Varints       | LEB128 (little-endian by nature) |

---

## Implementation Status

### Completed (packages/shared/src/storage/)

| Module                 | File                        | Description                                            |
| ---------------------- | --------------------------- | ------------------------------------------------------ |
| Binary Format          | `binary-format.ts`          | Varint encoding, log/snapshot headers, record parsing  |
| Log Writer             | `log-writer.ts`             | Append-only log writer with 10MB rotation              |
| Log Reader             | `log-reader.ts`             | Log file reader with async generator API, zstd support |
| Snapshot Writer        | `snapshot-writer.ts`        | Crash-safe snapshot writing with zstd compression      |
| Snapshot Reader        | `snapshot-reader.ts`        | Snapshot reading, selection, and decompression         |
| Snapshot Cleanup       | `snapshot-cleanup.ts`       | Deterministic exponential decay cleanup                |
| Note Storage Manager   | `note-storage-manager.ts`   | High-level note loading/saving with compression        |
| Folder Storage Manager | `folder-storage-manager.ts` | Folder tree storage manager with compression           |
| Task Storage Manager   | `task-storage-manager.ts`   | Task storage manager with compression                  |
| Project Storage        | `project-storage.ts`        | Per-project storage manager with compression           |
| Projects Storage       | `projects-storage.ts`       | Shared projects config storage with compression        |
| Crash Recovery         | `crash-recovery.ts`         | Cleanup and recovery utilities                         |
| Log Sync               | `log-sync.ts`               | Multi-instance sync from logs                          |
| Append Log Manager     | `append-log-manager.ts`     | High-level API orchestrating all storage managers      |
| Migration              | `migration.ts`              | Convert old .yjson format to new .crdtlog              |

### Database Schema (packages/shared/src/database/)

Tables:

- `note_sync_state` - Per-note vector clock and document state
- `folder_sync_state` - Folder tree sync state
- `task_sync_state` - Per-task vector clock and document state
- `projects_sync_state` - Shared projects config sync state
- ~~`project_sync_state`~~ - Per-project sync state (DEPRECATED — superseded by `projects_sync_state`)
- `activity_log_state` - Activity log consumption tracking
- `sequence_state` - Per-document sequence tracking

### Debug Tools (packages/shared/tools/)

| Tool               | Usage                                                |
| ------------------ | ---------------------------------------------------- |
| `dump-crdtlog.ts`  | `npx ts-node tools/dump-crdtlog.ts <file.crdtlog>`   |
| `dump-snapshot.ts` | `npx ts-node tools/dump-snapshot.ts <file.snapshot>` |

### Integration Guide

To use the storage format in the desktop app:

```typescript
import { AppendLogManager } from '@notecove/shared/storage';

// Create manager with compression support
const manager = new AppendLogManager(fsAdapter, database, instanceId, {
  compress: zstdCompress,
  decompress: zstdDecompress,
});

// Register storage directories
manager.registerSD('sd-123', '/path/to/storage');

// Write updates
const seq = await manager.writeNoteUpdate('sd-123', 'note-id', yjsUpdate);

// Load notes
const { doc, vectorClock } = await manager.loadNote('sd-123', 'note-id');

// Save snapshots (call periodically or on note close)
await manager.saveNoteSnapshot('sd-123', 'note-id', doc);

// Shutdown (writes termination sentinels)
await manager.shutdown();
```

### Test Coverage

2200+ tests covering:

- Binary format encoding/decoding
- Log file reading/writing (including compressed)
- Snapshot creation, selection, compression, and cleanup
- Storage managers (notes, folders, tasks, projects)
- Crash recovery
- Migration utilities
- zstd compression round-trips
- Exponential decay snapshot retention
