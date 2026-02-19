# Questions - Task Description Find (Round 1)

## Key Findings

The task description editor already uses the **exact same `TipTapEditor` component** as notes, and that component already has the `SearchAndReplace` extension loaded. The gap is purely in wiring:

1. **App.tsx cmd-F handler** only triggers when `selectedNoteId` is set — it ignores when a task is selected
2. **TaskDetailPanel** doesn't accept or pass search-related props (`showSearchPanel`, `onSearchPanelClose`, `searchTerm`, `onSearchTermChange`) to its `TipTapEditor`
3. **Project windows** have no keyboard shortcut handling for cmd-F at all (they rely on menu accelerators, and the `onFindInNote` menu handler in App.tsx also only checks `selectedNoteId`)

TaskDetailPanel is rendered in **two places**:

- `App.tsx` (main window, when a task is selected instead of a note)
- `ProjectWindow.tsx` (project windows, in a split-pane alongside kanban/list view)

## Questions

### 1. Scope: Main window + Project windows?

Should cmd-F work for task descriptions in both:

- **Main window** (when viewing a task in the right panel)
- **Project windows** (when viewing a task detail in the split-pane)

I'm assuming yes to both since the feature should work wherever you can see a task description. Confirm?

yes, both

### 2. Replace functionality?

The notes search panel includes **find and replace** (with a toggle to show the replace row). Should that also work in task descriptions, or just find?

I'm assuming yes — it's the same component, and there's no reason to disable it.

yes

### 3. Electron menu item naming

The current Edit menu item is called "Find in Note" (bound to `onFindInNote`). When a task is selected, should it:

- (a) Keep the same menu text "Find in Note" (simplest, since tasks are stored as notes internally)
- (b) Change dynamically to "Find in Task" when a task is open
- (c) Change to a generic label like "Find in Editor"

c

### 4. Website documentation

This is a minor enhancement (extending an existing keyboard shortcut to also work in task descriptions). I don't think it warrants a new page or bullet in the website feature list — the existing "Find in Note" functionality is already mentioned under rich text editing, and the task description uses "same editor as notes" per the docs. Should this be added to the website docs, or is it small enough to skip?

skip it

## Relevant Design Documents

- **ADR/testing/e2e-playwright.md** — E2E testing strategy (this is a UI feature)
- **ADR/testing/unit-tests.md** — Unit test strategy (for any logic changes)
- No storage/CRDT/sync ADRs are relevant — this is purely a UI wiring change

## Verification Strategy

This is a **UI-only change** with no sync/storage implications.

**Primary strategy**: E2E Playwright tests

- Test cmd-F opens search panel when a task is selected in main window
- Test cmd-F opens search panel in project window task detail
- Test search highlights matches in task description
- Test Escape closes the search panel

**Secondary strategy**: Unit tests are not particularly useful here since this is about prop wiring between React components, not business logic. The value is in E2E tests that verify the full keyboard shortcut → search panel → highlight flow.

**Manual verification**: Visual check that the search panel positioning looks correct in the task detail panel (the panel is narrower than the note editor, so the absolutely-positioned search bar might need adjustment). This could be hard to automate visually but the functional behavior can be tested with E2E.
