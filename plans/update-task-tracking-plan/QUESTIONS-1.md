# Questions and Analysis - Phase 1

## Current State Analysis

### Task Tracking Plan Status (plans/task-tracking-system/PLAN.md)

**Overall Progress:** 50% (Phases 1-6 complete, Phases 7-12 pending)

**Completed Phases:**

- ✅ Phase 1: Foundation (Data models, schema, slug system)
- ✅ Phase 2: Core Task System (CRUD, states, relationships, debug CLI)
- ✅ Phase 3: Task Views (Desktop) (Task cards, detail view, comments)
- ✅ Phase 4: Kanban (Desktop) (Kanban boards, columns, drag-drop)
- ✅ Phase 4-bis: Project CRDT Persistence (Store projects in SD for sync)
- ✅ Phase 5: CLI Infrastructure (Instance registry, auth, IPC)
- ✅ Phase 6: CLI Task Commands (Full task CLI)

**Pending Phases:**

- 🟥 Phase 7: iOS Support
- 🟥 Phase 8: Virtual Folders
- 🟥 Phase 9: CLI Document Access
- 🟥 Phase 10: New Attachments
- 🟥 Phase 11: Website Documentation
- 🟥 Phase 12: Fix Flaky Tests

### Work Done in Other Plans

I need to search for completed work that may not be reflected in the task tracking plan.

**Investigation needed:**

- Phase 4-bis appears to have been completed in a separate plan (`task-storage-refactor/`)
- Phase 5-6 (CLI Infrastructure and Commands) - need to verify implementation status
- Other task-related features that may have been completed outside the main plan

### Current Desktop UI Behavior

**Current Implementation (App.tsx:1571-1633):**

When user clicks a project in the left sidebar:

1. `handleProjectSelect(projectId)` is called
2. `selectedProjectId` state is set
3. **Middle pane switches to `<ProjectKanbanView>`** - full Kanban board view
4. Right pane remains available for task details when task is selected

**Current Flow:**

```
User clicks project → Middle pane = ProjectKanbanView (Kanban board)
```

## Requirements Clarification

### 1. Update Plan Status

**Question:** Should I audit all completed phases and update their status in PLAN.md to accurately reflect current state?

**Sub-questions:**

- Should I verify Phase 5 and 6 CLI implementation completeness?
- Should I check if any Phase 7-12 work has been done elsewhere?
- Should I update the overall progress percentage based on actual completion?

yes, verify and check it all

### 2. New Window Behavior

**Question:** You want the Kanban board to open in a new window instead of the middle pane. Please clarify:

**a) Window Type:**

- Should this be a completely separate Electron window (like minimal window mode)?
- Or should it be a modal dialog that appears over the main window?
- Or should it be a frameless overlay window?

separate window

**b) Window Lifecycle:**

- Should the window stay open when user clicks elsewhere in the main window?
  yes
- Should it close automatically when user deselects the project?
  no
- Can multiple project windows be open simultaneously?
  yes
- Should the window position/size be remembered per-project?
  yes

**c) Main Window State:**

- When the new window opens, what should the middle pane show?
  - Return to notes list view?
  - Stay "empty" or show a placeholder?
  - Show something else?
- Should the project remain "selected" in the left sidebar while the window is open?

Remain showing the notes list view.

**d) Task Selection:**

- When user clicks a task in the Kanban window, where should the task detail appear?
  - In the Kanban window (replace/overlay the Kanban board)?
  - In the main window's right pane?
  - In yet another window?
- If task detail appears in main window, should the Kanban window stay open?

in a right pane of the kanban window -- that implies that a right pane should exist

**e) Button Location:**

- You mentioned "the button" - which button are you referring to?
  - The view mode toggle button (Kanban/List) in ProjectKanbanView?
  - The project list item in ProjectsSection?
  - Something else?

the view mode toggle button -- the list view was never built

### 3. List View Implementation

**Question:** You mentioned "what I assume is the eventual list view given the button". Currently:

- ProjectKanbanView has a toggle button for "Kanban" vs "List" view mode
- The list view is NOT implemented (just the toggle UI exists)

The list view is not implemented, just the botton exists

**Sub-questions:**

- Should the list view ALSO open in a new window (same as Kanban)?
- Or should list view behavior be different from Kanban view?
- Should I implement the list view as part of this feature?
- What should the list view show? (A table? A vertical list of task cards? Something else?)

To be clear, when clicking on a project in the left pane below the folder trees, that would open the new window. So the list view would be in that new window -- so it would just switch the view in the new window between kanban and list
yes implement list view as part of this
This should be a reorderable list of cards (they should remember their positions), as it should be thought of as the backlog list in a sense, but still showing completed items which by default should float to the bottom of the list.
The list should proabably just be a list of cards, but can include more detail than the normal one that shows in the notelist pane

## Relevant Design Documents

Based on Phase 1 analysis, these ADRs may be relevant:

### Checked:

- `ADR/task-crdt-structure.md` - Task CRDT structure (already implemented, no changes needed)

### Need to Review:

- `ADR/integration/ipc-protocol.md` - May be relevant if window management requires new IPC calls
- `ADR/testing/` - Need to determine testing strategy for new window functionality

### Not Relevant:

- `ADR/storage/` - No changes to storage layer
- `ADR/architecture/cross-sd-move-state-machine.md` - No cross-SD operations involved

## Website Documentation Check

**Question:** Should this feature change be documented on the website?

This is a **UX change** to an existing feature (tasks/projects), not a new feature:

- The functionality remains the same (Kanban board for projects)
- Only the presentation changes (new window instead of middle pane)

yes should be documented.
**Recommendation:** Probably does NOT need website documentation update unless you want to highlight the improved multi-window workflow.

## Verification Strategy

### Testing Approach

Based on `ADR/testing/README.md`, the appropriate strategies are:

**Primary Strategy:**

1. **E2E Testing (Playwright)** - Test window opening, interaction, and lifecycle
   - Test: Open project → new window appears
   - Test: Click task → task detail appears (wherever we decide)
   - Test: Close window → state returns to normal
   - Test: Multiple windows (if supported)
   - Test: Window position/size persistence (if supported)

**Secondary Strategy:** 2. **Unit Tests** - Test any new hooks or utility functions for window management 3. **Manual Testing** - UX feel, window behavior on different screens/monitors

**Automated Tests Location:**

- `packages/desktop/e2e/task-window-management.spec.ts` (new file)
- Update existing `packages/desktop/e2e/task-views.spec.ts` if needed

### Manual Verification

Manual checks needed (cannot be easily automated):

- Window appearance on multiple monitors
- Window behavior with different window manager settings
- Accessibility (keyboard navigation between windows)
- Performance with many windows open

## Priority and Scope

Based on the requirements, this feature involves:

**Core Scope:**

1. Update PLAN.md to reflect actual completion status (audit required)
2. Change Kanban board to open in new window
3. Define behavior for middle pane when project selected
4. Handle task selection interaction between windows
5. Add E2E tests for new window behavior

**Potential Scope Additions:**

- Implement list view (currently just a toggle button)
- Support multiple project windows simultaneously
- Persist window position/size per project
- Handle window lifecycle edge cases

**Questions:**

- Which of these are in scope for this feature?
- Should any be deferred to a future feature?

## Summary

**Blocking Questions (need answers to proceed):**

1. **Window type**: Separate Electron window, modal, or something else?
2. **Window lifecycle**: Stay open or auto-close? Multiple windows allowed?
3. **Task detail location**: In Kanban window or main window right pane?
4. **Middle pane behavior**: What should it show when project window is open?
5. **List view**: Should I implement it as part of this feature?
6. **Scope**: Is the plan audit and update part of this feature, or separate?

**Non-blocking (can make reasonable assumptions):**

- Testing strategy: E2E + unit tests (as outlined above)
- Website docs: Likely not needed for UX change
- Design documents: Will review IPC protocol ADR if needed
