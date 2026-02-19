# Feature: Folder Path in Task Cards

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Summary

Add folder path display to task cards in both the NotesListPanel list view and KanbanBoard view, matching the existing pattern used for notes in `DraggableNoteItem`.

## Tasks

- [x] 🟩 **Step 1: Add `folderPath` prop to TaskCard component**
  - [x] 🟩 Write tests: TaskCard renders folder path when provided, hides when null
  - [x] 🟩 Add optional `folderPath?: string | null` to `TaskCardData` interface
  - [x] 🟩 Render folder path in TaskCard (folder icon + text, between title and footer) — matching DraggableNoteItem style
  - [x] 🟩 Verify tests pass (26/26)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Pass folder path to task cards in NotesListPanel**
  - [x] 🟩 Write test: tasks in NotesListPanel show folder path (+ root folder no-path test)
  - [x] 🟩 In NotesListPanel, compute `folderPath` for each task using existing `getNoteFolderPath` helper (same one used for notes)
  - [x] 🟩 Pass `folderPath` through DraggableTaskCard to TaskCard (via task spread — flows through automatically)
  - [x] 🟩 Verify tests pass (10/10)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Pass folder path to task cards in KanbanBoard**
  - [x] 🟩 Add `StorageDirectoryProvider` to ProjectWindow render path in App.tsx
  - [x] 🟩 Write test: tasks in KanbanBoard show folder path (+ root task no-path test)
  - [x] 🟩 Use `useStorageDirectories()` in KanbanBoard to get folder resolution context
  - [x] 🟩 In `mapTaskToKanbanTask`, compute folder path using `getFolderPathForNote` with folder/SD data
  - [x] 🟩 Verify tests pass (16/16)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Run targeted tests and verify**
  - [x] 🟩 Run TaskCard tests (26/26 pass)
  - [x] 🟩 Run NotesListPanel tests (56/56 pass)
  - [x] 🟩 Run KanbanBoard tests (16/16 pass — includes 2 new folder path tests)
  - [x] 🟩 All 9 test suites, 92 tests pass
  - [x] 🟩 Update PLAN.md

## Design Notes

- `TaskCardData.folderPath` is optional (`string | null | undefined`) so all existing callers continue to work without changes
- The folder path rendering in TaskCard will use the same visual style as DraggableNoteItem: small FolderIcon + caption text, muted color
- **KanbanBoard context fix**: ProjectWindow (App.tsx:1417–1426) is missing `StorageDirectoryProvider`. Adding it is a one-line wrapper, mirrors what the main layout does, and makes folder/SD data available throughout the project window tree
- `mapTaskToKanbanTask` already receives full `TaskCache` (which has `sdId` and `folderId`). Once context is available, we use `useStorageDirectories()` in KanbanBoard to get `getAllFolders()`, `getSdName()`, and `activeSdId`, then compute paths
- The `getFolderPathForNote` utility from `@notecove/shared` works for tasks too — it's just "get folder path given folderId + sdName + folders"

## Deferred Items

- None
