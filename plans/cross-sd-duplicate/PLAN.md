# Cross-SD Duplicate — Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Summary

Replace cross-SD move functionality with cross-SD duplicate. The "Duplicate" context menu gets a folder picker (showing all SDs) so users can duplicate notes to any folder in any SD. The "Move to..." context menu is restricted to same-SD folders only. Cross-SD drag-drop is removed. The `NoteMoveManager` state machine and all cross-SD move code are deleted. The folder picker dialogs (both move and duplicate) are upgraded from radio buttons to a tree view matching the existing FolderPanel style.

## Decisions (from QUESTIONS-1.md)

| #     | Decision                                                                        |
| ----- | ------------------------------------------------------------------------------- |
| Q1    | "Move to..." restricted to same-SD folders only                                 |
| Q2    | Cross-SD drag-drop removed, same-SD drag-drop kept                              |
| Q3    | Both "Duplicate" (in-place) and "Duplicate to..." (with picker showing all SDs) |
| Q4    | Delete `NoteMoveManager` entirely                                               |
| Q5    | Delete old cross-SD move E2E tests, write new for cross-SD duplicate            |
| Q6    | Duplicates copy all images/attachments with rewritten refs                      |
| Q7    | "Copy of " title prefix for all duplicates                                      |
| Q8    | Add docs on existing website page                                               |
| Q9    | No multi-select for duplicate                                                   |
| Q10   | Preserve useful work from cross-sd-move-fix branch                              |
| Bonus | Replace radio-button folder picker with tree view (both move and duplicate)     |

## Tasks

### Phase A: Remove Cross-SD Move Code

