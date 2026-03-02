# Questions - Note List Enhancements

## Relevant Design Documents

- `ADR/testing/e2e-playwright.md` — E2E test patterns and fixtures
- `ADR/architecture/data-flow.md` — UI reads from DB, not CRDT
- `ADR/testing/README.md` — Testing strategy catalog

## Current State Summary

### Regular Folders

- **Header**: Full controls — All/Notes/Tasks toggle, sort dropdown (Modified/Created/Title/Manual), date filter, search box, create note/task buttons
- **List**: Notes shown first, then a "Tasks" divider, then tasks. Separated into two groups.
- **Folder path chip**: Both `DraggableNoteItem` and `TaskCard` show `folderPath` (e.g., "Projects / Work")

### Smart Folders

- **Header**: Minimal — just the smart folder name + item count. **No controls at all** (no All/Notes/Tasks toggle, no sort, no date filter, no search, no create buttons)
- **List**: Mixed notes & tasks rendered as `DraggableSmartFolderItem` — each shows a "Note" or "Task" type badge. No divider. No folder path chips.
- **Sort**: Determined by smart folder metadata only; no user-facing sort control

---

## Questions

### Q1: Intermixed notes and tasks in regular folders (Feature #2)

Currently notes are listed first, then a "Tasks" divider, then tasks. You want them intermixed in one list sorted together. Questions:

1. **Sort key for intermixing**: When notes and tasks are shown together, what field should they be sorted by? Currently notes and tasks have independent sort orders. If the user picks "Modified (newest first)", should notes and tasks be intermixed by their modified date? Same for Created, Title, and Manual?

yes

2. **Manual sort with intermixed items**: Currently notes and tasks have separate `listPosition` fields. If intermixed, should the user be able to manually drag a note above a task (or vice versa)? This would require a unified position tracking system. Or should manual sort remain separate (notes manual order, then tasks manual order)?

yes - should be able to manually sort intermixed

3. **The "Tasks" divider**: Since items will be intermixed, the divider between notes and tasks should be removed entirely. Correct?

yes

4. **Visual distinction**: Currently in regular folders, notes and tasks look quite different (DraggableNoteItem vs DraggableTaskCard). Should they keep their distinct appearances when intermixed, or should they adopt the smart folder style (DraggableSmartFolderItem with Note/Task badge)?

they should keep their distinct appearances

### Q2: Smart folder controls (Feature #3)

You want smart folders to have the same controls as regular folders (All/Notes/Tasks toggle, sort, date filter, search, Cmd+Shift+F). Questions:

1. **Sort override**: Smart folders currently have sort baked into their definition (stored in `sortJson`). If we add a user-facing sort dropdown to smart folders, should it override the smart folder's defined sort? Or should the smart folder's sort be the "default" and the user can temporarily change it?

The smart folder's sort should be the default

2. **Search scope**: When the user searches in a smart folder view, should the search filter within the smart folder's already-filtered results? Or should it search across all items? (I assume the former — search within the smart folder results.)

your assumption is correct

3. **Create buttons**: Regular folders have "Create note" and "Create task" buttons. Should smart folders also get these? If so, where does the created item go (since smart folders span multiple real folders)?

That's a good question -- what do you suggest?

4. **Date filter**: Smart folders already have date filter criteria in their definition (`createdAfter`, `modifiedAfter`, etc.). Should the UI date filter be additive (narrow further within the smart folder results)?

yes

### Q3: Folder rename propagation to chips (Feature #1)

The folder path in note/task chips is already reactively computed via `getNoteFolderPath()` which reads from the current folder data. When a folder is renamed, the path should automatically update.

1. **Do you currently observe this NOT working?** My analysis suggests the data flow is reactive, so renames should propagate automatically. If there's a specific bug (e.g., stale cache), I should look for it specifically.

Yes -- I've renamed a folder and tasks and notes still have the old name in the chip

2. **Smart folder items**: Smart folder items (`DraggableSmartFolderItem`) currently do NOT show folder path chips at all. Should they? If we're making smart folders show items the same way as regular folders, I assume yes — each item should show which folder it lives in.

They should have the folder name of where the item acutally lives.

### Q4: Unified item rendering

Since smart folders should "show tasks and notes the same way as regular folders," and regular folders should now intermix tasks and notes:

1. **Should both regular and smart folders use the same rendering approach?** Currently they use different components (`DraggableNoteItem`/`DraggableTaskCard` vs `DraggableSmartFolderItem`). Unifying to one approach would be more consistent but is a bigger change.

## yes, unify

## Verification Strategy

| Strategy         | Tests                                                                  | Status   |
| ---------------- | ---------------------------------------------------------------------- | -------- |
| E2E (Playwright) | New test file `note-list-enhancements.spec.ts` covering all 3 features | 🟥 To Do |
| Unit Tests       | Update existing `NotesListPanel` unit tests for intermixed rendering   | 🟥 To Do |

### E2E Tests Planned

1. **Folder rename → chip update**: Create folder with notes+tasks, rename folder, verify chips update in both regular folder view and smart folder view
2. **Intermixed list**: Create notes and tasks in a folder, verify they appear intermixed (not separated) sorted by modified date
3. **Smart folder controls**: Create smart folder, verify All/Notes/Tasks buttons, sort dropdown, date filter, search box are present and functional
4. **Smart folder search (Cmd+Shift+F)**: Verify keyboard shortcut activates search in smart folder view

### Manual Verification

| Check           | Why Manual? | Status |
| --------------- | ----------- | ------ |
| (none expected) |             |        |
