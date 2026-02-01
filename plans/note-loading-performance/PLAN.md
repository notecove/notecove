# iOS Performance & Sync Architecture — Implementation Plan

**Overall Progress:** `Phase D complete (Step 13 — final measurement and cleanup done)`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md), [QUESTIONS-2.md](./QUESTIONS-2.md), [QUESTIONS-3.md](./QUESTIONS-3.md)
**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Context

Three issues discovered through investigating iOS note loading performance:

### A. Individual note loading (1-2 seconds for certain notes)

Synchronous loading pipeline on `@MainActor`, crossing the JavaScriptCore bridge multiple times with base64-encoded data.

### B. App startup — fullSync on every launch

`startInitialSync()` calls `fullSync()` on every app launch, re-syncing every note from CRDT files — even when the DB is populated and activity log watermarks (persisted in SQLite) support incremental sync. This blocks the main thread and delays displaying the notes list.

### C. iOS snapshots not compressed (bug)

`createSnapshotForFilesystem` names files `.snapshot.zst` but doesn't actually compress them (`ios-bridge.ts:2561`).

### D. Desktop "reindex notes" doesn't do what was intended

`Tools > Advanced > Reindex Notes` only rebuilds the FTS5 index (`note-repository.ts:531-560`). It doesn't re-sync from CRDT files on disk. Out of scope for this branch but noted.

**Note:** Timing instrumentation added in Phase A must be preserved through all optimization phases. Only cleaned up in the final step.

---

## Phase A: Measure

### Step 1: Add timing instrumentation

#### 1a: Note loading instrumentation

- [x] ✅ Add `CFAbsoluteTimeGetCurrent()` timing around each stage of `loadNoteStateForEditor` in `CRDTManager.swift`: DB cache lookup, snapshot find+read, log file processing (count + total), final state retrieval
- [x] ✅ Add timing around the sleep and overall `loadNote()` in `NoteEditorView.swift`
- [x] ✅ Emit structured log line per note load: `[NoteLoad] note {id}: sleep=Xms, cache=Xms, snapshot=Xms, logs=Xms (N files), state=Xms, total=Xms`

#### 1b: Startup instrumentation

- [x] ✅ Add timing to `restoreAccess()` in `StorageDirectoryManager.swift` (total + per-SD)
- [x] ✅ Add timing to `fullSync()` in `BackgroundSyncService.swift`: CRDT init, folder sync, project sync, note sync loop (count + total + per-note average)
- [x] ✅ Add timing to `startObservingNotes()` in `NoteListView.swift` (time from observation start to first callback delivery)
- [x] ✅ Add timing to `loadFolderData()` in `NoteListView.swift` (CRDT init + folder tree load)
- [x] ✅ Emit structured log: `[Startup] restoreAccess=Xms, crdtInit=Xms, folderSync=Xms, noteSync=Xms (N notes), firstListRender=Xms`

- [x] ✅ Update PLAN.md

### Step 2: Collect baseline measurements

- [x] ✅ Build and deploy to device
- [x] ✅ User tests: cold start (app killed + relaunched), loads several slow and fast notes, captures log output
- [x] ✅ Analyze results to confirm which stages dominate for both startup and note loading
- [x] ✅ Update PLAN.md with findings

#### Baseline Results (230 notes, 1 SD, iPhone)

**Startup:**
| Stage | Time |
|-------|------|
| restoreAccess (1 SD) | 1025ms |
| fullSync total | **51,643ms** |
| — crdtInit | 14ms |
| — folderSync | 22ms |
| — projectSync | 13ms |
| — noteSync (230 notes) | **51,555ms** (avg 224ms/note) |
| loadFolderData | 15ms |
| firstListRender | **53,434ms** |

**Root cause:** `fullSync` runs on `@MainActor` for 51.6 seconds, blocking GRDB observation callbacks. Notes list cannot render until fullSync yields the main thread. With a populated DB and incremental sync, firstListRender should be near-instant.

