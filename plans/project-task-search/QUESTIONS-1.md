# Questions - Phase 1

## Relevant Design Documents

This feature is primarily a UI change. The following have been reviewed:

- **ADR/testing/README.md** - Testing strategy selection guide
- **ADR/integration/ipc-protocol.md** - Not needed (no IPC changes required)
- **ADR/storage/** - Not needed (no storage changes)

The existing infrastructure supports this feature without architectural changes.

## Existing Infrastructure Found

1. **Backend API exists**: `task.search(query, filter)` already supports:
   - Full-text search (FTS5) on task title and content
   - Slug-based search (e.g., "PROJ-123" or "123")
   - Filtering by project, state, type, etc.

2. **Hook exists**: `useSearchTasks(query, filter)` with built-in 300ms debouncing

3. **UI pattern exists**: `NotesListPanelHeader` has a search box implementation I can follow

## Questions for Clarification

### 1. Search Scope

The project window shows tasks for a single project. Should the search:

- **A) Search within current project only** (Recommended)
  - Filter results to tasks in this project
  - Consistent with the project window context

- **B) Search all tasks globally**
  - Could find tasks in other projects
  - Less intuitive in a project-specific window

A

### 2. Search Implementation

When user types in the search box:

- **A) Use server-side FTS search** (Recommended)
  - Uses existing `task.search()` API with `projectId` filter
  - Supports searching task content (description), not just titles
  - Supports slug-based search (e.g., "PROJ-123")
  - 300ms debounce built into `useSearchTasks` hook

- **B) Client-side filter only**
  - Filter already-loaded tasks by title
  - Faster for small projects but no content search
  - Would need to load all tasks first

A

### 3. Visual Integration

The search box should appear in the `ProjectWindowHeader`:

- **A) Add after project name, before "New Task" button** (Recommended)
  - Follows left-to-right reading order: name → search → actions
  - Similar to how search appears in other panels

- **B) Add at the far right after view toggle**
  - Less prominent

A

### 4. Clear Search Behavior

When should the search query be cleared?

- **A) Only explicit user action** (Recommended)
  - Clear button (X) in search field
  - Pressing Escape key
  - Search persists when switching view modes (Kanban ↔ List)

- **B) Clear on window close**
  - Don't persist search across window sessions
  - Each time window opens, search starts empty

I'm inclined to recommend (A) with an empty initial state (don't persist search query across app restarts, but keep it during the session).

A

## Verification Strategy

Based on ADR/testing/README.md, this is a **UI-only change**, so primary strategy is:

| Strategy           | Tests                           | Why                           |
| ------------------ | ------------------------------- | ----------------------------- |
| **Unit Tests**     | `useSearchTasks` integration    | Verify hook + API interaction |
| **E2E Playwright** | Project window search scenarios | Full user flow verification   |

### Automated Tests Planned

1. **Unit tests** (in `ProjectWindow/__tests__/`)
   - Search input appears and accepts text
   - Search triggers task filtering
   - Clear button clears search
   - Search works in both Kanban and List views

2. **E2E tests** (in `e2e/`)
   - Open project window, search for task, verify results
   - Search by title, verify filtering
   - Search by slug, verify result
   - Clear search, verify all tasks shown

### Manual Verification

| Check         | Why Manual?                       |
| ------------- | --------------------------------- |
| None expected | All verification can be automated |

## Website Documentation Check

The `website/features/tasks-projects.md` mentions "Full-text search across all task content" in the Performance section, but doesn't specifically document a search box in project windows.

**Question:** Should I update this documentation to mention the project window search feature?

- This is a minor enhancement to an existing feature
- It adds discoverability but may not warrant a dedicated section
