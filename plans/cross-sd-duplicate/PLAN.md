# Cross-SD Duplicate — Implementation Plan

**Overall Progress:** `12%`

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

- [ ] 🟥 **Step 2: Create reusable `FolderPickerDialog` component**
  - [ ] 🟥 Write tests for FolderPickerDialog (renders tree, selection works, pre-selects current folder)
  - [ ] 🟥 Create `src/renderer/src/components/FolderPickerDialog/FolderPickerDialog.tsx`
  - [ ] 🟥 Use `@minoru/react-dnd-treeview` with read-only mode (no drag-drop)
  - [ ] 🟥 Props: `open`, `onClose`, `onConfirm(sdId, folderId)`, `title`, `confirmLabel`, `folders` (from `folder.listAll()` or `folder.list()`), `preSelectedSdId`, `preSelectedFolderId`, `mode: 'singleSd' | 'allSds'`
  - [ ] 🟥 Tree renders SD headers, "All Notes (No Folder)", and nested folder hierarchy
  - [ ] 🟥 Selected node highlighted, click to select
  - [ ] 🟥 Match FolderPanel visual style (icons, indentation, typography)
  - [ ] 🟥 Tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 3: Replace "Move to..." radio-button dialog with FolderPickerDialog**
  - [ ] 🟥 In `NotesListPanel.tsx`: replace inline move dialog with `<FolderPickerDialog mode="singleSd" ...>`
  - [ ] 🟥 Remove old radio-button dialog markup (~120 lines)
  - [ ] 🟥 Verify move-to-folder still works via manual test or existing E2E
  - [ ] 🟥 Update PLAN.md

### Phase C: Cross-SD Duplicate Feature

- [ ] 🟥 **Step 4: Extend `note:duplicate` IPC handler to accept target SD and folder**
  - [ ] 🟥 Write failing unit tests for cross-SD duplicate (new SD, new folder, attachments copied, image `sdId` attributes rewritten)
  - [ ] 🟥 Change `note:duplicate` signature: `(sourceNoteId, targetSdId?, targetFolderId?) => Promise<string>`
  - [ ] 🟥 When `targetSdId` differs from source: create `MediaStorage` for target SD, copy attachments there
  - [ ] 🟥 Rewrite `sdId` attribute on `notecoveImage` nodes in the duplicate's CRDT content to point to target SD
  - [ ] 🟥 Update preload API and type defs for new signature
  - [ ] 🟥 Existing callers (in-place duplicate) pass no extra args — backward compatible
  - [ ] 🟥 Tests pass
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 5: Add "Duplicate to..." context menu item and wire to FolderPickerDialog**
  - [ ] 🟥 In `NotesListPanel.tsx`: add "Duplicate to..." menu item below existing "Duplicate"
  - [ ] 🟥 "Duplicate" remains in-place (no dialog, same as today)
  - [ ] 🟥 "Duplicate to..." opens `<FolderPickerDialog mode="allSds" title="Duplicate Note to Folder" confirmLabel="Duplicate" ...>`
  - [ ] 🟥 On confirm: call `window.electronAPI.note.duplicate(noteId, targetSdId, targetFolderId)`
  - [ ] 🟥 On success: select the new note if it's in the current SD/folder view, otherwise show toast
  - [ ] 🟥 Both items hidden in "Recently Deleted" folder and multi-select
  - [ ] 🟥 Update PLAN.md

### Phase D: Testing and Cleanup

- [ ] 🟥 **Step 6: Write E2E test for cross-SD duplicate**
  - [ ] 🟥 Create `e2e/cross-sd-duplicate.spec.ts`
  - [ ] 🟥 Test: create note with image in SD A, duplicate to SD B folder, verify note appears with working image
  - [ ] 🟥 Test: original note unchanged in SD A
  - [ ] 🟥 Test: "Copy of " prefix on duplicate
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 7: Archive cross-SD move ADR and update website documentation**
  - [ ] 🟥 Mark `ADR/architecture/cross-sd-move-state-machine.md` as superseded (change status to `superseded`, add note about replacement with cross-SD duplicate)
  - [ ] 🟥 Add cross-SD duplicate info to appropriate feature page (likely `folders-organization.md`)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 8: Final CI and code review**
  - [ ] 🟥 Run full CI (format, lint, typecheck, test)
  - [ ] 🟥 Self-review all changes
  - [ ] 🟥 Report findings
  - [ ] 🟥 Update PLAN.md to 100%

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
