# Plan Critique

## Ordering Analysis

**Verdict: Mostly correct, one improvement needed.**

The TDD ordering (tests → implementation → verify) is correct. Steps 2-3 (main window → project window) is a good progression — getting main window working first gives us something testable sooner.

However, **Step 4 (menu rename) should be moved earlier**, to Step 2 or 3. The menu rename is trivial and independent — deferring it to its own step adds unnecessary ceremony. It should be folded into Step 2 since it's a one-line change in the same feature.

## Feedback Loop

**Good.** After Step 2, we can interactively test Cmd+F in the main window task view. After Step 3, project windows. This gives fast incremental feedback.

## State Management — Key Insight

**`searchPanelOpen` state reuse is safe.** I verified that `selectedTaskId` and `selectedNoteId` are mutually exclusive (`handleTaskSelect` clears `selectedNoteId` and vice versa, lines 218-232 of App.tsx). So the single `searchPanelOpen` state variable works for both contexts — only one of `TaskDetailPanel` or `EditorPanel` is ever rendered.

**However, there's a subtlety with `searchTerm` state.** The `searchTerm` is currently managed inside `EditorPanel` (line 70 of EditorPanel.tsx), not in App.tsx. For TaskDetailPanel, we need equivalent state. Two options:

1. Lift `searchTerm` to App.tsx and pass to both panels
2. Manage `searchTerm` inside TaskDetailPanel independently

Option 2 is simpler and matches the current pattern — EditorPanel manages its own `searchTerm`. TaskDetailPanel should do the same. **Plan Step 2 should clarify: add `searchTerm` state inside TaskDetailPanel, not in App.tsx.**

## Close-on-Switch Behavior

The plan says "close search panel when `selectedTaskId` changes." This is correct. The existing pattern (`useEffect(() => { setSearchPanelOpen(false); }, [selectedNoteId])`) handles note switches. We need the equivalent for tasks.

Additionally: switching from task → note triggers `setSelectedTaskId(null)` which fires the task effect, closing search. Switching from note → task triggers `setSelectedNoteId(null)` which fires the note effect, also closing search. Both transitions are handled. **No gap here.**

## Missing Items

1. **E2E test setup complexity for project windows.** The plan doesn't address that testing project windows requires: creating a project, creating tasks in it, opening the project window, selecting a task. This setup might be non-trivial. The plan should note this and consider whether an existing E2E helper for project windows exists.

2. **The `useEffect` dependency array for the Cmd+F handler in App.tsx** currently only depends on `[selectedNoteId]` (line 896). After this change it needs `[selectedNoteId, selectedTaskId]`. The plan's Step 2 doesn't explicitly call this out.

## TDD Compliance

**Correct.** Step 1 writes all tests first and verifies they fail. Steps 2-4 implement to make them pass. Step 5 verifies green.

## Risk Assessment

**Low risk.** This is prop wiring with no storage, sync, or CRDT implications. The main risk is E2E test flakiness, not implementation correctness.

## Recommended Plan Changes

1. **Fold Step 4 (menu rename) into Step 2** — it's trivial and related
2. **Clarify in Step 2:** `searchTerm` state should live inside `TaskDetailPanel`, not be lifted to App.tsx
3. **Clarify in Step 2:** The `useEffect` dependency array for the keyboard handler must include `selectedTaskId`
4. **Add to Step 1:** Note that project window E2E tests need project+task setup; check for existing helpers
