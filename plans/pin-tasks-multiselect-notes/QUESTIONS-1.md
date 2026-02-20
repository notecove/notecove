# Questions — Phase 1

## Feature 1: Pin Tasks

### Context

Notes already support pinning with a full implementation:

- CRDT metadata field `pinned: boolean`
- Database column in `notes` table (shared by tasks via FK)
- IPC handler `note:togglePin`
- Context menu "Pin/Unpin" option
- Sorting: pinned notes float to top, then sorted by modified date
- iOS bridge `setPinned()` function
- Multi-window broadcast event `note:pinned`

Tasks share the `notes` table and already have `pinned` in the DB schema and `TaskCache` type, but there is **no toggle handler, no context menu option, no sorting by pinned state, and no iOS bridge function** for task pinning.

### Questions

1. **Where should pinned tasks appear?** There are three views where tasks display:
   - **Folder sidebar (NotesListPanel)**: Tasks listed below notes. Should pinned tasks float to top of the task section?
   - **Project List View (TaskListView)**: Has sort modes (manual, created, modified, priority, state, type). Should pinned tasks always float to top regardless of sort mode (like notes)?
   - **Kanban Board (KanbanBoard)**: Tasks in columns by state. Should pinned tasks float to top within their column?

   My recommendation: Pin in all three views, always at top within their group/column.

Agree

2. **Pin toggle UI**: The note context menu shows "Pin" or "Unpin" depending on current state. Should the task context menu follow the same pattern? Are there any additional places you want pin toggle (e.g., task detail panel, keyboard shortcut)?

yes, same pattern. Task detail panel would be good. Should probably do it on the note editor too to match

3. **iOS support**: Notes have `setPinned()` in `note-operations.ts` for iOS. Should I add `setTaskPinned()` in `task-operations.ts` now, or defer iOS task pinning?

## yes - do ios also

## Feature 2: Multiselect Notes (Move & Delete)

### Context

Notes **already support multiselect** with the following implementation:

- **Cmd/Ctrl+Click**: Toggle individual note in selection
- **Shift+Click**: Range selection
- **Normal Click**: Clears multiselect, selects single note for editing
- **Visual feedback**: Blue tint on selected notes, badge showing count with "Clear Selection" button
- **Context menu**: Already adapts to multiselect — "Move to..." and "Delete" show count ("Delete 3 notes"), and single-only operations (Pin, Duplicate, Duplicate to...) are hidden when `selectedCount > 0`
- **Batch operations**: Move and Delete already use `Promise.all()` over selected note IDs

**Wait — re-reading the prompt more carefully**: "I also want the ability to multiselect notes for the existing move and delete functions in the context menu."

Based on my analysis, **multiselect for notes already exists and already works with move and delete**. The implementation is in:

- `useNotesListSelection.ts` — Cmd/Ctrl+Click and Shift+Click selection
- `useNoteContextMenu.ts` — Batch move/delete using `selectedNoteIds`
- `NotesListPanelContextMenus.tsx` — Dynamic menu text based on `selectedCount`

### Questions

4. **Is multiselect for notes already working as expected?** From the code, it appears fully implemented. Are you experiencing a bug where it's not working? Or is there a specific scenario where multiselect isn't available (e.g., in search results, or in a specific view)?

Yes, I was more saying that I want task multiselect to work the same way

5. **If it's already working**: Did you perhaps mean multiselect for **tasks** (not notes) in the context menu? Tasks currently have no multiselect support — only single-item context menu with Move and Delete.

## It's very possible I mistyped. I want it for tasks as notes already works

## Relevant Design Documents

- `ADR/storage/format-design.md` — CRDT document structure (pinned field in metadata Y.Map)
- `ADR/storage/supplemental.md` — Cross-platform sync patterns (activity logs, eager vs lazy loading)
- `ADR/storage/sync-coordination.md` — Activity log and deletion log format
- `ADR/testing/README.md` — Testing strategy catalog
- `website/features/tasks-projects.md` — Current task feature documentation (will need update for pinning)

---

## Verification Strategy

### Applicable Testing Strategies

| Strategy             | Applicable? | Rationale                                                                         |
| -------------------- | ----------- | --------------------------------------------------------------------------------- |
| **Unit Tests**       | Yes         | Test pin toggle logic, CRDT metadata updates, sorting with pinned items           |
| **E2E (Playwright)** | Yes         | Test pin toggle from context menu, verify sort order, visual pin icon             |
| **Multi-Instance**   | Maybe       | Pin state should sync across windows — but this uses existing CRDT sync mechanism |
| **Sloppy Sync**      | No          | Pin is a simple boolean toggle, not a complex conflict scenario                   |
| **CRDT Inspection**  | No          | Pin uses existing metadata Y.Map pattern, already proven                          |

### Recommended Strategy

1. **Unit tests** for sorting logic with pinned items (task list, Kanban columns)
2. **E2E Playwright tests** for pin toggle from context menu and visual indicators
3. Skip multi-instance testing since pin uses the same CRDT metadata pattern already proven by note pinning

---

## Website Documentation

- `website/features/tasks-projects.md` will need updates to mention task pinning
- The feature table comparing notes vs tasks currently shows notes have "pinned" but tasks don't — this should be updated
- **Question for you**: Should task pinning be added to the website feature list, or is it too minor?
