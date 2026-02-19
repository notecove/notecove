# Feature: Find in Task Description (Cmd+F)

**Overall Progress:** `80%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Summary

Extend the existing Cmd+F "find in editor" functionality to work in task descriptions, not just notes. The task description already uses the same `TipTapEditor` with `SearchAndReplace` extension — the gap is purely in prop wiring and keyboard shortcut handling.

Two sites need wiring: **main window** (`App.tsx`) and **project windows** (`ProjectWindow.tsx`).

Also rename the Electron menu item from "Find in Note" to "Find in Editor".

### Key Design Decisions

- **`searchPanelOpen` state reuse:** Safe because `selectedTaskId` and `selectedNoteId` are mutually exclusive in App.tsx (lines 218-232). Only one of TaskDetailPanel or EditorPanel renders at a time.
- **`searchTerm` state:** Managed inside `TaskDetailPanel` (not lifted to App.tsx), matching how `EditorPanel` manages its own `searchTerm` on line 70.
- **IPC channel name stays `menu:find-in-note`**: Only the user-visible menu label changes; internal names are not worth renaming.

## Tasks

- [x] 🟩 **Step 1: Write E2E tests (RED phase)**
  - [x] 🟩 Create `packages/desktop/e2e/task-find-in-editor.spec.ts`
  - [x] 🟩 Test: Cmd+F opens search panel when task is selected in main window
  - [x] 🟩 Test: Search highlights matches in task description text
  - [x] 🟩 Test: Escape closes the search panel
  - [x] 🟩 Test: Cmd+F opens search panel in project window task detail
  - [x] 🟩 Test: Cmd+F still works for notes (regression check)
  - [x] 🟩 Run tests, verified they FAIL (4 failed, 1 passed — regression test passed as expected)

- [x] 🟩 **Step 2: Implement main window support (GREEN phase)**
  - [x] 🟩 Add search-related props to `TaskDetailPanelProps` interface (`showSearchPanel`, `onSearchPanelClose`)
  - [x] 🟩 Add `searchTerm` state inside `TaskDetailPanel` (matching EditorPanel's pattern)
  - [x] 🟩 Pass search props through to `TipTapEditor` inside `TaskDetailPanel`
  - [x] 🟩 In `App.tsx`, update the Cmd+F keyboard handler to also trigger when `selectedTaskId` is set (and add `selectedTaskId` to the `useEffect` dependency array)
  - [x] 🟩 In `App.tsx`, update the `onFindInNote` menu handler similarly
  - [x] 🟩 In `App.tsx`, pass `showSearchPanel` and `onSearchPanelClose` to `TaskDetailPanel`
  - [x] 🟩 Merged close-search-on-change effect: `[selectedNoteId, selectedTaskId]` dependency array
  - [x] 🟩 Rename menu item label "Find in Note" → "Find in Editor" in `packages/desktop/src/main/menu.ts`

- [x] 🟩 **Step 3: Implement project window support (GREEN phase)**
  - [x] 🟩 Add `searchPanelOpen` state to `ProjectWindow.tsx`
  - [x] 🟩 Add Cmd+F keyboard handler in `ProjectWindow.tsx` (for E2E test compatibility)
  - [x] 🟩 Add `onFindInNote` menu listener in `ProjectWindow.tsx`
  - [x] 🟩 Pass search props to `TaskDetailPanel` in project window
  - [x] 🟩 Close search panel when `selectedTaskId` changes

- [x] 🟩 **Step 4: Run E2E tests (verify GREEN)**
  - [x] 🟩 All 5 E2E tests pass (4 flaky on first attempt due to concurrent Electron startup, all pass on retry)

- [ ] 🟥 **Step 5: CI validation**
  - [ ] 🟥 Run format, lint, typecheck, test
  - [ ] 🟥 Fix any issues
  - [ ] 🟥 Update PLAN.md with final status

## Files Modified

| File                                                                               | Change                                                                                                                       |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `packages/desktop/e2e/task-find-in-editor.spec.ts`                                 | New E2E test file (5 tests)                                                                                                  |
| `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx` | Added `showSearchPanel`, `onSearchPanelClose` props; added `searchTerm` state; pass search props to TipTapEditor             |
| `packages/desktop/src/renderer/src/App.tsx`                                        | Updated Cmd+F handler and menu handler to support tasks; pass search props to TaskDetailPanel; merged close-on-change effect |
| `packages/desktop/src/renderer/src/components/ProjectWindow/ProjectWindow.tsx`     | Added `searchPanelOpen` state, Cmd+F handler, menu listener; pass search props to TaskDetailPanel                            |
| `packages/desktop/src/main/menu.ts`                                                | Renamed "Find in Note" → "Find in Editor"                                                                                    |

## Deferred Items

- None

## Design Compliance

- No storage/CRDT/sync ADRs are relevant — this is purely a UI wiring change
- E2E test strategy follows `ADR/testing/e2e-playwright.md` patterns
- Checked: `ADR/testing/e2e-playwright.md` — plan uses correct fixture patterns and test isolation
