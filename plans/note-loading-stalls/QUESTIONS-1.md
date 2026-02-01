# Questions & Analysis — Note Loading Stalls

## Root Cause Analysis

### Finding 1: `getDocumentState` dominates bridge time, even with 0 new records

From the debug log, note `8f8efr8v` (41 log files) loads from DB cache successfully, and the vector clock tracking correctly skips ALL records:

```
Loaded note 8f8efr8vct0hg0vka8hszz2vxr from DB cache
Note 8f8efr8vct0hg0vka8hszz2vxr: 0 new records from 41 log files (batch, with tracking)
[NoteLoad] cache=19.9ms, logIO=17.4ms, bridge=945.5ms (41 files), total=983.5ms
```

**0 new records applied, yet bridge takes 945ms.** The bridge time includes both `applyMultipleLogFiles` (which returns 0 quickly) and `getDocumentState` which does:

1. `Y.encodeStateAsUpdate(doc)` — serializes the full Y.Doc (expensive for large docs)
2. `uint8ArrayToBase64()` — base64 encodes the result
3. Debug: `new NoteDoc(noteId, doc)` — unnecessary object creation (`ios-bridge.ts:840`)

This is a **wasted roundtrip**: the cached state was decoded from DB, applied to Y.Doc, then re-encoded identically. When 0 new records are applied, we could return the cached state directly.

Compare: `xar82x0x` (39 files) with 0 new records on second load: bridge=133ms. The 7x difference (133ms vs 935ms) reflects document size — `8f8efr8v` is a much larger document.

### Finding 2: No snapshot saved on note switch (onChange)

In `NoteEditorView.swift`:

```swift
// onChange (note switch) — line 188
.onChange(of: note.id) { _, _ in
    CRDTManager.shared.closeNote(noteId: note.id)  // ← DESTROYS Y.Doc
    NoteEditorBridge.shared.unregisterEditor()
    loadNote(flushFirst: needsFlush)                // ← loads new note
}

// onDisappear (leave editor) — line 198
.onDisappear {
    CRDTManager.shared.saveSnapshotAndUpdateMetadata(...)  // ← saves snapshot
    CRDTManager.shared.closeNote(noteId: note.id)
}
```

When switching between notes, `closeNote` destroys the Y.Doc **before** saving a snapshot. Only `onDisappear` (leaving the editor entirely) saves snapshots. This means:

- Switching notes never updates the DB cache
- For notes with records newer than the cache (e.g., desktop edits), the same records get re-applied on every load
- Even for notes where 0 records are applied, the expensive `getDocumentState` roundtrip happens every time

### Finding 3: `loadNoteState` (used during editing sync) is fully unoptimized

When a currently-edited note gets a sync update from another instance, `syncNote` at `BackgroundSyncService.swift:506-518` calls:

```swift
crdtManager.closeNote(noteId: noteId)
if let stateBase64 = try? crdtManager.loadNoteState(noteId: noteId, sdId: sdId) {
    NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
    crdtManager.closeNote(noteId: noteId)
}
```

`loadNoteState` (`CRDTManager.swift:477-556`) is the **old, unoptimized path**:

- Creates a fresh Y.Doc (no cache, no snapshot)
- Reads each log file **individually on the main thread** (not batch, not background)
- Applies each via `applyLogFile` (not `applyMultipleLogFiles`, no tracking)
- Then calls `getDocumentState` to encode the full state

For a 41-file note, this blocks the main thread for potentially seconds.

### Finding 4: `loadNoteInfo` does synchronous file I/O on main thread

`loadNoteInfo` (`CRDTManager.swift:1271-1405`) is called from `syncNote` during polling ticks. While it uses batch log application, line 1330 does synchronous file I/O:

```swift
let data = try readLogFileData(at: file)  // synchronous, on main thread
```

This runs for every note the polling group checks.

### Finding 5: `pollingGroupTick` runs synchronous JS bridge calls on MainActor every 3 seconds

`BackgroundSyncService.swift:711-781`:

- `getNextPollingBatch()` — synchronous JS bridge call
- `markPolledAndCheckExit()` — TWO synchronous JS bridge calls
- All on `@MainActor` via the timer at line 695-698

These block the main thread during editing.

### Finding 6: Filesystem snapshots lose vector clocks during `loadNoteInfo`

Debug log shows:

```
[SnapshotManager] Loaded note zfjzgbdqdvxrwm6hff6fntx4sj from filesystem snapshot
[CRDTManager] loadNoteInfo(zfjzgbdqdvxrwm6hff6fntx4sj): no snapshot, loading from scratch
```

The snapshot loads but `getVectorClock` returns `{}`, so `loadNoteInfo` falls through to processing ALL log files from scratch. This happens for all notes during incremental sync, negating the benefit of filesystem snapshots entirely for the `loadNoteInfo` path.

---

## Questions

1. **Scope confirmation**: You mentioned two separate issues — slow note loading AND editing stalls. The investigation found they share root causes (unoptimized sync paths, main-thread blocking). Should I treat these as one combined fix, or prioritize one over the other?

treat as one combined fix unless you find conflicting evidence that they don't share a root cause. I still want both fixed though.

2. **`getDocumentState` bypass**: When 0 new records are applied from log files, we could skip the JSContext roundtrip and return the cached state directly (it's identical). This would turn the 935ms bridge time into near-zero for cached notes. Any concerns with this approach?

none at all. That was what I had in mind.

3. **loadNoteState deprecation**: `loadNoteState` is the old unoptimized path, only called from `syncNote` when pushing updates to the editor during background sync. Can I replace it with `loadNoteStateForEditor` (or better: push only the incremental delta rather than the full state)?

pushing incremental deltas seems to be the way to go here I'd think.

4. **Polling group stalls**: The 3-second polling tick does synchronous JS bridge calls on MainActor. Options:
   - (a) Move polling group JS state to Swift (eliminate the JS bridge calls for polling)
   - (b) Run bridge calls on a background queue
   - (c) Accept the stall but reduce its duration
     Which direction do you prefer?

My priorities here are: keeping as much of the code between desktop and ios in common, and reducing stalls. So, B seems to fulfil this.

## That said, how much code are we taking?

## Relevant Design Documents

- `ADR/storage/format-design.md` — Snapshot format, vector clocks, log file structure
- `ADR/storage/yjs-sync-architecture.md` — Sync flow, "apply same update twice is safe"
- `ADR/storage/supplemental.md` — iOS bridge architecture, JSContext ↔ WKWebView dual-doc pattern
- `ADR/storage/startup-sync-strategy.md` — Warm start behavior, incremental sync, polling groups

## Website Documentation

No website documentation changes needed — this is a performance/bug fix.
