# Fix Project Settings Editing

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Two bugs in project settings editing:

1. **Race condition**: State/type/board handlers don't await CRDT→SQLite sync before reading/broadcasting, so the UI refetches stale data
2. **Columns stripped**: Board save destructures away `columns`, so board edits lose column config

## Design Compliance

- **ADR/storage/**: Fix follows exact pattern of existing `handleUpdateBoard` (line 769) which already calls `await crdtManager.syncProjectsToCache()`
- **ADR/integration/ipc-protocol.md**: No IPC protocol changes, just fixing handler internals
- No violations found

## Tasks

- [x] 🟩 **Step 1: Extend test infrastructure for project handler tests**
  - [x] 🟩 Add `loadProjectsDoc` and `syncProjectsToCache` to `MockCRDTManager` in test-utils.ts
  - [x] 🟩 Add `getProjectRepository` and `getBoardRepository` to `MockDatabase` in test-utils.ts

- [x] 🟩 **Step 2: Write failing tests for sync race condition + board columns bug**
  - [x] 🟩 Created `project-handlers.test.ts` with 10 tests (all failed in RED phase)
  - [x] 🟩 Confirmed all 10 tests FAIL before fix

- [x] 🟩 **Step 3: Fix sync race condition in all handlers**
  - [x] 🟩 Added `await crdtManager.syncProjectsToCache()` to all 10 state/type/board handlers
  - [x] 🟩 All 10 tests now PASS (GREEN phase)

- [x] 🟩 **Step 4: Fix board columns being stripped on save**
  - [x] 🟩 Fixed `handleSaveBoard` in `ProjectKanbanView.tsx` — removed `columns` from destructure

- [x] 🟩 **Step 5: Audit for any other missing syncs**
  - [x] 🟩 Found and fixed 2 additional handlers: `handleUpdateProject`, `handleDeleteProject`
  - [x] 🟩 Found and fixed 2 more: `handleRestoreProject`, `handlePurgeProject`
  - [x] 🟩 `handleCreateProject` already had the sync

- [x] 🟩 **Step 6: Write E2E tests for project settings editing**
  - [x] 🟩 Created `project-settings.spec.ts` with tests for add/edit/reorder/delete states, add/edit/delete types, project description

- [x] 🟩 **Step 7: Write E2E tests for kanban board editing**
  - [x] 🟩 Created `kanban-board-editing.spec.ts` with tests for board name editing, column persistence, board creation, board switching

- [x] 🟩 **Step 8: Run CI**
  - [x] 🟩 Run full CI suite (format, lint, typecheck, test, iOS build)
  - [x] 🟩 Fixed unused variable and formatting issues

## Deferred Items

None