- [x] 🟩 **Step 1: Remove all cross-SD move code (backend + frontend)**
  - [x] 🟩 **Backend removal:**
    - [x] 🟩 Delete `note:moveToSD` IPC handler from `note-edit-handlers.ts`
    - [x] 🟩 Delete `note:checkExistsInSD` IPC handler from `note-query-handlers.ts`
    - [x] 🟩 Delete helper functions: `copyNoteImages`, `copyImageToSD`, `copyNoteMediaToSD`, `copyNoteCRDTFiles`, `copyDirectoryRecursive` from `note-edit-handlers.ts`
    - [x] 🟩 Delete `NoteMoveManager` class (`src/main/note-move-manager.ts`)
    - [x] 🟩 Remove `noteMoveManager` from `HandlerContext` type and all handler context creation
    - [x] 🟩 Remove `NoteMoveManager` initialization and recovery from `src/main/index.ts`
    - [x] 🟩 Remove `moveToSD` and `checkExistsInSD` from preload API (`note-api.ts`) and type defs (`electron.d.ts`)
    - [x] 🟩 Remove recovery API (`getStaleMoves`, `takeOverMove`, `cancelMove`) from preload, diagnostics-handlers, type defs
    - [x] 🟩 Keep `note_moves` table migration (don't break migration ordering) — table becomes orphaned
    - [x] 🟩 Keep `storage_dirs.uuid` column (used for SD identification generally)
  - [x] 🟩 **Frontend removal:**
    - [x] 🟩 In `NotesListPanel.tsx` `handleMoveToFromMenu`: only load folders for the note's current SD (use `folder.list(sdId)` not `folder.listAll()`)
    - [x] 🟩 Remove cross-SD detection logic from `handleConfirmMove`
    - [x] 🟩 Remove conflict dialog state and handlers (`conflictDialogOpen`, `handleConflictResolution`, `pendingMoves`, etc.)
    - [x] 🟩 In `FolderTree.tsx` `handleNoteDrop`: block cross-SD drops (silently reject)
    - [x] 🟩 Delete `CrossSDConflictDialog.tsx` and `CrossSDConfirmDialog.tsx` components
    - [x] 🟩 Remove `CrossSDConfirmDialog` usage from FolderTree
    - [x] 🟩 Clean up unused state variables and imports
    - [x] 🟩 Rewrite `RecoverySettings.tsx` to remove "Stuck Operations" tab (backup-only now)
    - [x] 🟩 Remove recovery from `web-client.ts`, `browser-stub.ts`
  - [x] 🟩 **Test removal:**
    - [x] 🟩 Delete unit tests: `note-move-manager.test.ts`, `note-move-manager-recovery.test.ts`
    - [x] 🟩 Delete cross-SD move E2E tests (5 files)
    - [x] 🟩 Delete fuzz test: `src/__manual__/cross-sd-move-fuzz-test.ts`
    - [x] 🟩 Update `multi-sd-bugs.test.tsx` (removed `moveToSD` mock)
    - [x] 🟩 Remove recovery tests from `web-client.test.ts`, `browser-stub.test.ts`
    - [x] 🟩 Remove `moveToSD` tests from `note-edit-handlers.test.ts`
    - [x] 🟩 Remove `noteMoveManager` from all handler test utils and 11 test files
    - [x] 🟩 Rewrite `RecoverySettings.test.tsx` for backup-only UI (25 tests)
    - [x] 🟩 Remove `MockNoteMoveManager` from `image-handlers.test.ts`
  - [x] 🟩 **Verify:**
    - [x] 🟩 Fix all TypeScript errors from removals (typecheck passes)
    - [x] 🟩 Run targeted tests — 27 suites, 477 tests all pass
    - Note: 8 database test suites fail due to pre-existing `better-sqlite3` native module version mismatch (NODE_MODULE_VERSION 139 vs 141), unrelated to this change
  - [x] 🟩 Update PLAN.md

### Phase B: Tree View Folder Picker Component

- [x] 🟩 **Step 2: Create reusable `FolderPickerDialog` component**
  - [x] 🟩 Write tests for FolderPickerDialog (23 tests: rendering, multi-SD, selection, confirm/cancel, disabled folders, empty state)
  - [x] 🟩 Create `src/renderer/src/components/FolderPickerDialog/FolderPickerDialog.tsx`
  - [x] 🟩 Used simple recursive MUI List instead of `@minoru/react-dnd-treeview` — lighter for read-only picker, same visual result
  - [x] 🟩 Props: `open`, `onClose`, `onConfirm(sdId, folderId)`, `title`, `confirmLabel`, `folders`, `preSelectedSdId`, `preSelectedFolderId`, `disabledFolderIds`
  - [x] 🟩 Multi-SD mode auto-detected from folders array length (>1 shows SD headers)
  - [x] 🟩 Tree renders SD headers, "All Notes (No Folder)", and nested folder hierarchy with expand/collapse
  - [x] 🟩 Selected node highlighted, click to select, disabled folders blocked
  - [x] 🟩 Matches FolderPanel visual style (FolderIcon/FolderOpenIcon, StorageIcon, indentation, ListItemButton)
  - [x] 🟩 Tests pass (23/23)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Replace "Move to..." radio-button dialog with FolderPickerDialog**
  - [x] 🟩 In `NotesListPanel.tsx`: replaced inline move dialog with `<FolderPickerDialog>`
  - [x] 🟩 Removed ~120 lines of radio-button dialog markup
  - [x] 🟩 Removed unused imports: `RadioGroup`, `FormControlLabel`, `Radio`, `FolderIcon`, `buildFolderPath`
  - [x] 🟩 Simplified state: replaced `selectedDestinationFolder`/`selectedDestinationSdId`/`availableFolders` with `moveFolders`/`movePreSelectedSdId`/`movePreSelectedFolderId`
  - [x] 🟩 `handleConfirmMove` now receives `(sdId, folderId)` from FolderPickerDialog callback
  - [x] 🟩 All 79 tests pass (4 suites), typecheck clean
  - [x] 🟩 Update PLAN.md

### Phase C: Cross-SD Duplicate Feature

- [x] 🟩 **Step 4: Extend `note:duplicate` IPC handler to accept target SD and folder**
  - [x] 🟩 Write failing unit tests for cross-SD duplicate (5 tests: different SD/folder, attachments copied to target, sdId attributes rewritten, imageId refs rewritten, null folderId)
  - [x] 🟩 Change `note:duplicate` signature: `(sourceNoteId, targetSdId?, targetFolderId?) => Promise<string>`
  - [x] 🟩 When `targetSdId` differs from source: create separate source/target `MediaStorage`, copy attachments from source SD to target SD
  - [x] 🟩 Added `rewriteSdIdAttributes` helper — traverses `notecoveImage` nodes and updates `sdId` attributes to target SD
  - [x] 🟩 Update preload API (`note-api.ts`) and type defs (`electron.d.ts`) for new signature
  - [x] 🟩 Existing callers (in-place duplicate) pass no extra args — backward compatible (verified: browser-stub and web-client unchanged)
  - [x] 🟩 Tests pass — 16/16 note-edit-handlers, 188/188 broader suite
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Add "Duplicate to..." context menu item and wire to FolderPickerDialog**
  - [x] 🟩 In `NotesListPanel.tsx`: added "Duplicate to..." menu item below existing "Duplicate"
  - [x] 🟩 "Duplicate" remains in-place (no dialog, same as today)
  - [x] 🟩 "Duplicate to..." opens FolderPickerDialog with all SDs via `folder.listAll()`, title "Duplicate Note to Folder", confirmLabel "Duplicate"
  - [x] 🟩 On confirm: calls `window.electronAPI.note.duplicate(noteId, targetSdId, targetFolderId)`
  - [x] 🟩 On success: selects new note if in current SD view; otherwise just closes dialog
  - [x] 🟩 Both items hidden in "Recently Deleted" folder (inside non-deleted branch) and multi-select (`selectedNoteIds.size === 0` guard)
  - [x] 🟩 Typecheck clean, 56 NotesListPanel tests pass
  - [x] 🟩 Update PLAN.md

### Phase D: Testing and Cleanup

- [x] 🟩 **Step 6: Write E2E test for cross-SD duplicate**
  - [x] 🟩 Create `e2e/cross-sd-duplicate.spec.ts`
  - [x] 🟩 Test: create note with image in SD A, duplicate to SD B, verify note appears with working image
  - [x] 🟩 Test: original note unchanged in SD A (note count preserved, content intact)
  - [x] 🟩 Test: "Copy of " prefix on duplicate title
  - [x] 🟩 Added regression unit test for CRDT sdId mismatch bug (Step 4 bugfix)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Archive cross-SD move ADR and update website documentation**
  - [x] 🟩 Mark `ADR/architecture/cross-sd-move-state-machine.md` as superseded (status: `superseded`, superseded_date: 2026-02-03, explanation block)
  - [x] 🟩 Add "Duplicating Notes" section to `website/features/folders-organization.md` (in-place duplicate + "Duplicate to..." with cross-SD explanation)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Final CI and code review**
  - [x] 🟩 Run full CI: format, lint, typecheck, test — all pass (5,425 tests, 279 suites)
  - [x] 🟩 Self-review: 8 findings (3 medium, 5 low/info)
  - [x] 🟩 Fixed medium findings:
    - Added try/catch/finally for CRDT document cleanup on handler error
    - Added early validation that target SD exists before loading CRDT
    - Target SD missing now throws error instead of silently producing broken duplicate
    - Added test: "should throw when target SD does not exist"
  - [x] 🟩 Re-ran CI after fixes: all pass (18/18 note-edit-handlers, typecheck clean)
  - [x] 🟩 Update PLAN.md to 100%

## Deferred Items

(Items moved here only with user approval)

- None

## Design Compliance

### Documents Checked

1. **`ADR/storage/format-design.md`** (authoritative storage tenets)
2. **`ADR/architecture/cross-sd-move-state-machine.md`** (being archived)
3. **`ADR/integration/ipc-protocol.md`** (IPC patterns)

### Findings

| #   | Source            | Check                                                                      | Status    |
| --- | ----------------- | -------------------------------------------------------------------------- | --------- |
| 1   | format-design.md  | Duplicate uses standard sharded directory structure                        | Compliant |
| 2   | format-design.md  | Media references use `notes_{noteId}_{attachmentId}` format                | Compliant |
| 3   | format-design.md  | Attachment files colocated in note directory                               | Compliant |
| 4   | ipc-protocol.md   | `note:duplicate` follows handler pattern (optional params, Promise return) | Compliant |
| 5   | cross-sd-move ADR | Being archived — no compliance needed                                      | N/A       |

### Notes

- `note_moves` table migration preserved (don't break migration ordering)
- `storage_dirs.uuid` column preserved (useful for SD identification beyond moves)
- `recordMoveActivity` in CRDTManager to be checked — may be removable if only used for cross-SD moves