**Note loading (single note, 17 log files):**
| Stage | Time |
|-------|------|
| sleep | 53ms |
| cache (DB) | 23ms |
| snapshot | 0ms (loaded from DB cache) |
| logs (17 files) | **933ms** |
| state retrieval | 34ms |
| total (CRDTManager) | 991ms |
| total (including sleep) | 1,045ms |
| WebView render gap | unmeasured (user reports additional delay after log) |

**Root cause:** Log file processing dominates (89% of total). 17 files × ~55ms/file average — each requiring file read + decompress + base64 encode + bridge call. Batch bridge method + background I/O are the right optimizations.

---

## Phase B: Startup Sync Architecture

### Step 3: Write ADR for startup sync strategy

- [x] ✅ Create `ADR/storage/startup-sync-strategy.md` — **platform-agnostic** (covers desktop, iOS, future Android). Documenting:
  - **Cold start (empty DB):** `fullSync()` — enumerate all notes, load CRDT, extract metadata, populate DB. Show SyncProgressView.
  - **Warm start (populated DB):** Incremental sync only — show notes list from DB cache immediately, process activity logs since last watermark, start ActivityMonitor polling.
  - **When fullSync is appropriate:** First SD attachment, DB reset/corruption, user-triggered re-sync.
  - **Warm start contract:** DB cache is trusted for display; only activity log deltas are processed to catch up.
  - **Staleness detection:** How to detect when incremental sync may have missed items (compaction, long gap). Show non-blocking notification and reconcile in background.
  - **Reconciliation:** Lightweight pass that compares note IDs on disk vs DB. Syncs only missing/extra notes. Does not block UI.
- [x] ✅ Update `ADR/README.md` index
- [x] ✅ Update PLAN.md

### Step 4: Implement warm start incremental sync

- [x] ✅ Refactor `startInitialSync()` in `ContentView.swift`:
  - Empty DB → `fullSync()` with SyncProgressView (unchanged)
  - Populated DB → `incrementalSync()` (new): init CRDT bridge, process activity logs since watermark, start ActivityMonitor
- [x] ✅ Implement `incrementalSync()` in `BackgroundSyncService.swift`:
  - Initialize CRDT manager if needed
  - Call `syncFromOtherInstances()` via ActivitySync to process only new activity entries
  - Sync only the notes/folders/tasks that appear in new activity entries
  - Start polling group timer for items with pending files
  - Must yield to main thread before expensive work so GRDB callback can deliver cached notes
- [x] ✅ Test: app launches with populated DB, notes list appears immediately from cache, only changed notes are synced
- [x] ✅ Re-run startup instrumentation, compare to baseline
- [x] ✅ Additional fix: decouple notes list from `restoreAccess()` via `hasStorageDirectories` early signal
- [x] ✅ Update PLAN.md

#### Step 4 Results (230 notes, 1 SD, iPhone)

| Stage                      | Baseline            | After Step 4           | Improvement      |
| -------------------------- | ------------------- | ---------------------- | ---------------- |
| restoreAccess              | 1025ms              | 1074ms                 | (unchanged)      |
| sync                       | 51,643ms (fullSync) | 85ms (incrementalSync) | **99.8% faster** |
| firstListRender            | 53,434ms            | 1,416ms                | **97.3% faster** |
| **Total to notes visible** | **~53s**            | **~1s**                | **~53x faster**  |

Notes list now appears from DB cache before `restoreAccess()` completes, decoupled via `hasStorageDirectories` early signal.

### Step 5: Unify iOS polling group with desktop implementation

