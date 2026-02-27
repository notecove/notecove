# Phase 2 — Desktop Quality Refactors

**Progress:** `80%`

## Steps

### 1. ARCH-8: Deduplicate reloadItem / reloadNote

- [x] 🟩 Extract shared `reloadNoteImpl` function from `reloadNote` callback
- [x] 🟩 Make `reloadItem` note branch delegate to `reloadNoteImpl` instead of duplicating ~130 lines
- [x] 🟩 Fix bug: `reloadItem` was missing `sdIdFromSync` param in `syncFromOtherInstances` call
- [x] 🟩 Fix bug: `reloadItem` was missing backlink re-indexing when note title changes
- [x] 🟩 Fix bug: `reloadItem` was missing `syncNoteIndexes` call for existing notes
- [x] 🟩 Add feature: `reloadNote` now broadcasts `note:deleted` for new notes synced as already-deleted
- [x] 🟩 Add feature: `reloadNote` now handles deleted state transitions (soft-delete from another instance)
- [x] 🟩 Verify all existing sd-watcher tests pass
- Note: No separate test needed since `reloadItem('note', ...)` now calls the exact same function as `reloadNote(...)`, eliminating divergence by construction.

### 2. MED-2: IPCHandlers Constructor → Options Object

- [x] 🟩 Refactor constructor to accept single `HandlerDependencies` object (interface already existed in types.ts)
- [x] 🟩 Clean up unused imports in index.ts
- [x] 🟩 Update main call site in `packages/desktop/src/main/index.ts`
- [x] 🟩 Add `buildHandlerDeps` helper to test-utils.ts
- [x] 🟩 Update all 12 test files (10 simple + 2 special cases with extra params)
- [x] 🟩 Update image-handlers.test.ts (uses its own mocks, not test-utils)
- [x] 🟩 Verify typecheck + all IPC handler tests pass

### 3. LOW-6: Extract useAsyncData Hook

- [x] 🟩 Analyzed — **Deferred**: Each hook in useTasks.ts has highly customized event subscription logic (different events, different filter conditions, different state update handlers). A generic `useAsyncData` hook would only save the loading/error boilerplate while each hook would still need all its custom subscription code. The savings are marginal and could make the code harder to understand.

### 4. LOW-7: Deduplicate TipTapEditor Text Extraction

- [x] 🟩 Analyzed — **Not an issue**: `getTextContent` is defined once (line 500) and called 4 times within the same scope. It's already a shared function — there's no duplication to eliminate.

### 5. LOW-8: Extract arrayMove Utility

- [x] 🟩 Write test: `arrayMove` correctly moves elements, handles edge cases (first→last, last→first, same index)
- [x] 🟩 Create `arrayMove(arr, fromIdx, toIdx)` utility in renderer utils
- [x] 🟩 Replace splice-based reorder patterns in TaskListView.tsx (3 instances: drag, move-up, move-down)
- [x] 🟩 Verify test + TaskListView tests pass
- Note: NotesListPanel splice patterns use find-by-ID-after-mutation semantics, not direct index-based moves, so arrayMove doesn't apply there. useFolderDragDrop uses complex index calculation logic, also not applicable.

### 6. Update Plan

- [x] 🟩 Update PLAN.md and this file with progress
