# Phase 1 — Bug Fixes

**Progress:** `100%`

Each bug fix follows TDD: write failing test first, then fix.

## BUG-1: FolderStorageManager offset calculation

**File:** `packages/shared/src/storage/folder-storage-manager.ts:301`
**Bug:** Uses `record.offset + record.data.length + 20` instead of `record.offset + record.bytesRead`

- [x] 🟩 Write test: verify offset tracking uses `record.bytesRead` (round-trip consistency test + offset correctness test)
- [x] 🟩 Fix: change `record.data.length + 20` → `record.bytesRead` on line 301
- [x] 🟩 Verify test passes
- [x] 🟩 Update plan docs

## BUG-2: FolderStorageManager swallows truncation errors

**File:** `packages/shared/src/storage/folder-storage-manager.ts:303-308`
**Bug:** Catches and warns on truncation errors instead of rethrowing for ActivitySync retry

- [x] 🟩 Write test: verify truncation errors are rethrown (not swallowed)
- [x] 🟩 Fix: add truncation detection and rethrow, matching the pattern in note-storage-manager
- [x] 🟩 Verify test passes
- [x] 🟩 Update plan docs

## BUG-3: `KNOWN_ITEM_TYPES` missing `'virtual-folder'`

**File:** `packages/shared/src/storage/activity-logger.ts:50`
**Bug:** `compactActivityLogContent()` misidentifies `virtual-folder` entries as old-format

- [x] 🟩 Write test: compact activity log with `virtual-folder` entries, verify correct dedup key
- [x] 🟩 Fix: add `'virtual-folder'` to `KNOWN_ITEM_TYPES` Set
- [x] 🟩 Verify test passes
- [x] 🟩 Update plan docs

## BUG-4: `loadNoteFromCache` ref counting

**File:** `packages/shared/src/ios-bridge/note-operations.ts:539-575`
**Bug:** `loadNoteFromCache` creates note in `openNotes` but never sets `noteRefCounts`

- [x] 🟩 Write test: `loadNoteFromCache` then `createNote` then `closeNote` — doc should still be open
- [x] 🟩 Fix: add `noteRefCounts.set(noteId, 1)` when creating note in `loadNoteFromCache`, increment if already open
- [x] 🟩 Verify test passes
- [x] 🟩 Update plan docs

## BUG-5: Broadcast consolidation

**File:** `packages/desktop/src/main/ipc/handlers/index.ts:196-207` + ~50 direct broadcast sites
**Bug:** `BrowserWindow.getAllWindows()` can return windows being destroyed; `webContents.send()` on destroyed window throws

### Step 1: Create `safeBroadcast` utility

- [x] 🟩 Created `packages/desktop/src/main/safe-broadcast.ts` with `safeBroadcast(channel, ...args)` that filters `isDestroyed()` windows

### Step 2: Fix centralized broadcast methods

- [x] 🟩 Refactored `broadcastToAll` in `ipc/handlers/index.ts` to use `safeBroadcast`
- [x] 🟩 Refactored `IPCEvents` class in `ipc/events.ts` to use `safeBroadcast`

### Step 3: Consolidate direct broadcast sites

- [x] 🟩 Refactored `sd-watcher-callbacks.ts` — 28 broadcast patterns replaced
- [x] 🟩 Refactored `sd-watcher-manager.ts` — 14 broadcast patterns replaced
- [x] 🟩 Refactored `index.ts` — 5 broadcast patterns replaced
- [x] 🟩 Refactored `note-discovery.ts` — 2 broadcast patterns replaced
- [x] 🟩 Refactored `note-edit-handlers.ts` — 1 broadcast pattern replaced
- [x] 🟩 Grep for and update all test mocks for changed broadcast modules (events.test.ts mock windows updated)
- [x] 🟩 Update plan docs

**Note:** `menu.ts` and `cli-server/cli-server.ts` did not have direct broadcast patterns. ADR lint rule skipped since remaining `BrowserWindow.getAllWindows()` usages are `.length` checks (not broadcasts).

## BUG-6: Misleading test name

**File:** `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts:687`
**Bug:** Test name says "only write to disk once" but asserts `toHaveBeenCalledTimes(2)`

- [x] 🟩 Fix: renamed test to "should write to disk twice when applyUpdate is called (content + metadata)"
- [x] 🟩 Update plan docs

## MED-13: Remove debug logging from NoteStorageManager

**File:** `packages/shared/src/storage/note-storage-manager.ts`
**Issue:** `console.trace` at line 225, ~15 debug `console.log` lines in applyLogRecords (lines 325-402)

- [x] 🟩 Removed `console.trace` call from `saveDbSnapshot`
- [x] 🟩 Removed ~15 debug `console.log` in `applyLogRecords`
- [x] 🟩 Removed `console.log` from `initializeSequenceFromVectorClock`
- [x] 🟩 Kept `console.warn` for truncation and error cases (these are useful)
- [x] 🟩 Run tests to verify nothing depends on log output — all pass
- [x] 🟩 Update plan docs