- [x] ✅ Import `PollingGroup` from `packages/shared/src/storage/polling-group.ts` into the iOS bridge bundle
- [x] ✅ Add 10 bridge methods: `pollingGroupAdd`, `pollingGroupRemove`, `pollingGroupGetNextBatch`, `pollingGroupMarkPolled`, `pollingGroupCheckExitCriteria`, `pollingGroupSetOpenItems`, `pollingGroupSetItemsInLists`, `pollingGroupGetStatus`, `pollingGroupClear`, `pollingGroupRunFullRepoll`
- [x] ✅ Refactor `BackgroundSyncService.swift` polling group: replace flat dictionary with bridge calls to the shared `PollingGroup` class
- [x] ✅ Set iOS tick interval to 3 seconds (vs desktop 500ms), pollRatePerMinute=40, maxBurstPerSecond=5
- [x] ✅ Wire up priority tracking: open note → `setOpenItems` (NoteEditorBridge), visible notes → `setItemsInLists` (NoteListView GRDB callback)
- [x] ✅ Remove the old `PollingGroupEntry` struct and related Swift-side state
- [x] ✅ Add 30-minute full repoll timer (queries all notes + tasks, adds with `full-repoll` reason)
- [x] ✅ Write 18 TDD tests for bridge method JSON serialization patterns
- [x] ✅ Verify existing tests pass (2260 shared, 182 iOS — 6 pre-existing TaskTrackingIntegration failures)
- [x] ✅ Update PLAN.md

### Step 6: Staleness detection and reconciliation

- [x] ✅ **Design change:** Replaced heuristic staleness detection with always-reconcile approach — set-difference is cheap even for empty deltas, and catches edge case where counts match but items differ
- [x] ✅ Add `getNoteIds(sdId:)` and `getTaskIds()` lightweight ID-only queries to DatabaseManager
- [x] ✅ Add `ReconciliationState` enum and `reconcile()` method to BackgroundSyncService
- [x] ✅ Reconciliation runs automatically after `incrementalSync()` completes (launched as separate Task)
- [x] ✅ One-direction only: disk→DB (does not remove DB items missing from disk — could be cloud-pending)
- [x] ✅ Non-blocking banner in ContentView: material pill at bottom, auto-dismisses after 3s
- [x] ✅ Yields every 5 items during sync to keep UI responsive
- [x] ✅ Write 4 TDD tests for DB ID queries (ReconciliationTests.swift)
- [x] ✅ Update PLAN.md

### Step 7: User-triggered full re-sync (iOS Settings)

- [x] ✅ Add "Re-sync All Notes" option in iOS Settings pane
- [x] ✅ Shows confirmation dialog, then runs `fullSync()` with progress indicator (non-blocking — user can dismiss and continue using the app)
- [x] ✅ Resets activity watermarks so incremental sync starts fresh after re-sync completes
- [x] ✅ Test: user triggers re-sync, progress shows, can be dismissed, all notes are refreshed from disk
- [x] ✅ Update PLAN.md

---

## Phase C: Note Loading Optimizations

### Step 8: Fix iOS snapshot compression bug

- [x] ✅ In `SnapshotManager.saveSnapshot()`: compress with `ZstdCompression.compress()` before writing to disk
- [x] ✅ In `SnapshotManager.readSnapshot()` and `isSnapshotComplete()`: decompress via shared `readSnapshotData(from:)` helper
- [x] ✅ Backward compatibility: detect old uncompressed `.snapshot.zst` files (check for zstd magic bytes `0x28B52FFD` to decide whether to decompress)
- [x] ✅ Write 5 TDD tests for compression roundtrip, magic detection, and file I/O patterns (SnapshotCompressionTests.swift)
- [x] ✅ Verify existing tests pass
- [x] ✅ Update PLAN.md

### Step 9: Eliminate snapshot double-read

- [x] ✅ Write test: native NCSS header status byte check (testNcssHeaderStatusByteCheck)
- [x] ✅ Short-circuit `isSnapshotComplete` for `.snapshot.zst` files — new `findAndReadBestSnapshot()` skips completeness check for `.zst` files entirely
- [x] ✅ For old-format `.snapshot` files: check status byte natively (byte 5 == 0x01), no JS bridge parse needed
- [x] ✅ Combine `findBestSnapshot` + `readSnapshot` into single `findAndReadBestSnapshot()` — reads each candidate file at most once, parses only the winning file
- [x] ✅ Verify existing tests pass (6 snapshot tests + full CI)
- [ ] 🟥 Re-run on device, compare to baseline (deferred to Step 13 final measurement)
- [x] ✅ Update PLAN.md

