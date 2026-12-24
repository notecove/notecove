# Incremental CRDT Sync Pattern

**Status**: Accepted
**Date**: 2026-01-30
**Affects**: Desktop (main process), iOS, future Android port

## Context

When syncing changes from other instances, the system needs to merge CRDT updates from disk into in-memory documents. The initial implementation used a "full reload" approach that was wasteful:

**Desktop Original Approach** (`reloadNote()`):

1. Load entire note from storage (all CRDT logs)
2. Destroy the existing in-memory Y.Doc
3. Create a new Y.Doc with the loaded state
4. Re-register all observers and event listeners
5. Broadcast the full document state to renderer

**iOS Original Approach** (`loadNoteInfo()`):

1. Always process ALL CRDT log files from scratch
2. Never used DB cache or filesystem snapshots
3. Caused multi-second stalls for notes with thousands of operations

**Problems**:

- **Performance**: Notes with large CRDT logs (thousands of operations) took seconds to reload
- **Resource waste**: Destroyed and recreated objects unnecessarily
- **Architecture**: Violated CRDT design principles (incremental updates)
- **User experience**: Caused visible UI stalls and flickering

**Root Cause Analysis**:

From production logs (`notecove.log`):

```
[NoteStorageManager] Applied 12711 records from 8e0qnn5ry639jqxcbtw2e1020q...crdtlog
```

This appeared 17 times for a single note during one session. The note had 520KB of CRDT logs being reprocessed on every sync, with zero DB cache being built because:

1. `reloadNote()` didn't save snapshots after loading
2. `loadNoteInfo()` bypassed the caching infrastructure entirely
3. Without cache, next sync would reload from scratch again

## Decision

**Use incremental CRDT updates instead of full reloads**.

The CRDT synchronization protocol is designed for incremental updates. Y.js provides state vectors that efficiently compute the minimal update needed to bring one document to the same state as another.

### Desktop Implementation

**New Method**: `CRDTManager.syncFromOtherInstances(noteId, sdId)`

```typescript
async syncFromOtherInstances(noteId: string, sdId?: string): Promise<void> {
  const state = this.documents.get(noteId);
  if (!state) return; // Note not loaded, nothing to do

  // Get our current state vector (shows what we already have)
  const currentDoc = state.snapshot.getDoc();
  const currentStateVector = Y.encodeStateVector(currentDoc);

  // Load from storage - uses vector clock to read only new log files
  const loadResult = await this.storageManager.loadNote(noteSdId, noteId);

  // Compute ONLY the incremental changes
  const incrementalUpdate = Y.encodeStateAsUpdate(
    loadResult.doc,
    currentStateVector
  );

  loadResult.doc.destroy(); // Clean up temp doc

  if (incrementalUpdate.length > 0) {
    // Apply incremental update to existing doc (doesn't destroy it)
    Y.applyUpdate(currentDoc, incrementalUpdate, 'sync');

    // Broadcast only the incremental update
    this.broadcastUpdate(noteId, incrementalUpdate);
  }

  // Update vector clock to match storage
  state.snapshot.vectorClock = { ...loadResult.vectorClock };

  // Save DB snapshot with updated state
  const { state: snapshotState, vectorClock } =
    await state.snapshot.getSnapshot();
  await this.storageManager.saveNoteSnapshot(
    noteSdId,
    noteId,
    snapshotState,
    vectorClock
  );
}
```

**Key Properties**:

- ✅ No document destruction/recreation
- ✅ No observer re-registration
- ✅ Only applies new updates (uses Y.js state vectors)
- ✅ Saves DB snapshot for fast future loads
- ✅ Broadcasts incremental updates (smaller payload)

### iOS Implementation

**Fixed Approach**: Use the cached loading path instead of manual log processing

```swift
func loadNoteInfo(noteId: String, sdURL: URL, sdId: String,
                  saveSnapshot: Bool) throws -> NoteInfo {
    // CRITICAL: Use loadNoteState() which implements full caching:
    // 1. Try DB cache first
    // 2. Fall back to filesystem snapshot
    // 3. Only apply new CRDT logs (not already in cache)
    _ = try loadNoteState(noteId: noteId, sdId: sdId)

    // Extract metadata from now-loaded note
    let result = bridge.invokeMethod("extractNoteMetadata",
                                     withArguments: [noteId])
    // ... metadata extraction
}
```

**Key Properties**:

- ✅ Uses `loadNoteState()` which has 3-tier caching (DB → snapshot → incremental logs)
- ✅ DB cache loaded via bridge's `loadNoteFromCache()`
- ✅ Filesystem snapshots loaded when no DB cache
- ✅ Only new CRDT logs applied (based on vector clock)
- ✅ Saves both DB cache and filesystem snapshot after sync

### Shared Infrastructure

Both platforms now use the shared storage layer (`packages/shared/src/storage/note-storage-manager.ts`) which implements the three-tier caching strategy:

1. **DB Cache** (fastest): Deserialized Y.Doc state in SQLite
   - Loaded via `loadNoteFromCache()`
   - Updated via `saveNoteSnapshot()`

2. **Filesystem Snapshot** (fast): Compressed CRDT state on disk
   - Format: `{profileId}.{instanceId}.{timestamp}.snapshot.zst`
   - Contains full Y.Doc state + vector clock
   - Enables cross-device sync via iCloud/Google Drive

