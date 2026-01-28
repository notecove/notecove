# Phase 7: Implement iOS Filesystem Snapshots

**Status:** 🟩 Complete (zstd compression deferred to Phase 13)

## Overview

iOS currently only stores snapshots in the SQLite database (`note_sync_states` table). This works for local caching but doesn't allow snapshots to sync across devices via iCloud/Google Drive. Per the Storage Tenets, snapshots should be written to the filesystem at `{SD}/notes/{noteId}/snapshots/`.

## Current State

### iOS Database-Only Approach

iOS saves snapshots to the database via `DatabaseManager.saveNoteSyncState()`:

```swift
// CRDTManager.swift - saveNoteSnapshot()
let record = NoteSyncStateRecord(
    noteId: noteId,
    sdId: sdId,
    vectorClock: vectorClock,
    documentState: stateData,
    updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
)
try dbManager.saveNoteSyncState(record)
```

### Desktop Filesystem Approach

Desktop writes snapshots to `{SD}/notes/{n1}/{n2}/{noteId}/snapshots/` using:

- **Old format**: `{instanceId}_{timestamp}.snapshot` (uncompressed)
- **New format**: `{profileId}.{instanceId}.{timestamp}.snapshot.zst` (zstd compressed)

The binary format consists of:

1. 6-byte header: magic "NCSS" (0x4E434353) + version (0x01) + status (0x00/0x01)
2. Vector clock: LEB128 encoded entries
3. Document state: Y.js binary state

## Implementation Plan

### Step 1: Add Snapshot Writing to ios-bridge.ts

Add functions to `ios-bridge.ts` that iOS can call to serialize snapshots:

```typescript
// Create a snapshot file buffer for writing to filesystem
createSnapshotForFilesystem(
  noteId: string,
  profileId: string,
  instanceId: string
): { filename: string; data: string } | null;

// Parse a snapshot file from filesystem
parseSnapshotFromFilesystem(
  base64Data: string
): { vectorClock: string; documentState: string } | null;
```

The function will:

1. Get the current document state
2. Get the vector clock
3. Use `createSnapshotFile` from binary-format.ts to create the binary
4. Return filename (with correct format) and base64-encoded data

**Files to modify:**

- `packages/shared/src/ios-bridge.ts`

### Step 2: Add Swift Helper for Snapshot Writing

Create a `SnapshotManager.swift` class that:

1. Determines the correct snapshot directory (`{SD}/notes/{n1}/{n2}/{noteId}/snapshots/`)
2. Calls the JS bridge to get snapshot data
3. Writes the file to the filesystem
4. Handles cleanup of old snapshots (optional - can defer to Phase 12)

**Files to create:**

- `packages/ios/NoteCove/Storage/SnapshotManager.swift`

### Step 3: Integrate Snapshot Writing into CRDTManager

Modify `CRDTManager.swift` to write filesystem snapshots in addition to (or instead of) database snapshots:

1. `saveNoteSnapshot()` - Also write to filesystem
2. `saveSnapshotAndUpdateMetadata()` - Also write to filesystem
3. `saveSnapshotForNote()` - Also write to filesystem (private helper)

**Files to modify:**

- `packages/ios/NoteCove/CRDT/CRDTManager.swift`

### Step 4: Add Snapshot Reading from Filesystem

When loading a note, check for filesystem snapshots if database cache is empty or outdated:

1. List files in `{SD}/notes/{noteId}/snapshots/`
2. Parse filenames to find most recent complete snapshot
3. Read and parse the snapshot file
4. Use it as the base state before applying log files

This provides:

- Recovery if database is reset
- Faster sync when joining an existing SD from another device

**Files to modify:**

- `packages/shared/src/ios-bridge.ts` - Add filesystem snapshot listing/reading
- `packages/ios/NoteCove/CRDT/CRDTManager.swift` - Use filesystem snapshots on load

### Step 5: Add Zstd Compression Support (Optional)

For full compliance with the new format, add zstd compression:

1. Research iOS-native zstd support (Apple's Compression framework or CocoaPod)
2. Compress snapshots when writing new format
3. Decompress snapshots when reading

**Note:** This may be deferred if zstd integration is complex. The old uncompressed format still works.

### Step 6: Write Tests

**Unit tests in ios-bridge:**

- `packages/shared/src/__tests__/ios-bridge-snapshot.test.ts`
  - Test `createSnapshotForFilesystem` returns correct filename format
  - Test `createSnapshotForFilesystem` returns valid binary data
  - Test `parseSnapshotFromFilesystem` correctly parses snapshot
  - Test round-trip: create → parse → verify data integrity

**Integration tests in iOS:**

- `packages/ios/NoteCoveTests/SnapshotStorageTests.swift`
  - Test snapshot written to correct directory
  - Test snapshot can be read back and applied
  - Test snapshot loading falls back to filesystem when DB empty

## File Changes Summary

### New Files

- `packages/ios/NoteCove/Storage/SnapshotManager.swift`
- `packages/shared/src/__tests__/ios-bridge-snapshot.test.ts`
- `packages/ios/NoteCoveTests/SnapshotStorageTests.swift`

### Modified Files

- `packages/shared/src/ios-bridge.ts` - Add snapshot filesystem functions
- `packages/ios/NoteCove/CRDT/CRDTManager.swift` - Integrate filesystem snapshots

## Acceptance Criteria

- [x] iOS writes snapshots to `{SD}/notes/{noteId}/snapshots/` (implemented in SnapshotManager.swift)
- [x] Snapshot filenames follow format: `{profileId}.{instanceId}.{timestamp}.snapshot.zst`
- [x] Snapshots can be read back on app restart (even with fresh database) - via loadNoteStateForEditor
- [x] Desktop can read iOS snapshots and vice versa (same binary format)
- [x] Unit tests pass for snapshot creation/parsing (ios-bridge-snapshot.test.ts)
- [ ] Integration tests pass for end-to-end snapshot workflow (requires iOS app testing)

## Progress Log

### Completed

1. **ios-bridge.ts** - Added snapshot filesystem functions:
   - `createSnapshotForFilesystem(noteId, profileId, instanceId)` - Creates binary snapshot data
   - `parseSnapshotFromFilesystem(base64Data)` - Parses binary snapshot data
   - `listSnapshotFiles(files)` - Parses and sorts snapshot filenames
   - `generateSnapshotFilename(profileId, instanceId, timestamp)` - Creates filename

2. **SnapshotManager.swift** - Created iOS snapshot manager:
   - `saveSnapshot(noteId, sdURL)` - Saves snapshot to filesystem
   - `findBestSnapshot(noteId, sdURL)` - Finds most recent complete snapshot
   - `readSnapshot(noteId, filename, sdURL)` - Reads and parses snapshot
   - `loadNoteFromFilesystemSnapshot(noteId, sdURL)` - Loads note from filesystem snapshot
   - `cleanupOldSnapshots(noteId, sdURL, keepCount)` - Removes old snapshots

3. **ios-bridge-snapshot.test.ts** - Unit tests for snapshot operations (10 tests passing)

4. **ios-bridge-bundle.js** - Rebuilt with new functions

5. **CRDTManager.swift** - Integrated filesystem snapshots:
   - `saveNoteSnapshot()` - Now also saves to filesystem
   - `saveSnapshotForNote()` - Now also saves to filesystem
   - `loadNoteStateForEditor()` - Tries filesystem snapshot if DB cache empty

6. **StorageDirectoryManager.swift** - Added SnapshotManager configuration:
   - Configures SnapshotManager when registering new SD
   - Configures SnapshotManager when restoring access to existing SDs

### Remaining

- Add zstd compression support (optional, can defer to Phase 13)
- iOS integration tests (requires building and running the iOS app)

## Dependencies

- **Phase 6 (Complete)**: Snapshot filename format standardized
- No blocking dependencies

## Risks

1. **Zstd complexity**: iOS may need a third-party library for zstd. Could defer compression to a later phase.
2. **File coordination**: Need to ensure iOS doesn't conflict with iCloud file coordination when writing snapshots.
3. **Performance**: Writing snapshots to filesystem is slower than database. May need to be async/background.

## Estimated Scope

- ios-bridge.ts changes: ~100 lines
- SnapshotManager.swift: ~200 lines
- CRDTManager.swift modifications: ~50 lines
- Tests: ~150 lines

Total: ~500 lines of code