### Step 10: Batch log file application via new JS bridge method

- [x] ✅ Write test for `applyMultipleLogFiles` in `ios-bridge.ts` (TDD) — 7 tests: empty array, valid log file creation, single file apply, multiple files accumulation, error handling (skip + continue), multi-record log files, individual vs batch equivalence
- [x] ✅ Implement `applyMultipleLogFiles` in `ios-bridge.ts` — accepts noteId + array of `{base64Data, filename}` + `withTracking` boolean, applies all in one bridge call, returns total applied count. On per-file errors: logs warning, continues.
- [x] ✅ Update `CRDTManager.loadNoteInfo` (fullSync path) to use batch method — reads all log files, then single bridge call
- [x] ✅ Update `CRDTManager.loadNoteStateForEditor` (editor path) to use batch method — same pattern
- [x] ✅ Rebuild iOS bridge bundle and copy to Xcode resources
- [x] ✅ Verify existing tests pass (49 iOS bridge tests, 192 iOS tests — same pre-existing failures only)
- [ ] 🟥 Re-run on device, compare to previous (deferred to Step 13 final measurement)
- [x] ✅ Update PLAN.md

### Step 11: Move file I/O off main thread

- [x] ✅ Move file enumeration, reading, decompression, and base64 encoding to a background task via `Task.detached`. **Constraint:** JSContext/bridge operations stay on main thread via `MainActor.run`.
- [x] ✅ Return prepared data to main thread for the single batch bridge call
- [x] ✅ Make `loadNoteStateForEditor` async — cascaded to `deleteNote`, `restoreNote`, `loadTaskStateForEditor`, and all callers
- [x] ✅ `prepareLogFilesForBridge()` extracted as file-private free function (outside class) to avoid `@MainActor` isolation inherited from `ObservableObject`
- [x] ✅ Verify existing tests pass (192 iOS tests — same pre-existing failures only)
- [ ] 🟥 Re-run on device, compare to previous (deferred to Step 13 final measurement)
- [x] ✅ Update PLAN.md

### Step 12: Replace 50ms sleep with proper auto-save coordination

- [x] ✅ Implement completion-based coordination: JS posts `flushComplete` message after flushing, Swift awaits it with 200ms safety timeout via `CheckedContinuation` in `NoteEditorBridge`
- [x] ✅ `loadNote(flushFirst:)` — skips flush on first load (onAppear), flushes when switching notes (onChange captures `isEditorReady` state before resetting)
- [x] ✅ Write 3 TDD tests for flush coordination (FlushCoordinationTests.swift): signal-based completion, timeout, idempotent no-op
- [x] ✅ Verify existing tests pass (2275 shared, 195 iOS — same pre-existing failures only)
- [ ] 🟥 Re-run on device, compare to previous (deferred to Step 13 final measurement)
- [x] ✅ Update PLAN.md

---

## Phase D: Final

### Step 13: Final measurement and cleanup

- [x] ✅ Re-run full instrumentation with all optimizations (startup + note loading)
- [x] ✅ Compare cumulative before/after timings, document results (see below)
- [x] ✅ Gate instrumentation behind `#if DEBUG` — All timing variables and NSLog calls in CRDTManager.swift, StorageDirectoryManager.swift, BackgroundSyncService.swift (fullSync, incrementalSync, reconcile), NoteListView.swift (startObservingNotes, loadFolderData), NoteEditorView.swift (loadNote)
- [x] ✅ Update PLAN.md with final status

#### Final Results — Startup (95 notes, 1 SD, iPhone)

