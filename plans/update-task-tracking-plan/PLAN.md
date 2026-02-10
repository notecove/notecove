# Project Window & List View Implementation Plan

**Overall Progress:** `45%` (Phases 1-2 complete, Phase 3 partially complete)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Decisions:**

- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial requirements clarification
- [QUESTIONS-2.md](./QUESTIONS-2.md) - Implementation details
- [AUDIT-REPORT.md](./AUDIT-REPORT.md) - Task tracking plan audit

**Recent Changes:**

- **2026-02-10** (Commit 658af17d): Fixed project window state restoration
  - Project windows now correctly restore as project windows (not regular windows)
  - View mode (kanban/list) now persists correctly across app restarts
  - Fixed React effect race condition causing premature saves
  - Added comprehensive tests for project window tracking (5 new tests)
  - Fixed test infrastructure (database mock, fractional-indexing mock)
  - All 197 test suites pass (3,214 tests)

---

## Summary

This feature changes project viewing from rendering in the main window's middle pane to opening in dedicated project windows. It also implements the previously unimplemented list view mode for projects.

**Key Changes:**

1. ✅ Audited and updated task tracking plan (PLAN.md) to reflect actual status
2. Project windows open as separate Electron windows (not in middle pane)
3. Each project window has Kanban/List view toggle
4. List view with manual drag-to-reorder, auto-sort completed items to bottom
5. List view cards show description preview, relationships, comment count
6. Window position/size persisted per-project
7. Task detail panel in project window's right pane
8. Main window middle pane always shows notes list

---

## Tasks

### Phase 1: Plan Audit & Update ✅ COMPLETE

- [x] 🟩 **1.1: Audit Phase 5-6 Implementation**
  - [x] 🟩 Verify CLI infrastructure completeness
  - [x] 🟩 Verify CLI command implementation vs plan
  - [x] 🟩 Document test gaps
  - [x] 🟩 Update AUDIT-REPORT.md

- [x] 🟩 **1.2: Audit Phase 7-12 Status**
  - [x] 🟩 Check iOS implementation status
  - [x] 🟩 Check virtual folders status
  - [x] 🟩 Check attachment system status
  - [x] 🟩 Check website docs status
  - [x] 🟩 Update AUDIT-REPORT.md

- [x] 🟩 **1.3: Update Task Tracking Plan**
  - [x] 🟩 Update overall progress (50% → 60%)
  - [x] 🟩 Update phase statuses in overview table
  - [x] 🟩 Add audit notes to Phase 6, 7, 10, 11
  - [x] 🟩 Link to audit report
  - [x] 🟩 Update PLAN.md

---

### Phase 2: Window Management Infrastructure

- [x] 🟩 **2.1: Window State Management**
  - [x] 🟩 Create ProjectWindowManager class in main process
    - [x] 🟩 Track open project windows (Map<projectId, BrowserWindow>)
    - [x] 🟩 openProjectWindow(projectId, window) - creates or focuses window
    - [x] 🟩 closeProjectWindow(projectId)
    - [x] 🟩 getProjectWindow(projectId)
    - [x] 🟩 hasProjectWindow(projectId)
    - [x] 🟩 getAllProjectWindows()
    - [x] 🟩 Auto-cleanup on window 'closed' event
  - [x] 🟩 Write tests for ProjectWindowManager (13 tests, all passing)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.2: Window Creation & Lifecycle**
  - [x] 🟩 Add 'projectWindow' type to window management system
  - [x] 🟩 Add projectWindow option to CreateWindowOptions
  - [x] 🟩 Configure window size defaults (1400x900)
  - [x] 🟩 Configure window title (project name in title)
  - [x] 🟩 Add URL parameter support (?projectWindow=<projectId>)
  - [x] 🟩 Update WindowState types in shared package
  - [x] 🟩 Update WindowStateManager to handle projectWindow type
  - [x] 🟩 All typechecking passes
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.3: Window State Persistence**
  - [x] 🟩 Define ProjectWindowPreferences interface (viewMode)
  - [x] 🟩 Add AppStateKey.ProjectWindowStates for per-project preferences
  - [x] 🟩 Add getViewMode/setViewMode to ProjectWindowManager
  - [x] 🟩 Serialize/deserialize functions for ProjectWindowStatesMap
  - [x] 🟩 Database integration with state persistence
  - [x] 🟩 Write tests (4 new tests for persistence)
  - [x] 🟩 All 17 tests passing
  - [x] 🟩 Update PLAN.md
  - [x] 🟩 **FIX: Project window restoration** (Feb 10, 2026)
    - [x] 🟩 Fixed projectId not being saved/restored (windows restored as regular windows)
    - [x] 🟩 Added projectId field to TrackedWindow interface
    - [x] 🟩 Updated getCurrentState() to serialize projectId
    - [x] 🟩 Added 5 comprehensive tests for project window tracking
    - [x] 🟩 Fixed database mock to properly persist state between instances
    - [x] 🟩 Created fractional-indexing mock for jest compatibility
    - [x] 🟩 All 197 test suites pass (3,214 tests)
    - [x] 🟩 Commit: 658af17d

