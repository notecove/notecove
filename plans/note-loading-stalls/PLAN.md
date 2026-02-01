# Note Loading & Editing Stalls — Implementation Plan

**Overall Progress:** `86%` (Steps 1-6 complete, Step 7 remaining)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Context

Two related symptoms with shared root causes:

1. **Slow note loading**: Notes with many log files (e.g., 41 files) take ~1s to load even when the DB cache is up to date and 0 new records are applied. The time is spent in `getDocumentState` re-encoding the Y.Doc that was just loaded from cache — a wasted roundtrip.

2. **Editing stalls**: While editing, the app stalls for several seconds. Caused by `syncNote` reloading the entire note from scratch on the main thread when a background sync detects changes, and `loadNoteInfo` doing synchronous file I/O on the main thread during polling ticks.

---

## Steps

### Step 1: Bypass `getDocumentState` when cache is current (0 new records)

The highest-impact fix. When `loadNoteStateForEditor` loads from DB cache and `applyMultipleLogFiles` returns 0 new records, return the cached state bytes directly instead of re-encoding via `getDocumentState`.

**Edge case**: The bypass only works for the DB cache path where we have the original bytes in Swift. When loading from a filesystem snapshot (not DB cache) and 0 new records are applied, we still need `getDocumentState` because the filesystem snapshot state went through the JSContext bridge and we don't have the raw bytes.

- [x] 🟩 Write TDD test: verify cached state is returned when 0 new records applied
- [x] 🟩 Pass cached state through to the comparison point in `loadNoteStateForEditor`
- [x] 🟩 When `newRecordsApplied == 0` and cache was used, skip `getDocumentState` and return cached base64
- [x] 🟩 Add `#if DEBUG` instrumentation: split bridge timing into `applyLogs` vs `getState` for cases where getDocumentState IS called
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 2: Save snapshot on note switch (onChange)

Currently `onChange(of: note.id)` calls `closeNote` without saving a snapshot. Only `onDisappear` saves. This means switching notes never updates the DB cache.

**DB only** (not filesystem). The DB snapshot is what `loadNoteStateForEditor` checks first — it's the fast path. Filesystem snapshots serve cross-device durability and are saved on `onDisappear` when leaving the editor entirely. Writing filesystem during a quick note switch would add unnecessary I/O latency.

**Bug fix required**: `note` is `let note: Note` — an immutable value type that SwiftUI replaces when the parent view provides a new note. Inside `onChange(of: note.id)`, `note` has already been updated to the NEW note. So `closeNote(noteId: note.id)` currently closes the wrong note (new instead of old), and the old note's Y.Doc leaks. Fix: use the `oldValue` parameter from `onChange(of: note.id) { oldValue, _ in }` to get the old note's ID for closeNote/saveSnapshot. Get `sdId` from the storage manager (single active SD).

- [x] 🟩 Fix onChange to use `oldValue` for old note ID (pre-existing bug: closes wrong note)
- [x] 🟩 Write TDD test: verify DB snapshot saved while open can be restored
- [x] 🟩 In `onChange`, moved save + close into `loadNote` — runs AFTER flush completes
- [x] 🟩 Ensure flush coordination still works (flush → save snapshot → close → load new note)
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 3: Move `loadNoteInfo` file I/O off main thread

`loadNoteInfo` reads and decompresses all log files synchronously on the main thread. Apply the same pattern used in `loadNoteStateForEditor`: `Task.detached` for file I/O, `MainActor.run` for bridge calls.

- [x] 🟩 Make `loadNoteInfo` async: move file I/O to `Task.detached` using `prepareLogFilesForBridge`
- [x] 🟩 Update callers: `syncNote` (await), `createNewNote` (async), `loadAllNotes` (async)
- [x] 🟩 Fix test compilation: `FeatureParityIntegrationTests` (async test functions + await)
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 4: Fix `syncNote` editor push — eliminate double load

