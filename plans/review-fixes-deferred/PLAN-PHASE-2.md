# Phase 2 — Desktop Quality Refactors

**Progress:** `0%`

## Steps

### 1. ARCH-8: Deduplicate reloadItem / reloadNote

- [ ] 🟥 Write test: `reloadItem('note', noteId, sdId)` produces same result as `reloadNote(noteId, sdId)`
- [ ] 🟥 Refactor `packages/desktop/src/main/services/sd-watcher-callbacks.ts` — make `reloadItem` delegate to `reloadNote` for notes instead of duplicating 300 lines
- [ ] 🟥 Verify all existing watcher tests + E2E pass
- [ ] 🟥 Grep for and update all test mocks for sd-watcher-callbacks

### 2. MED-2: IPCHandlers Constructor → Options Object

- [ ] 🟥 Write test: IPCHandlers constructs correctly with options object
- [ ] 🟥 Define `IPCHandlerDependencies` interface in `packages/desktop/src/main/ipc/handlers/index.ts`
- [ ] 🟥 Refactor constructor to accept single options object
- [ ] 🟥 Update all call sites (grep for `new IPCHandlers(`)
- [ ] 🟥 Grep for and update all test mocks/fixtures for IPCHandlers constructor
- [ ] 🟥 Verify typecheck + tests pass

### 3. LOW-6: Extract useAsyncData Hook

- [ ] 🟥 Write test: `useAsyncData` handles load, error, cleanup, refresh
- [ ] 🟥 Create `packages/desktop/src/renderer/src/hooks/useAsyncData.ts` — generic hook for async IPC data with event subscription
- [ ] 🟥 Refactor `useTasks.ts` hooks to use `useAsyncData` (target: each hook ~20-30 lines)
- [ ] 🟥 Verify all task-related UI tests pass

### 4. LOW-7: Deduplicate TipTapEditor Text Extraction

- [ ] 🟥 Write test: `getTextContent` correctly extracts text from nested node trees (verify current behavior)
- [ ] 🟥 Extract `getTextContent` to module-level utility in `packages/desktop/src/renderer/src/components/EditorPanel/TipTapEditor.tsx`
- [ ] 🟥 Replace 4 inline copies with calls to shared function
- [ ] 🟥 Verify test + editor tests pass

### 5. LOW-8: Extract arrayMove Utility

- [ ] 🟥 Write test: `arrayMove` correctly moves elements, handles edge cases (first→last, last→first, same index)
- [ ] 🟥 Create `arrayMove(arr, fromIdx, toIdx)` utility in shared or renderer utils
- [ ] 🟥 Replace splice-based reorder patterns in `NotesListPanel.tsx` and similar
- [ ] 🟥 Verify test + drag-and-drop tests pass

### 6. Update Plan

- [ ] 🟥 Update PLAN.md and this file with progress
