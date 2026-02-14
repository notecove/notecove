# Feature Implementation Plan: Project Task Search

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Add a search box to project windows that filters tasks using server-side FTS search scoped to the current project.

**Decisions Made:**

- Search within current project only
- Use server-side FTS search (`task.search` API with `projectId` filter)
- Search box placed after project name, before "New Task" button
- Clear only on explicit user action (clear button or Escape key)
- Empty initial state each session (not persisted)

## Design Compliance

**Documents Checked:**

- ADR/testing/README.md - Following UI-only testing strategy (unit + E2E)
- No IPC changes required - using existing `task.search` API
- No storage changes required

**No violations found.**

## Tasks

- [x] 🟩 **Step 1: Write failing tests for search UI in ProjectWindowHeader**
  - [x] 🟩 Create `ProjectWindowHeader.test.tsx` with search input tests
  - [x] 🟩 Test: search input renders
  - [x] 🟩 Test: search input accepts text and calls onSearchChange
  - [x] 🟩 Test: clear button appears when search has text
  - [x] 🟩 Test: clear button calls onClearSearch
  - [x] 🟩 Test: Escape key in search field calls onClearSearch
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 2: Implement search UI in ProjectWindowHeader**
  - [x] 🟩 Add searchQuery, onSearchChange, onClearSearch props
  - [x] 🟩 Add TextField with search icon placeholder
  - [x] 🟩 Add clear button (X icon) when search has text
  - [x] 🟩 Add Escape key handler to clear search
  - [x] 🟩 Style to match existing header layout
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 3: Write failing tests for ProjectWindow search state**
  - [x] 🟩 Update `ProjectWindow.test.tsx` with search state tests
  - [x] 🟩 Test: search state starts empty
  - [x] 🟩 Test: search state passed to header
  - [x] 🟩 Test: view mode toggle doesn't clear search
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 4: Implement search state in ProjectWindow**
  - [x] 🟩 Add searchQuery state
  - [x] 🟩 Pass searchQuery and handlers to ProjectWindowHeader
  - [x] 🟩 Pass searchQuery to TaskListView and ProjectKanbanView
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 5: Write failing tests for TaskListView with searchQuery**
  - [x] 🟩 Update `TaskListView.test.tsx`
  - [x] 🟩 Test: empty searchQuery uses useProjectTasks (all tasks)
  - [x] 🟩 Test: non-empty searchQuery uses useSearchTasks
  - [x] 🟩 Test: shows "No matching tasks" when search returns empty
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 6: Implement searchQuery in TaskListView**
  - [x] 🟩 Add searchQuery prop
  - [x] 🟩 Conditionally use useSearchTasks when query present
  - [x] 🟩 Add "No matching tasks" empty state
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 7: Write failing tests for ProjectKanbanView with searchQuery**
  - [x] 🟩 Create `ProjectKanbanView.test.tsx`
  - [x] 🟩 Test: empty searchQuery shows all tasks
  - [x] 🟩 Test: non-empty searchQuery filters tasks
  - [x] 🟩 Test: shows "No matching tasks" when search returns empty
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 8: Implement searchQuery in ProjectKanbanView**
  - [x] 🟩 Add searchQuery prop
  - [x] 🟩 Conditionally use useSearchTasks when query present
  - [x] 🟩 Add "No matching tasks" empty state
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 9: Handle selected task filtering**
  - [x] 🟩 Test: selected task is deselected when filtered out by search
  - [x] 🟩 Implement deselection logic in TaskListView and ProjectKanbanView
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 10: Add E2E tests for full search flow**
  - [x] 🟩 Added tests to `project-window.spec.ts` (new describe block)
  - [x] 🟩 Test: search input appears in project window
  - [x] 🟩 Test: search by title filters tasks
  - [x] 🟩 Test: clear search shows all tasks
  - [x] 🟩 Test: "No matching tasks" shown when search finds nothing
  - [x] 🟩 Test: search preserves across view mode toggle
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 11: Update website documentation**
  - [x] 🟩 Add search feature to tasks-projects.md Project Windows section
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

None

## Known Limitations

1. **Real-time updates during search**: `useSearchTasks` doesn't subscribe to task events. New/updated/deleted tasks won't appear in search results until user re-types or clears search. Acceptable for v1.

2. **Minimum query length**: Search requires 2+ characters. Single character shows all tasks (not filtered).

## Design Notes

### Component Changes

```
ProjectWindow (owns searchQuery state)
├── ProjectWindowHeader (receives searchQuery, onSearchChange, onClearSearch)
│   └── TextField (search input with clear button)
└── ResizableSplitter
    ├── ProjectKanbanView (receives searchQuery prop)
    │   └── Uses useSearchTasks when searchQuery.length >= 2
    └── TaskListView (receives searchQuery prop)
        └── Uses useSearchTasks when searchQuery.length >= 2
```

### API Usage

When `searchQuery` is empty or < 2 characters:

- Use existing `useProjectTasks(projectId)` - loads all tasks

When `searchQuery` has 2+ characters:

- Use `useSearchTasks(searchQuery, { projectId })` - FTS search scoped to project

### Empty States

- No tasks in project: "No tasks yet"
- Search returns no results: "No matching tasks"