**Depends on Step 3** (Step 3 makes `loadNoteInfo` async; Step 4's callers need the async variant).

When a sync update arrives for the currently-edited note, `syncNote` does `loadNoteInfo` (full load) then `closeNote` + `loadNoteState` (full load AGAIN from scratch). Replace with: use the already-open doc from `loadNoteInfo` to get state, push to editor, then close.

- [x] 🟩 Added `keepOpen` parameter to `loadNoteInfo` + `getDocumentStateForOpenNote` helper
- [x] 🟩 `syncNote`: if note open in editor, keep doc open → get state → push → close once
- [x] 🟩 Removed `loadNoteState` call from `syncNote` (eliminated double load)
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 5: Yield in `pollingGroupTick` between items

The polling tick processes up to 5 items without yielding the main thread. Each item may call `syncNote` which does heavy work. Add `Task.yield()` between items so the main run loop can process UI events.

- [x] 🟩 Add `await Task.yield()` between polling batch items in `pollingGroupTick`
- [x] 🟩 Removed redundant close → loadNoteState → pushUpdate in pollingGroupTick (syncNote handles it now)
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 6: Fix filesystem snapshot vector clock loss

Debug log shows `loadNoteInfo` loads filesystem snapshots successfully but gets empty vector clocks, falling through to processing all log files from scratch. This negates snapshot benefit during background sync.

**Root cause A (vector clock tracking)**: `applyMultipleLogFiles` was called with `withTracking: false` when loading from scratch. Vector clocks never populated → snapshots saved with empty clocks → perpetual from-scratch cycle.

**Root cause B (missing DB cache path)**: `loadNoteInfo` only checked filesystem snapshots, not the DB cache. `loadNoteStateForEditor` saves a DB snapshot with a valid vector clock, but `loadNoteInfo` never reads it — falling through to filesystem snapshot (empty clock) or from-scratch every time.

**Fixes**:

1. Always pass `withTracking: true` to `applyMultipleLogFiles` (prevents empty clocks in new snapshots)
2. Added DB cache lookup to `loadNoteInfo` (DB cache → filesystem snapshot → from-scratch), matching the `loadNoteStateForEditor` pattern
3. Removed verbose `isViewingRecentlyDeleted` logging from NoteListView (called 8+ times per render cycle)

- [x] 🟩 Traced vector clock through full read path (SnapshotManager → parseSnapshotFromFilesystem → loadNoteFromCache → noteVectorClocks)
- [x] 🟩 Identified root cause A: `withTracking` was `cachedVectorClock != nil` — false on first load
- [x] 🟩 Identified root cause B: `loadNoteInfo` never checked DB cache
- [x] 🟩 Write TDD test: verify `applyLogFileWithTracking` populates vector clock from scratch
- [x] 🟩 Fix: always pass `withTracking: true` in `loadNoteInfo`
- [x] 🟩 Fix: add DB cache check to `loadNoteInfo` before filesystem snapshot
- [x] 🟩 Clean up NoteListView computed property logging
- [x] 🟩 Run iOS tests
- [x] 🟩 Update PLAN.md

### Step 7: Final measurement and cleanup

- [ ] 🟥 Build and deploy to device
- [ ] 🟥 Test note loading: compare before/after for heavy notes
- [ ] 🟥 Test editing: verify stalls are eliminated during active editing
- [ ] 🟥 Gate any new instrumentation behind `#if DEBUG`
- [ ] 🟥 Update PLAN.md with final results

---

## Design Compliance

| Document                               | Status        | Notes                                                                                                                                             |
| -------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | **Compliant** | No changes to snapshot format, vector clock structure, or log file format. Sharding unchanged.                                                    |
| `ADR/storage/yjs-sync-architecture.md` | **Compliant** | Step 4 relies on "apply same update twice is safe" for editor push. New clientIDs per session unchanged. Origin markers preserved.                |
| `ADR/storage/supplemental.md`          | **Compliant** | JSContext ↔ WKWebView dual-doc pattern preserved. Fragment name `'content'` unchanged.                                                            |
| `ADR/storage/startup-sync-strategy.md` | **Compliant** | Warm start contract preserved. Polling groups continue to work. Step 5 adds yielding (improves compliance with "yield to main thread" principle). |

## Website Documentation

No website documentation changes needed — performance/bug fix.

## Deferred Items

None.