- [x] 🟩 **2.4: IPC Protocol for Windows**
  - [x] 🟩 IPC: openProjectWindow(projectId) - renderer → main
  - [x] 🟩 IPC: closeProjectWindow(projectId) - renderer → main
  - [x] 🟩 IPC: getViewMode(projectId) - renderer → main
  - [x] 🟩 IPC: setViewMode(projectId, viewMode) - renderer → main
  - [x] 🟩 Event: projectWindowOpened(projectId) - main → renderer
  - [x] 🟩 Event: projectWindowClosed(projectId) - main → renderer
  - [x] 🟩 Event: viewModeChanged(projectId, viewMode) - main → renderer
  - [x] 🟩 Add handlers to project-handlers.ts
  - [x] 🟩 Add API methods to project-api.ts (preload)
  - [x] 🟩 Add event listeners (onWindowOpened, onWindowClosed, onViewModeChanged)
  - [x] 🟩 Update HandlerContext with projectWindowManager and createWindow
  - [x] 🟩 Update CreateWindowFn type to match window-manager return type
  - [x] 🟩 All typechecking passes
  - [x] 🟩 Update PLAN.md

### Phase 3: Project Window UI

- [ ] 🟥 **3.1: ProjectWindow Component**
  - [ ] 🟥 Create ProjectWindow.tsx component
  - [ ] 🟥 Two-panel layout (main content + task detail pane)
  - [ ] 🟥 Header with project name, view toggle, search, filter, create task
  - [ ] 🟥 Left panel: Kanban or List view (controlled by viewMode state)
  - [ ] 🟥 Right panel: TaskDetailPanel when task selected, empty state otherwise
  - [ ] 🟥 Handle window resize (persist bounds)
  - [ ] 🟥 Write component tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **3.2: Empty State (Right Pane)**
  - [ ] 🟥 Create ProjectEmptyState component
  - [ ] 🟥 Show project stats (task counts by state, priority distribution)
  - [ ] 🟥 Show recent activity (last modified tasks)
  - [ ] 🟥 Optional: Project description/notes
  - [ ] 🟥 Write component tests
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **3.3: View Mode Persistence**
  - [x] 🟩 Add viewMode to ProjectWindowState (via ProjectWindowManager)
  - [x] 🟩 Load viewMode from state on window open
  - [x] 🟩 Save viewMode when toggle is clicked
  - [x] 🟩 Default to 'kanban' if no saved state
  - [x] 🟩 Write tests (covered in Phase 2.3)
  - [x] 🟩 Update PLAN.md
  - [x] 🟩 **FIX: React effect race condition** (Feb 10, 2026)
    - [x] 🟩 Save effect was running on mount with default 'kanban' before load
    - [x] 🟩 Added hasLoadedInitialViewMode ref to prevent premature saves
    - [x] 🟩 Save effect now skips until initial load completes
    - [x] 🟩 View mode now correctly persists across app restarts
    - [x] 🟩 Commit: 658af17d

