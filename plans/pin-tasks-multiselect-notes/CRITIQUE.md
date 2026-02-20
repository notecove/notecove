# Plan Critique — Staff Engineer Review

## 1. Ordering Issues

### Problem: Steps 3-4 depend on Step 6, but Step 6 comes after

Steps 3 (context menu pin toggle) and 4 (pin icon on cards) are implemented before Step 6 (event handling). But after you toggle pin from the context menu, the UI won't update until the `task:pinned` event is handled. So Steps 3-4 are **untestable interactively** until Step 6 is done.

**Fix:** Merge Steps 2, 3, 4, and 6 into a single step or reorder so event handling comes right after the IPC handler, before the UI steps. This gives us the full round-trip immediately.

### Problem: Step 5 (sorting) is separated from Step 6 (event handling)

Sorting and event handling are tightly coupled — the event handler triggers re-sort. Splitting them means either sorting can't be tested through the event path, or the event handler has to be implemented twice (once without sort, once with).

**Fix:** Combine sorting into the event handling step.

## 2. Feedback Loop

### Recommendation: Reorder for earliest interactive testing

The optimal order for fastest feedback loop:

1. **iOS bridge** (standalone, no dependencies) — can test in isolation
2. **IPC handler + preload API + broadcast + event handling + sorting** — one step that gives us the complete data round-trip and we can verify pinning works end-to-end via the dev console
3. **Context menu + pin icon on cards** — now when we add UI, we can immediately see it working
4. **Task detail panel pin toggle** — secondary UI entry point
5. **Note editor pin toggle** — independent feature, can be done last

Current plan delays interactive testability until Step 6, by which point 5 steps of untestable code have accumulated.

## 3. Debug Tools

No issues — existing debug tools (`dump-crdtlog.ts`, Storage Inspector, Item Info) are sufficient. The pin field is a simple boolean in the metadata Y.Map, so no new debug tooling is needed.

## 4. Missing Items

### Missing: Task detail panel needs to react to external pin changes

Step 7 adds a pin toggle button to `TaskDetailHeader.tsx`, but doesn't mention how the detail panel updates when pin state changes **externally** (e.g., from context menu or another window). The task detail panel likely has its own task state that needs to be updated when the `task:pinned` event fires.

**Fix:** Add a sub-item to Step 7: "Ensure TaskDetailPanel re-fetches or updates task state when `task:pinned` event fires."

### Missing: Note editor breadcrumb needs note pinned state

Step 8 adds a pin toggle to `NoteBreadcrumb.tsx`, but `NoteBreadcrumb` needs access to the note's `pinned` state and the note's `id`. These may not currently be passed as props. Need to verify and thread the data through.

**Fix:** Add a sub-item: "Thread `noteId` and `pinned` state to NoteBreadcrumb (check if already available via props or context)."

### Missing: Multiselect interaction with drag-and-drop for tasks

Notes already support dragging multiple selected items. The plan doesn't mention whether task multiselect should integrate with the existing drag-and-drop. Since tasks already have `DraggableTaskCard`, multi-drag is a natural expectation.

**Fix:** Ask user if multi-drag is wanted, or explicitly defer it.

## 5. Risk Assessment

**Low risk overall.** Both features mirror existing, proven patterns:

- Task pinning mirrors note pinning (same CRDT metadata, same event pattern)
- Task multiselect mirrors note multiselect (same hook pattern, same batch operations)

**One risk:** The task multiselect hook needs to coexist with the existing note multiselect in `NotesListPanel`. When a user selects tasks, note selections should clear, and vice versa. This interaction isn't mentioned in the plan.

**Fix:** Add a sub-item to Step 9: "Clear note selection when task selection starts, and vice versa."

## 6. TDD Compliance

### Problem: Steps 3, 4, 7, 8, 10, 11 have no tests before implementation

These are UI-only steps, but the plan puts E2E tests at the very end (Step 13). This violates TDD — the E2E tests should be written **before or alongside** the UI they test, not all lumped at the end.

**Fix:** E2E tests should be distributed to their respective steps, not deferred to a "Part C" section. Each UI step should include its E2E test as the first sub-item. Alternatively, since some E2E tests may require multiple steps to be complete before they can pass (e.g., testing pin from context menu needs both the context menu and the event handler), write the E2E test when the last prerequisite step is complete.

### Recommendation

Move E2E tests to:

- After the combined "IPC + event + sorting + context menu + icon" steps (pin E2E)
- After Step 12 (multiselect E2E)
- Step 8 can have its own small E2E for note editor pin

## 7. Revised Step Order

Based on the above:

### Part A: Pin Tasks

1. iOS bridge `setTaskPinned()` (with unit test)
2. IPC handler + preload API + broadcast + event handling + sorting (with unit tests) — the complete backend-to-UI data path
3. Context menu pin/unpin + pin icon on all card types (visual layer)
4. Task detail panel pin toggle (+ react to external pin changes)
5. Note editor pin toggle (independent)
6. E2E tests for all pin features

### Part B: Task Multiselect

7. Selection state hook (with unit tests) + clear cross-selection with notes
8. Visual feedback (blue tint, badge)
9. Context menu batch operations + batch move/delete (with unit tests)
10. E2E tests for multiselect

### Part C: Documentation

11. Website docs