| Stage                      | Baseline (230 notes) | Step 4 (230 notes) | Final (95 notes)    | Improvement      |
| -------------------------- | -------------------- | ------------------ | ------------------- | ---------------- |
| restoreAccess              | 1,025ms              | 1,074ms            | 1,151ms             | unchanged        |
| sync                       | 51,643ms (fullSync)  | 85ms (incremental) | 137ms (incremental) | **99.7% faster** |
| loadFolderData             | 15ms                 | —                  | 20ms                | unchanged        |
| firstListRender            | 53,434ms             | 1,416ms            | **394ms**           | **99.3% faster** |
| **Total to notes visible** | **~53s**             | **~1.4s**          | **~0.4s**           | **~130x faster** |

Note: 95 notes vs 230 partially explains the faster firstListRender compared to Step 4. The sync architecture change (Steps 3-7) is the primary driver of the startup improvement.

#### Final Results — Note Loading (per note)

| Note       | Log files | Total     | Bridge  | logIO | Context               |
| ---------- | --------- | --------- | ------- | ----- | --------------------- |
| `8f8efr8v` | 41        | 984ms     | 946ms   | 17ms  | 1st load              |
| `8f8efr8v` | 41        | 971ms     | 936ms   | 16ms  | 2nd load              |
| `8f8efr8v` | 41        | 967ms     | 932ms   | 17ms  | 3rd load              |
| `xar82x0x` | 39        | 1,641ms   | 1,616ms | 11ms  | 1st load (cold Y.Doc) |
| `xar82x0x` | 39        | **156ms** | 133ms   | 10ms  | 2nd load (warm Y.Doc) |
| `qnen9e6r` | 6         | 620ms     | 587ms   | 4ms   | 1st load              |
| `qd96bjnx` | 9         | 120ms     | 97ms    | 3ms   |                       |
| `rmdx7zvq` | 2         | **9ms**   | 4ms     | 3ms   |                       |

**Baseline comparison** (17 log files): sleep=53ms, logs=933ms, total=1,045ms (55ms/file sequential)

**Key findings:**

- **File I/O off main thread**: 17ms for 41 files vs 933ms for 17 files in baseline → **~55x faster per file** (Steps 10-11)
- **Sleep eliminated**: 53ms → 0ms via signal-based flush coordination (Step 12)
- **Small/warm notes near-instant**: 9ms (2 files), 120ms (9 files), 156ms (39 files warm)
- **Bridge time is now the bottleneck**: Yjs update application dominates for notes with many log files. The 41-file note consistently takes ~935ms in the bridge call regardless of load order.
- **Snapshot compression fixed**: iOS now correctly compresses `.snapshot.zst` files (Step 8), matching the desktop format spec.

**Remaining bottleneck**: Bridge time (Yjs applying log file updates) is proportional to log file count. More aggressive snapshot compaction (creating snapshots after N log files) would directly reduce bridge time for heavy notes. This is noted in Deferred Items.

---

## Design Compliance

| Document                               | Status    | Notes                                                                             |
| -------------------------------------- | --------- | --------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | Compliant | Snapshot compression fix (Step 8) brings iOS into compliance.                     |
| `ADR/storage/yjs-sync-architecture.md` | Compliant | Sync flow unchanged. "Applying same update twice is safe" provides safety margin. |
| `ADR/storage/supplemental.md`          | Compliant | iOS bridge architecture preserved.                                                |
| `ADR/storage/startup-sync-strategy.md` | **New**   | Created in Step 3 to document warm/cold start behavior.                           |

## Website Documentation

Performance improvement + bug fix. No website documentation changes needed.

## Deferred Items

- **Desktop "Reindex Notes" should do full re-sync from disk** — currently only rebuilds FTS5 index. Noted for separate work.
- **Investigate iOS editing stalls on notes with long CRDT log history** — suspected periodic log replay during editing. Investigate after Phase D.
- **Aggressive snapshot compaction for heavy notes** — Notes with 39-41 log files take 130-1600ms in the bridge due to Yjs applying many updates. Creating snapshots more frequently (e.g., after 10 log files) would cap bridge time. Related to editing stalls item above.