- [ ] 🟥 **3.4: Integration with App.tsx**
  - [ ] 🟥 Update App.tsx to detect ?projectWindow=<id> query param
  - [ ] 🟥 Render ProjectWindow instead of normal ThreePanelLayout
  - [ ] 🟥 Pass project ID to ProjectWindow
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

### Phase 4: Main Window Behavior Changes

- [ ] 🟥 **4.1: Update ProjectsSection Click Handler**
  - [ ] 🟥 Change onProjectSelect to call IPC openProjectWindow
  - [ ] 🟥 Remove selectedProjectId state management (no longer needed)
  - [ ] 🟥 Update ProjectsSection to show "open window" indicator (icon/badge)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.2: Remove Middle Pane Project Rendering**
  - [ ] 🟥 Remove ProjectKanbanView from App.tsx middle pane conditional
  - [ ] 🟥 Middle pane always shows NotesListPanel
  - [ ] 🟥 Remove selectedProjectId state from App.tsx
  - [ ] 🟥 Remove handleProjectSelect callback logic
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.3: Focus Window on Duplicate Click**
  - [ ] 🟥 When project clicked and window already open, focus window
  - [ ] 🟥 Use BrowserWindow.focus() in main process
  - [ ] 🟥 Show notification/flash effect on window (optional)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **4.4: Window State Sync**
  - [ ] 🟥 Listen for projectWindowOpened IPC event in App.tsx
  - [ ] 🟥 Listen for projectWindowClosed IPC event in App.tsx
  - [ ] 🟥 Update ProjectsSection to show "window open" indicator
  - [ ] 🟥 Deselect project in sidebar when window closes
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

### Phase 5: List View Implementation

- [ ] 🟥 **5.1: List View Data Layer**
  - [ ] 🟥 Extend database schema for task list positions
    - [ ] 🟥 Add task_board_positions table (or extend existing)
    - [ ] 🟥 Columns: board_id, task_id, position, is_completed_section
    - [ ] 🟥 Create migration (v14)
  - [ ] 🟥 Extend BoardRepository with position CRUD
    - [ ] 🟥 getTaskPosition(boardId, taskId)
    - [ ] 🟥 setTaskPosition(boardId, taskId, position)
    - [ ] 🟥 reorderTasks(boardId, taskIds) - bulk update
  - [ ] 🟥 Add IPC methods for list position management
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.2: TaskListView Component**
  - [ ] 🟥 Create TaskListView.tsx component
  - [ ] 🟥 Fetch tasks for board with position ordering
  - [ ] 🟥 Split into two sections: Active tasks, Completed tasks
  - [ ] 🟥 Completed section at bottom with divider
  - [ ] 🟥 Use react-dnd for drag-to-reorder
  - [ ] 🟥 Handle task drop → update position in DB
  - [ ] 🟥 Write component tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.3: Enhanced Task Card (List View)**
  - [ ] 🟥 Create TaskCardExpanded component (or extend TaskCard)
  - [ ] 🟥 Show description preview (first 1-2 lines, truncated)
  - [ ] 🟥 Show expanded relationship indicators:
    - [ ] 🟥 Parent task (with title link)
    - [ ] 🟥 Blocker tasks (with titles)
    - [ ] 🟥 Child count badge
  - [ ] 🟥 Show comment count badge
  - [ ] 🟥 Maintain existing metadata (state, priority, type, etc.)
  - [ ] 🟥 Write component tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.4: Auto-Sort Completed Items**
  - [ ] 🟥 When task state changes to terminal state:
    - [ ] 🟥 Move task to completed section (update position to bottom)
    - [ ] 🟥 Adjust positions of other completed tasks
  - [ ] 🟥 When task state changes from terminal to non-terminal:
    - [ ] 🟥 Move task to active section (update position to bottom of active)
  - [ ] 🟥 Preserve manual ordering within each section
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.5: List View Integration**
  - [ ] 🟥 Add list view to ProjectWindow (conditional based on viewMode)
  - [ ] 🟥 Switch between KanbanBoard and TaskListView
  - [ ] 🟥 Maintain task selection across view switches
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