3. **Incremental CRDT Logs** (fallback): Only apply logs newer than cache
   - Uses vector clock to skip already-seen records
   - Format: `{profileId}.{instanceId}.{timestamp}.crdtlog`

## Consequences

### Performance Improvements

**Before** (full reload):

- Note with 12,711 CRDT records: reprocessed 17 times in one session
- Each reload: ~520KB of logs processed from scratch
- Multi-second stalls on iOS when opening notes

**After** (incremental sync):

- First load: Uses DB cache or snapshot (fast)
- Subsequent syncs: Only apply new updates (typically <1KB)
- No document destruction/recreation overhead
- No multi-second stalls

### Code Maintenance

**Benefits**:

- ✅ Both platforms share the same caching logic (via bridge on iOS)
- ✅ Fix bugs once in shared code instead of twice
- ✅ Easier to maintain consistency across platforms
- ✅ Future Android port can reuse the same approach

**Considerations**:

- Desktop: `reloadNote()` still exists for backward compatibility but is no longer called during normal sync
- iOS: Snapshot sharding bug was discovered and fixed during this work (was using two-character prefixes instead of single-character)

### Testing

Comprehensive test coverage added for desktop implementation:

```typescript
describe('syncFromOtherInstances', () => {
  it('should read only new CRDT log files based on vector clock');
  it('should apply updates incrementally without destroying the doc');
  it('should save DB snapshot after sync');
  it('should do nothing if no new updates');
  it('should broadcast incremental updates to renderer');
  it('should handle multiple instances with different sequences');
});
```

All tests pass ✅

### Migration Path

**Desktop**:

- `reloadNote()` → `syncFromOtherInstances()` (3 call sites in `sd-watcher-callbacks.ts`)
- Old method still exists for potential future use cases
- ActivitySync callbacks updated to use new method

**iOS**:

- `loadNoteInfo()` now calls `loadNoteState()` internally
- No breaking changes to API surface
- Snapshot sharding fixed to match ADR spec

**Future Android**:

- Should follow the same pattern as iOS
- Use shared storage layer via JNI bridge
- Implement 3-tier caching (DB → snapshot → incremental logs)
- Reference this ADR for architecture

## Implementation Files

### Desktop

- **Core Logic**: `packages/desktop/src/main/crdt/crdt-manager.ts` (`syncFromOtherInstances()`)
- **Callbacks**: `packages/desktop/src/main/sd-watcher-callbacks.ts` (3 call sites)
- **Tests**: `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts`

### iOS

- **Note Loading**: `packages/ios/NoteCove/CRDT/CRDTManager.swift` (`loadNoteInfo()`)
- **Snapshot Manager**: `packages/ios/NoteCove/Storage/SnapshotManager.swift` (fixed sharding)

### Shared

- **Storage Layer**: `packages/shared/src/storage/note-storage-manager.ts` (caching logic)
- **iOS Bridge**: `packages/shared/src/ios-bridge.ts` (cache loading methods)
- **Sharding Utilities**: `packages/shared/src/utils/sharding.ts` (path generation)

## Related ADRs

- **Storage Format**: `ADR/storage/format-design.md` (directory sharding specification updated)
- **Storage Tenets**: `ADR/storage/Storage_Implementation_Tenets.md` (tenet #4: activity log primacy)
- **Y.js Sync**: `ADR/storage/yjs-sync-architecture.md` (CRDT sync fundamentals)

## Log File Ordering and Cache Validation (issue #12)

The vector clock records, per instance, `{sequence, offset, file}`. When a cache-assisted load decides which log files it may skip, it must **not** compare file names lexically: names are `{profileId}.{instanceId}.{timestamp}.crdtlog`, so the same instance id under two profile ids (a copied or restored profile) makes a newer file sort _below_ the cached one, and it would be skipped on every cache-assisted load while a full disk load shows the right content.

- Order files by the timestamp parsed from the name, with the file name as a tiebreak (`isLogFileCoveredByClock` in `storage/log-file-order.ts`). A name that cannot be parsed is never skipped.
- A cached clock is validated against the files before use (stat only): an offset beyond the end of an uncompressed log means the cache disagrees with disk, so fall back to a full disk load and let the load re-save a healed snapshot. No DB migration is needed; existing damage self-heals.
- The same rule applies to the iOS bridge JS copies and crash recovery. Keep them in step with the shared implementation.

## References

- Y.js State Vectors: https://docs.yjs.dev/api/document-updates#syncing-clients
- Y.js encodeStateAsUpdate: https://docs.yjs.dev/api/document-updates#y.encodestateasonupdate
- CRDT Merge Semantics: Strong eventual consistency via commutative operations

## Audit Checklist for Future Ports

When implementing on a new platform (e.g., Android), verify:

- [ ] Uses 3-tier caching strategy (DB → snapshot → incremental logs)
- [ ] Applies only incremental updates (no full document recreation)
- [ ] Saves cache after sync to avoid reprocessing
- [ ] Uses single-character sharding (not multi-character prefixes)
- [ ] Snapshot paths match CRDT log paths (same sharding)
- [ ] Shares storage layer logic via bridge (don't reimplement)
- [ ] Test with notes containing thousands of CRDT operations
- [ ] Verify no multi-second stalls during sync
- [ ] Check that DB cache is being populated and used
- [ ] Confirm vector clocks prevent reprocessing of old records
