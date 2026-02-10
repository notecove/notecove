# Questions - Phase 1 (Follow-up)

## List View Clarifications

Based on your answers, I want to confirm my understanding of the list view:

### Reorderable List Behavior

**Question 1: Reordering Scope**

- Should users be able to manually drag cards to reorder them (like a backlog priority)?
- Or does "reorderable" mean they can be sorted by different fields (priority, date, etc.)?
- Or both?

**My assumption:** Manual drag-to-reorder for backlog prioritization, with remembered positions per-task.

assumption is correct

**Question 2: Completed Items Floating to Bottom**

- Should completed items:
  a) Automatically move to bottom when marked complete (but still manually reorderable within the "completed" section)?
  b) Always sort to bottom regardless of manual ordering?
  c) Be hidden by default with a "Show completed" toggle?

**My assumption:** Option (a) - auto-move to bottom on completion, but still manually reorderable within completed section.

A

**Question 3: Card Detail**

- You mentioned "can include more detail than the normal one that shows in the notelist pane"
- What additional details should the list view cards show?
  - Description preview?
  - More relationship info (parent/children/blockers)?
  - Comments count?
  - Assignee (if we add that in future)?
  - Custom fields?

**My assumption:** Show description preview (first line or two), expanded relationship indicators (show parent/blocker titles), comments count. Keep it denser than Kanban cards but more detailed than notes list.

correct

**Question 4: List Ordering Persistence**

- Should the manual ordering be:
  a) Per-board (different boards can have different orderings)?
  b) Per-project (all boards share the same ordering)?
  c) Per-state (tasks in "TODO" state have their own ordering separate from "DOING")?

**My assumption:** Per-board ordering (each board remembers its own list view ordering).

yes, per board

### Window Layout

**Question 5: Window Layout Details**

- Should the new project window have:
  - A header bar with project name, window controls, etc.?
  - The view mode toggle (Kanban/List) in the header?
  - Any other controls (search, filter, create task)?

**My assumption:**

- Header with project name
- View mode toggle in header
- Search/filter controls
- Create task button
- Standard window controls (close, minimize, etc.)

yup, agree

**Question 6: Right Pane Behavior**

- When no task is selected, should the right pane:
  a) Be hidden/collapsed?
  b) Show empty state with helpful text?
  c) Show project-level information (stats, description)?

**My assumption:** Show empty state with project stats (task counts by state, recent activity, etc.)

Sounds good

## State Management

**Question 7: Window State**

- When a project window is open and user clicks the same project in the main window sidebar:
  a) Focus the existing window?
  b) Open a second window for the same project?
  c) Do nothing?

**My assumption:** Focus the existing window (don't allow duplicate windows for same project).

a

**Question 8: Closing Behavior**

- When user closes a project window:
  a) Should the project remain highlighted in main window sidebar?
  b) Should it be automatically deselected?

**My assumption:** Deselect the project (remove highlight) when window closes.

correct

## Implementation Scope

**Question 9: List vs Kanban State**

- Should the window remember which view mode (Kanban vs List) was last used per-project?

**My assumption:** Yes, remember per-project.

Yes

**Question 10: Migration**

- The current implementation shows ProjectKanbanView in the middle pane. Should I:
  a) Keep the old behavior as a fallback (if window creation fails)?
  b) Completely remove the middle pane rendering logic?
  c) Add a user preference to choose between middle pane vs window?

**My assumption:** Option (b) - completely move to new window approach, no fallback to middle pane.

## correct, b

## Summary of Assumptions

If I don't hear back, I'll proceed with these assumptions:

1. **List View**: Manual drag-to-reorder backlog, completed items auto-move to bottom but still reorderable
2. **Card Details**: Show description preview, expanded relationships, comment count
3. **Ordering**: Per-board persistence
4. **Window Layout**: Header with project name, view toggle, search/filter, create button
5. **Right Pane**: Show project stats when no task selected
6. **Window Management**: Focus existing window if opening same project again
7. **Closing**: Deselect project when window closes
8. **View Mode**: Remember per-project
9. **Migration**: Completely remove middle pane rendering of ProjectKanbanView

Let me know if any of these assumptions are incorrect!