### Phase 6: Testing & Polish

- [ ] 🟥 **6.1: E2E Tests (Playwright)**
  - [ ] 🟥 Test: Click project → window opens
  - [ ] 🟥 Test: Click same project again → window focuses
  - [ ] 🟥 Test: Multiple project windows open simultaneously
  - [ ] 🟥 Test: Window position/size persists across app restart
  - [ ] 🟥 Test: View mode (Kanban/List) persists per-project
  - [ ] 🟥 Test: Close window → project deselected in main window
  - [ ] 🟥 Test: Task selection in project window → detail in right pane
  - [ ] 🟥 Test: List view drag-to-reorder
  - [ ] 🟥 Test: Completed items auto-move to bottom
  - [ ] 🟥 Create new file: packages/desktop/e2e/project-window.spec.ts
  - [ ] 🟥 Create new file: packages/desktop/e2e/task-list-view.spec.ts
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **6.2: Unit Tests**
  - [ ] 🟥 ProjectWindowManager tests (window lifecycle, state tracking)
  - [ ] 🟥 ProjectWindow component tests
  - [ ] 🟥 TaskListView component tests
  - [ ] 🟥 TaskCardExpanded component tests
  - [ ] 🟥 Position management tests (BoardRepository)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **6.3: Manual Testing Checklist**
  - [ ] 🟥 Test on multiple monitors (window appears on correct screen)
  - [ ] 🟥 Test window behavior with different window manager settings
  - [ ] 🟥 Test keyboard navigation between windows
  - [ ] 🟥 Test accessibility (screen reader, keyboard-only)
  - [ ] 🟥 Test with many windows open (performance)
  - [ ] 🟥 Test rapid open/close cycles (no crashes/leaks)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **6.4: Edge Cases & Polish**
  - [ ] 🟥 Handle project deletion while window is open (close window)
  - [ ] 🟥 Handle SD removal while project window is open
  - [ ] 🟥 Handle task deletion while selected in project window
  - [ ] 🟥 Window title updates when project name changes
  - [ ] 🟥 Focus management (focus window when clicking task in main window)
  - [ ] 🟥 Keyboard shortcuts for window management
  - [ ] 🟥 Update PLAN.md

### Phase 7: Website Documentation Update

- [ ] 🟥 **7.1: Update Task Tracking Documentation**
  - [ ] 🟥 Update website/features/tasks-projects.md
  - [ ] 🟥 Add section on project windows
  - [ ] 🟥 Add screenshots of project window
  - [ ] 🟥 Document Kanban vs List view
  - [ ] 🟥 Document list view reordering
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.2: Update Feature List**
  - [ ] 🟥 Add "Multi-window project management" to feature list
  - [ ] 🟥 Update PLAN.md

---

## Deferred Items

(None - all requirements are in scope)

---

## Dependencies

```
Phase 1 (Plan Audit) ✅ Complete
    ↓
Phase 2 (Window Infrastructure)
    ↓
Phase 3 (Project Window UI)
    ↓
Phase 4 (Main Window Changes) ← Depends on Phase 2, 3
    ↓
Phase 5 (List View) ← Can start in parallel with Phase 4
    ↓
Phase 6 (Testing) ← Requires all above
    ↓
Phase 7 (Documentation) ← After testing complete
```

---

## Design Compliance

### Relevant ADRs

- **IPC Protocol** (`ADR/integration/ipc-protocol.md`) - New IPC methods for window management
  - Compliance: Will follow existing patterns for IPC handler/API structure
  - New endpoints: openProjectWindow, closeProjectWindow, get/set window state

- **Task CRDT Structure** (`ADR/task-crdt-structure.md`) - No changes to CRDT structure
  - Compliance: N/A - list positions stored in SQLite only (not synced via CRDT)

