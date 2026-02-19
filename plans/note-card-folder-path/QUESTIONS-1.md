# Questions - Round 1

## Clarification Questions

### Q1: What exactly is "note cards" in this context?

Based on my analysis, the feature request refers to **task cards** — the card components that display tasks in both:

1. **NotesListPanel** (folder list view) — uses `DraggableTaskCard` from `NotesListPanel/DraggableTaskCard.tsx`
2. **KanbanBoard** (kanban view) — uses `DraggableTaskCard` from `KanbanBoard/DraggableTaskCard.tsx`

Both ultimately render via `TaskCard` from `TaskCard/TaskCard.tsx`.

**The existing behavior for notes**: `DraggableNoteItem` already shows a folder path (with folder icon) below the modified date — format like "Projects / Work" or "OtherSD / Projects / Work" for cross-SD notes.

**Is my understanding correct that the request is to add folder paths to task cards, matching the pattern already used for notes?**

yes

### Q2: Folder path display in Kanban — scope clarification

In the **NotesListPanel list view**, the folder path makes obvious sense because tasks from various folders are mixed together (especially in "All Notes" view).

In the **KanbanBoard**, tasks are already scoped to a single project. The folder path could still be informative to show _which folder_ the task lives in.

**Should the folder path appear in both views (list AND kanban), or just the list view?** The prompt says "note list or in the kanban displays" which I read as both.

yes

### Q3: Cross-SD behavior

For notes, folder path display includes the SD name when viewing notes from a different SD than the active one (e.g., "OtherSD / Work / Projects" vs just "Work / Projects").

**Should the same cross-SD name logic apply to tasks?** The existing `getNoteFolderPath` helper already handles this — I'd reuse it.

yes

### Q4: Root-level tasks

Notes at the root level (no folder) from the active SD show no folder path at all. Notes at root in another SD show just the SD name.

**Same behavior for tasks at root level?** (i.e., no folder path shown if in active SD root, just SD name if in other SD root)

yes

## Relevant Design Documents

- No ADRs are directly relevant — this is a UI-only change
- No IPC changes required (folder data is already available client-side)
- No storage/CRDT changes

## Verification Strategy

This is a **UI-only feature**. The applicable testing strategies are:

| Strategy            | Applicability                | Notes                                                                       |
| ------------------- | ---------------------------- | --------------------------------------------------------------------------- |
| **Unit Tests**      | Yes                          | Test `TaskCard` renders folder path when provided, doesn't render when null |
| **E2E Playwright**  | Possible but likely overkill | Could verify folder paths appear in list/kanban views end-to-end            |
| **Multi-Instance**  | No                           | Not a sync feature                                                          |
| **Sloppy Sync**     | No                           | Not a sync feature                                                          |
| **CRDT Inspection** | No                           | No storage changes                                                          |
| **iOS Testing**     | No                           | Desktop-only change                                                         |

### Recommended automated tests:

1. **TaskCard unit test**: Verify `folderPath` prop renders folder icon + path text when provided, and nothing when null
2. **NotesListPanel.tasks.test.tsx**: Verify that tasks in the list view show folder paths (integration test)
3. **KanbanBoard.test.tsx**: Verify that tasks in kanban columns show folder paths (if kanban is in scope)

### Manual verification:

| Check                           | Why Manual?                                          | Status   |
| ------------------------------- | ---------------------------------------------------- | -------- |
| Visual appearance matches notes | Pixel-level appearance hard to test programmatically | 🟥 To Do |

## Website Documentation Check

This is a minor UI enhancement (showing existing data in an additional location). It does not warrant a new feature page. The existing `website/features/tasks-projects.md` and `website/features/folders-organization.md` pages don't need updates for this level of detail — folder paths are an implementation detail of the list/kanban display, not a standalone feature.

**No website documentation updates needed.**