### Testing Strategy

From `ADR/testing/README.md`:

**Primary Strategies:**

1. **E2E Testing (Playwright)** - Window lifecycle, multi-window behavior, persistence
   - Files: `project-window.spec.ts`, `task-list-view.spec.ts`

2. **Unit Tests** - Window manager, components, position management
   - Files: Various `__tests__/` files

**Manual Testing Required:**

- Multi-monitor behavior
- Window manager compatibility
- Accessibility testing

---

## Risk Assessment

| Risk                                         | Likelihood | Impact | Mitigation                                                      |
| -------------------------------------------- | ---------- | ------ | --------------------------------------------------------------- |
| Window position bugs on multi-monitor setups | Medium     | Medium | Thorough manual testing on multi-monitor configs                |
| Memory leaks with many windows               | Low        | High   | Proper cleanup in window close handlers, test with many windows |
| Race conditions in window state sync         | Medium     | Medium | Careful IPC event ordering, add tests for rapid open/close      |
| List view performance with large task lists  | Low        | Medium | Virtual scrolling if needed (defer until proven issue)          |
| Keyboard navigation complexity               | Low        | Low    | Follow Electron window focus patterns                           |
| Existing E2E tests break                     | High       | Low    | Update tests that assume middle pane shows projects             |

---

## Technical Notes

### Window URL Strategy

Option: Reuse main App.tsx with query parameter

- URL: `index.html?projectWindow=<projectId>`
- App.tsx detects param and renders ProjectWindow instead of ThreePanelLayout
- Simpler than creating separate HTML file
- Shares all renderer setup (React, theme, etc.)

### Position Storage Strategy

List view positions stored in SQLite only (not in CRDT):

- **Rationale:** Task positions are user-preference, not data
- Similar to window bounds (local per-instance)
- Avoids sync conflicts when multiple users reorder same board
- **Trade-off:** Positions don't sync across devices (acceptable for this use case)

### Completed Items Behavior

Auto-move to bottom is triggered by state change:

- Listen to task state update events
- If new state is terminal: Move to completed section
- If old state was terminal, new is not: Move to active section
- Preserve relative ordering within each section

---

## File Locations

### New Files

- `packages/desktop/src/main/project-window-manager.ts` - Window lifecycle management
- `packages/desktop/src/main/__tests__/project-window-manager.test.ts`
- `packages/desktop/src/renderer/src/components/ProjectWindow/ProjectWindow.tsx`
- `packages/desktop/src/renderer/src/components/ProjectWindow/ProjectEmptyState.tsx`
- `packages/desktop/src/renderer/src/components/TaskListView/TaskListView.tsx`
- `packages/desktop/src/renderer/src/components/TaskListView/TaskCardExpanded.tsx`
- `packages/desktop/e2e/project-window.spec.ts`
- `packages/desktop/e2e/task-list-view.spec.ts`

### Modified Files

- `packages/desktop/src/main/index.ts` - Add ProjectWindowManager
- `packages/desktop/src/main/ipc/handlers/project-handlers.ts` - Add window IPC
- `packages/desktop/src/preload/api/project-api.ts` - Add window IPC
- `packages/desktop/src/renderer/src/App.tsx` - Detect projectWindow param, remove middle pane logic
- `packages/desktop/src/renderer/src/components/FolderPanel/ProjectsSection.tsx` - Change click handler
- `packages/desktop/src/main/database/schema.ts` - Add task_list_positions table
- `packages/desktop/src/main/database/board-repository.ts` - Add position methods
- `website/features/tasks-projects.md` - Document new window behavior

---

## Verification Checklist

Before marking feature complete:

- [ ] All automated tests pass (E2E + unit)
- [ ] CI passes (format, lint, typecheck, test)
- [ ] Manual verification completed (multi-monitor, accessibility)
- [ ] User has verified feature works as expected
- [ ] Website documentation updated with screenshots
- [ ] PLAN.md fully updated (all tasks marked complete)
