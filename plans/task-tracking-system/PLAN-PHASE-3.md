# Phase 3: Task Views (Desktop) - Detailed Plan

**Status:** 🟡 In Progress
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 2](./PLAN-PHASE-2.md)
**Patterns Reference:** [PHASE-3-PATTERNS.md](./PHASE-3-PATTERNS.md) - Implementation patterns discovered during exploration

---

## Overview

This phase builds the desktop UI for tasks:

- Task card component (visually distinct from notes)
- Task detail view with editor and comments
- Task relationships UI
- Folder view integration
- Project management UI in Settings
- Task search integration
- Full E2E test coverage

## Deferred from Phase 2

The following items were deferred from Phase 2 and completed at the start of this phase:

- [x] 🟢 **3.0.1: Export Repositories from index.ts** ✅ COMPLETED
  - [x] 🟢 Export TaskRepository from `packages/desktop/src/main/database/index.ts`
  - [x] 🟢 Export ProjectRepository from `packages/desktop/src/main/database/index.ts`
  - [x] 🟢 Update plan docs

- [x] 🟢 **3.0.2: Prevent Default Folder Deletion** ✅ COMPLETED
  - [x] 🟢 Add `getProjectsUsingFolderAsDefault` method to ProjectRepository
  - [x] 🟢 Add delegation method to SqliteDatabase
  - [x] 🟢 Add check in folder-handlers.ts handleDeleteFolder function
  - [x] 🟢 Return helpful error message with project names
  - [x] 🟢 Write test for folder deletion blocked by project default folder (2 tests added)
  - [x] 🟢 Update plan docs

- [x] 🟢 **3.0.3: Create IPC Handlers for Tasks** ✅ COMPLETED
  - [x] 🟢 Create `task-handlers.ts` with 20 handlers (CRUD, state changes, relationships)
  - [x] 🟢 Create `project-handlers.ts` with 18 handlers (CRUD, state/type config)
  - [x] 🟢 Register handlers in `index.ts`
  - [x] 🟢 Create preload API: `task-api.ts` and `project-api.ts`
  - [x] 🟢 Update plan docs

**Files created for deferred items:**

- `packages/desktop/src/main/ipc/handlers/task-handlers.ts`
- `packages/desktop/src/main/ipc/handlers/project-handlers.ts`
- `packages/desktop/src/preload/api/task-api.ts`
- `packages/desktop/src/preload/api/project-api.ts`

---

## 3.1: Task Card Component ✅ COMPLETED

**Goal:** Create a task card that is visually distinct from note cards.

### 3.1.1: Design Task Card Layout ✅ COMPLETED

Task card shows:

- Title (with truncation, 2 lines max)
- Project slug (e.g., "myproj-abc") in monospace
- State indicator (colored dot + left border accent)
- Priority indicator (5 bars, color-coded by priority level)
- Type badge (Chip component)
- Background color tint (from TASK_COLORS)
- Blocking indicator (warning icon with tooltip)
- Child count badge (icon + count)
- Modified date (relative time formatting)

### 3.1.2: Create TaskCard Component ✅ COMPLETED

Created `packages/desktop/src/renderer/src/components/TaskCard/TaskCard.tsx`:

- Uses MUI components (Box, Typography, Chip, Tooltip)
- Uses sx prop for styling (follows codebase patterns)
- State color shown via left border accent (3px)
- Background tint from task color (10% opacity)
- Responsive hover states

### 3.1.3: Create PriorityIndicator Component ✅ COMPLETED

Created `packages/desktop/src/renderer/src/components/TaskCard/PriorityIndicator.tsx`:

- 5 bars that fill based on priority level
- Color-coded: gray(1), blue(2), yellow(3), orange(4), red(5)
- Supports small and medium sizes
- Accessible with role="img" and aria-label

### 3.1.4: Differentiate from Note Cards ✅ COMPLETED

- Left border accent (3px colored) distinguishes from notes
- State color dot in header
- Type badge (notes don't have types)
- Priority indicator (notes don't have priorities)

### 3.1.5: Write Component Tests ✅ COMPLETED

Created test files with 25 passing tests:

- `TaskCard.test.tsx` - 19 tests
- `PriorityIndicator.test.tsx` - 6 tests

Tests cover:

- [x] 🟢 Renders task title
- [x] 🟢 Renders "Untitled Task" for empty title
- [x] 🟢 Renders state with correct color
- [x] 🟢 Renders priority indicator
- [x] 🟢 Renders type badge when set
- [x] 🟢 Hides type badge when null
- [x] 🟢 Renders blocking indicator when blocked
- [x] 🟢 Hides blocking indicator when not blocked
- [x] 🟢 Renders child count when has children
- [x] 🟢 Uses singular "subtask" for count of 1
- [x] 🟢 Hides child count when zero
- [x] 🟢 Click handler called
- [x] 🟢 Double-click handler called
- [x] 🟢 Context menu handler called
- [x] 🟢 Selected styling applied
- [x] 🟢 Slug displayed in monospace
- [x] 🟢 Relative time formatting

### 3.1.6: Write E2E Tests → MOVED TO 3.5.5

E2E tests require tasks to be visible in the UI, so they are consolidated in section 3.5.5 after folder view integration.

**Files created:**

- `packages/desktop/src/renderer/src/components/TaskCard/TaskCard.tsx`
- `packages/desktop/src/renderer/src/components/TaskCard/PriorityIndicator.tsx`
- `packages/desktop/src/renderer/src/components/TaskCard/index.ts`
- `packages/desktop/src/renderer/src/components/TaskCard/__tests__/TaskCard.test.tsx`
- `packages/desktop/src/renderer/src/components/TaskCard/__tests__/PriorityIndicator.test.tsx`

---

## 3.2: Task Detail View

**Goal:** Create the task detail panel with all task metadata and editor.

**Status:** 🟡 In Progress

### 3.2.1: Create Hooks and Main Component ✅ COMPLETED

Created React hooks in `packages/desktop/src/renderer/src/hooks/useTasks.ts`:

- `useTask(taskId)` - Fetch single task with real-time updates
- `useFolderTasks(folderId)` - Fetch tasks in a folder
- `useProjectTasks(projectId, filter?)` - Fetch tasks in a project
- `useSearchTasks(query, filter?)` - Search tasks with debounce
- `useChildTasks(parentTaskId)` - Fetch child tasks
- `useBlockingTasks(taskId)` - Fetch blockers
- `useBlockedByTasks(taskId)` - Fetch tasks blocked by this one
- `useProject(projectId)` - Fetch single project
- `useProjects(includeDeleted?)` - Fetch all projects
- `useProjectStates(projectId)` - Fetch project states with CRUD helpers
- `useProjectTypes(projectId)` - Fetch project types with CRUD helpers

Created `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx`:

- Main container component
- Uses hooks for task, project, states, types
- Shows loading spinner while fetching
- Shows error alert on failure
- Renders header, metadata, and placeholder sections

- [x] 🟢 Create `TaskDetailPanel.tsx` main component
- [x] 🟢 Create `useTask` hook for fetching task data
- [x] 🟢 Create `useProject` hook for project data
- [x] 🟢 Create `useProjectStates` and `useProjectTypes` hooks
- [x] 🟢 Handle loading and error states
- [x] 🟢 Update plan docs

### 3.2.2: Create TaskDetailHeader Component ✅ COMPLETED

Created `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailHeader.tsx`:

- Displays task slug (project prefix + short ID) in monospace
- Copy slug button with clipboard API and snackbar feedback
- Project name display
- Created and modified timestamps with locale formatting
- Close button (optional)

- [x] 🟢 Create `TaskDetailHeader.tsx`
- [x] 🟢 Display full slug with copy button
- [x] 🟢 Display created timestamp
- [x] 🟢 Display modified timestamp
- [x] 🟢 Close button
- [x] 🟢 Update plan docs

### 3.2.3: Create TaskDetailMetadata Component ✅ COMPLETED

Created `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailMetadata.tsx`:

- Task title display
- State dropdown with color indicators and terminal badges
- Type dropdown with icons
- Priority selector using PriorityIndicator component (clickable 1-5 options)
- Color display (simplified - shows current color)
- Current state badge with color dot
- All changes call onUpdate prop to trigger API updates

Deferred to 3.4 (Task Relationships UI):

- TaskSelector component for parent selection (needed for relationships section)

Deferred to 3.7 (Project Management UI):

- Full ColorPicker component with predefined palette (needed for state/type config)

- [x] 🟢 Create `TaskDetailMetadata.tsx`
- [x] 🟢 Reuse `PriorityIndicator` component for selection
- [x] 🟢 Wire up `onUpdate` to API calls
- [x] 🟢 Update plan docs
- [ ] 🟡 Create `ColorPicker` component (deferred to 3.7)
- [ ] 🟡 Create `TaskSelector` component (deferred to 3.4)

### 3.2.4: Create TaskDetailEditor Component

```typescript
function TaskDetailEditor({ taskId, content }: Props) {
  // Reuse existing TipTap editor
  // Same CRDT/Yjs binding as note editor
  // Same real-time collaboration

  const { doc, provider } = useTaskDoc(taskId);

  return (
    <div className="task-detail-editor">
      <TipTapEditor
        doc={doc}
        provider={provider}
        placeholder="Add task description..."
      />
    </div>
  );
}
```

- [ ] 🟥 Create `TaskDetailEditor.tsx`
- [ ] 🟥 Reuse existing `TipTapEditor` component
- [ ] 🟥 Create `useTaskDoc` hook (same pattern as note doc)
- [ ] 🟥 Ensure real-time collaboration works
- [ ] 🟥 Handle image insertion
- [ ] 🟥 Update plan docs

### 3.2.5: Write Component Tests

- [ ] 🟥 Test detail panel renders all sections
- [ ] 🟥 Test state selector updates task
- [ ] 🟥 Test priority selector updates task
- [ ] 🟥 Test color picker updates task
- [ ] 🟥 Test parent task selector works
- [ ] 🟥 Test copy slug button works
- [ ] 🟥 Test timestamps display correctly
- [ ] 🟥 Update plan docs

### 3.2.6: Write E2E Tests → MOVED TO 3.5.5

E2E tests require tasks to be visible in the UI, so they are consolidated in section 3.5.5 after folder view integration.

### 3.2 Files Created/Modified

**Hooks:**

- `packages/desktop/src/renderer/src/hooks/useTasks.ts` - All task and project hooks

**Components:**

- `packages/desktop/src/renderer/src/components/TaskDetailPanel/index.ts`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailHeader.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailMetadata.tsx`

**Tests (20 passing):**

- `packages/desktop/src/renderer/src/components/TaskDetailPanel/__tests__/TaskDetailHeader.test.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/__tests__/TaskDetailMetadata.test.tsx`

**Types:**

- `packages/desktop/src/renderer/src/types/electron.d.ts` - Added TaskCache, TaskFilter, ProjectCache, StateConfig, TypeConfig exports

---

## 3.3: Task Comments Section ✅ COMPLETED

**Goal:** Create dedicated comments section below task description.

**Status:** 🟢 Completed

### Implementation Summary

Created a simplified comment system for tasks:

**Components:**

- `TaskCommentsSection.tsx` - Main component with comment list and input
- `useTaskComments.ts` - Hook for fetching/managing task comments

**Approach:**

- Reused existing comment API with taskId as the identifier (in place of noteId)
- Document-level comments (empty anchor data, no originalText)
- Reused existing comment components: CommentContent, ReactionPicker, ReactionDisplay, MentionAutocomplete

**Features:**

- Add/edit/delete comments
- Reply to comments
- Reactions with emoji picker
- @-mention autocomplete
- Resolve/unresolve threads
- Show/hide resolved comments toggle

**Files Created:**

- `packages/desktop/src/renderer/src/components/TaskCommentsSection/index.ts`
- `packages/desktop/src/renderer/src/components/TaskCommentsSection/TaskCommentsSection.tsx`
- `packages/desktop/src/renderer/src/components/TaskCommentsSection/useTaskComments.ts`
- `packages/desktop/src/renderer/src/components/TaskCommentsSection/__tests__/TaskCommentsSection.test.tsx` (13 passing tests)

**Integration:**

- Updated TaskDetailPanel to include TaskCommentsSection

- [x] 🟢 Create `TaskCommentsSection.tsx`
- [x] 🟢 Create `useTaskComments` hook
- [x] 🟢 Reuse existing comment components
- [x] 🟢 Default new comments to document-level anchor
- [x] 🟢 Style as dedicated section below editor
- [x] 🟢 Write unit tests (13 tests)
- [x] 🟢 Update plan docs

### 3.3.4: Write E2E Tests → MOVED TO 3.5.5

E2E tests require tasks to be visible in the UI, so they are consolidated in section 3.5.5 after folder view integration.

---

## 3.4: Task Relationships UI ✅ COMPLETED

**Goal:** Display and manage task relationships.

**Status:** 🟢 Completed

**Deferred items from 3.2:**

- [ ] 🟥 Create `TaskSelector` component for parent selection (from 3.2.3) - Deferred to 3.6 (Create task flow) where parent selection is needed

### 3.4.1: Create TaskRelationshipsSection Component ✅ COMPLETED

Added new hooks to `packages/desktop/src/renderer/src/hooks/useTasks.ts`:

- `useParentTask(taskId)` - Fetch parent task with real-time updates
- `useDiscoveredFromTasks(taskId)` - Fetch discovered-from tasks with add/remove methods
- Enhanced `useBlockingTasks` with `addBlocker` and `removeBlocker` methods

Created `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/`:

- `TaskRelationshipsSection.tsx` - Main component showing all relationships
- `RelationshipGroup.tsx` - Collapsible group with label, count, and add button
- `TaskLink.tsx` - Clickable task reference with state dot, slug, title
- `TaskPickerDialog.tsx` - Dialog for selecting tasks to add as blockers/discovered-from
- `index.ts` - Exports

Integrated into `TaskDetailPanel.tsx` replacing placeholder.

```typescript
function TaskRelationshipsSection({ taskId }: { taskId: UUID }) {
  const { task } = useTask(taskId);
  const { parent } = useParentTask(taskId);
  const { children } = useChildTasks(taskId);
  const { blockers } = useBlockingTasks(taskId);
  const { discoveredFrom } = useDiscoveredFromTasks(taskId);
  const { hasCircular } = useCircularBlockingCheck(taskId);

  return (
    <div className="task-relationships">
      {hasCircular && (
        <Alert severity="warning">
          Circular blocking detected. This task is part of a blocking cycle.
        </Alert>
      )}

      {parent && (
        <RelationshipGroup label="Parent Task">
          <TaskLink task={parent} />
        </RelationshipGroup>
      )}

      {children.length > 0 && (
        <RelationshipGroup label="Subtasks">
          {children.map(child => (
            <TaskLink key={child.id} task={child} />
          ))}
        </RelationshipGroup>
      )}

      <RelationshipGroup
        label="Blocked By"
        onAdd={() => openBlockerPicker()}
      >
        {blockers.map(blocker => (
          <TaskLink
            key={blocker.id}
            task={blocker}
            onRemove={() => removeBlocker(blocker.id)}
          />
        ))}
      </RelationshipGroup>

      <RelationshipGroup
        label="Discovered From"
        onAdd={() => openDiscoveredFromPicker()}
      >
        {discoveredFrom.map(source => (
          <TaskLink
            key={source.id}
            task={source}
            onRemove={() => removeDiscoveredFrom(source.id)}
          />
        ))}
      </RelationshipGroup>
    </div>
  );
}
```

- [x] 🟢 Create `TaskRelationshipsSection.tsx`
- [x] 🟢 Create `RelationshipGroup` component
- [x] 🟢 Create `TaskLink` component (clickable, navigates to task)
- [x] 🟢 Show circular blocking warning (placeholder for backend circular check)
- [x] 🟢 Allow adding/removing blockers
- [x] 🟢 Allow adding/removing discovered-from
- [x] 🟢 Update plan docs

### 3.4.2: Create Task Picker Dialog ✅ COMPLETED

```typescript
function TaskPickerDialog({
  projectId,
  excludeTaskIds,
  onSelect,
  onClose,
}: Props) {
  const [search, setSearch] = useState('');
  const { tasks } = useSearchTasks(projectId, search);

  const filteredTasks = tasks.filter(
    t => !excludeTaskIds.includes(t.id)
  );

  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>Select Task</DialogTitle>
      <DialogContent>
        <TextField
          value={search}
          onChange={setSearch}
          placeholder="Search tasks..."
        />
        <List>
          {filteredTasks.map(task => (
            <ListItem
              key={task.id}
              onClick={() => onSelect(task.id)}
            >
              <TaskCard task={task} compact />
            </ListItem>
          ))}
        </List>
      </DialogContent>
    </Dialog>
  );
}
```

- [x] 🟢 Create `TaskPickerDialog.tsx`
- [x] 🟢 Implement task search within project
- [x] 🟢 Exclude current task and already-selected tasks
- [x] 🟢 Show compact task cards in list
- [x] 🟢 Update plan docs

### 3.4.3: Write Tests ✅ COMPLETED

**24 passing tests** in `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/__tests__/TaskRelationshipsSection.test.tsx`

Tests for TaskLink:

- Renders task slug and title
- Shows state indicator dot
- Shows completed chip for terminal tasks
- Applies strikethrough for completed tasks
- Calls onClick when clicked
- Shows remove button when onRemove provided
- Calls onRemove when remove button clicked
- Shows untitled task for missing title

Tests for RelationshipGroup:

- Renders label
- Shows count badge when provided
- Shows add button when onAdd provided
- Calls onAdd when add button clicked
- Shows empty message when count is 0
- Hides group when empty and showEmpty is false
- Can be collapsed when collapsible

Tests for TaskRelationshipsSection:

- Renders relationships section title
- Shows parent task when present
- Shows subtasks when present
- Shows blockers when present
- Shows empty message for no blockers
- Calls onTaskClick when related task clicked
- Opens picker when add blocker clicked
- Removes blocker when remove clicked
- Returns null when task is not found

- [x] 🟢 Test parent task link is clickable
- [x] 🟢 Test children list renders
- [x] 🟢 Test adding blocker
- [x] 🟢 Test removing blocker
- [x] 🟢 Test circular warning displays (placeholder, as circular detection needs backend)
- [x] 🟢 Update plan docs

### 3.4.4: Write E2E Tests → MOVED TO 3.5.5

E2E tests require tasks to be visible in the UI, so they are consolidated in section 3.5.5 after folder view integration.

### 3.4 Files Created/Modified

**Hooks:**

- `packages/desktop/src/renderer/src/hooks/useTasks.ts` - Added useParentTask, useDiscoveredFromTasks, enhanced useBlockingTasks

**Components:**

- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/index.ts`
- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/TaskRelationshipsSection.tsx`
- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/RelationshipGroup.tsx`
- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/TaskLink.tsx`
- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/TaskPickerDialog.tsx`

**Tests (24 passing):**

- `packages/desktop/src/renderer/src/components/TaskRelationshipsSection/__tests__/TaskRelationshipsSection.test.tsx`

**Integration:**

- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx` - Added TaskRelationshipsSection

---

## 3.5: Folder View Integration ✅ COMPLETED

**Goal:** Mix tasks with notes in folder view with filtering.

**Status:** 🟢 Completed

### Implementation Summary

Instead of creating a separate FolderViewToolbar component, the view filter functionality was integrated directly into NotesListPanel for simplicity. This provides all the filtering capability while minimizing component proliferation.

### 3.5.1: Update NotesListPanel Component ✅ COMPLETED

Modified `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx`:

- Added `useFolderTasks` hook to fetch tasks for the selected folder
- Added `viewFilter` state ('all' | 'notes' | 'tasks')
- Added `selectedTaskId` and `onTaskSelect` props for task selection
- Added ToggleButtonGroup with All/Notes/Tasks filter buttons
- Tasks rendered using TaskCard component below notes
- Divider between notes and tasks when both are present
- Dynamic header showing "Items (X)", "Notes (X)", or "Tasks (X)" based on filter
- Task click clears note selection and calls onTaskSelect
- Special folders (all-notes, recently-deleted) hide filter toggle and only show notes

- [x] 🟢 Modify NotesListPanel to include tasks
- [x] 🟢 Use existing useFolderTasks hook to fetch tasks
- [x] 🟢 Add filter state (all/notes/tasks)
- [x] 🟢 Add task selection support
- [x] 🟢 Update plan docs

### 3.5.2: View Filter Toggle (Integrated into NotesListPanel) ✅ COMPLETED

Implemented inline in NotesListPanel using MUI ToggleButtonGroup:

```typescript
<ToggleButtonGroup
  value={viewFilter}
  exclusive
  onChange={(_e, newValue) => { if (newValue) setViewFilter(newValue); }}
  size="small"
  fullWidth
>
  <ToggleButton value="all">All</ToggleButton>
  <ToggleButton value="notes"><NoteIcon /> Notes ({notes.length})</ToggleButton>
  <ToggleButton value="tasks"><TaskIcon /> Tasks ({tasks.length})</ToggleButton>
</ToggleButtonGroup>
```

- [x] 🟢 Implement filter toggle (all/notes/tasks)
- [x] 🟢 Show item counts on each filter button
- [x] 🟢 Hide toggle for special folders (all-notes, recently-deleted)
- [x] 🟢 Update plan docs

### 3.5.3: Make Timestamps Filterable ✅ COMPLETED

Implemented date filter dropdown with preset time ranges:

**Implementation:**
- Added `DateFilter` type with presets: 'any', 'today', 'week', 'month', 'quarter'
- Added `getDateFilterCutoff()` helper function
- Added date filter state and `useMemo` for filtering notes and tasks
- Added MUI `Select` component with preset options
- Updated empty state messages to indicate date filter applied
- Works for all folders (including special folders)

**UI:**
```tsx
<FormControl size="small" fullWidth sx={{ mb: 1.5 }}>
  <InputLabel id="date-filter-label">Modified</InputLabel>
  <Select value={dateFilter} label="Modified" onChange={...}>
    <MenuItem value="any">Any time</MenuItem>
    <MenuItem value="today">Today</MenuItem>
    <MenuItem value="week">Last 7 days</MenuItem>
    <MenuItem value="month">Last 30 days</MenuItem>
    <MenuItem value="quarter">Last 90 days</MenuItem>
  </Select>
</FormControl>
```

- [x] 🟢 Add date filter state and presets
- [x] 🟢 Implement filtering for notes and tasks
- [x] 🟢 Add date filter dropdown UI
- [x] 🟢 Update empty state messages for date filter
- [x] 🟢 Write tests (5 tests added)

### 3.5.4: Write Tests ✅ COMPLETED

Added 9 Task Integration tests to `NotesListPanel.test.tsx`:

- [x] 🟢 Test folder shows both notes and tasks
- [x] 🟢 Test view filter toggle appears for regular folders
- [x] 🟢 Test view filter hidden for all-notes folder
- [x] 🟢 Test view filter hidden for recently-deleted folder
- [x] 🟢 Test tasks not fetched for special folders
- [x] 🟢 Test task selection callback
- [x] 🟢 Test note selection cleared on task click
- [x] 🟢 Test task count in header
- [x] 🟢 Test divider between notes and tasks
- [x] 🟢 Update plan docs

### 3.5 Files Created/Modified

**Components modified:**

- `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` - Added task integration with useFolderTasks, view filter toggle, task selection, and TaskCard rendering

**Types:**

- `packages/desktop/src/renderer/src/types/electron.d.ts` - Updated TaskCache.color to use TaskColor type (from @notecove/shared)

**Tests:**

- `packages/desktop/src/renderer/src/components/NotesListPanel/__tests__/NotesListPanel.test.tsx` - Added 9 Task Integration tests, added task mock API setup

---

### 3.5.5: Write E2E Tests (Consolidated)

**Note:** This section consolidates all E2E tests deferred from earlier sections (3.1, 3.2, 3.3, 3.4) since E2E tests require tasks to be visible in the UI.

**Folder View E2E Tests:**

- [ ] 🟥 E2E test: folder view shows tasks alongside notes
- [ ] 🟥 E2E test: filter to tasks only
- [ ] 🟥 E2E test: filter to notes only
- [ ] 🟥 E2E test: sort by priority

**Task Card E2E Tests (from 3.1.6):**

- [ ] 🟥 E2E test: task card displays correctly (state dot, slug, title, priority)
- [ ] 🟥 E2E test: blocking indicator shows when task has blockers
- [ ] 🟥 E2E test: child count badge shows for parent tasks

**Task Detail E2E Tests (from 3.2.6):**

- [ ] 🟥 E2E test: task detail panel shows all metadata
- [ ] 🟥 E2E test: changing state updates task
- [ ] 🟥 E2E test: changing priority updates task
- [ ] 🟥 E2E test: description editing syncs
- [ ] 🟥 E2E test: timestamps display correctly

**Task Comments E2E Tests (from 3.3.4):**

- [ ] 🟥 E2E test: add comment to task
- [ ] 🟥 E2E test: reply to comment
- [ ] 🟥 E2E test: add reaction to comment

**Task Relationships E2E Tests (from 3.4.4):**

- [ ] 🟥 E2E test: navigate to parent task
- [ ] 🟥 E2E test: add blocking task via picker
- [ ] 🟥 E2E test: remove blocking task
- [ ] 🟥 E2E test: circular blocking warning shows

- [ ] 🟥 Update plan docs

---

## 3.6: Create Task Flow

**Goal:** Add UI for creating new tasks.

**Deferred items from 3.4:**

- [ ] 🟥 Create `TaskSelector` component for parent selection (from 3.2.3 via 3.4)

### 3.6.1: Add New Task Button

```typescript
// In FolderView or global action area
<Button
  startIcon={<AddTaskIcon />}
  onClick={() => setShowCreateDialog(true)}
>
  New Task
</Button>
```

- [ ] 🟥 Add "New Task" button to folder view toolbar
- [ ] 🟥 Add keyboard shortcut (e.g., Ctrl+Shift+T)
- [ ] 🟥 Update plan docs

### 3.6.2: Create CreateTaskDialog Component

```typescript
function CreateTaskDialog({ folderId, onClose }: Props) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<UUID | null>(null);
  const [targetFolderId, setTargetFolderId] = useState(folderId);

  const { projects } = useProjects();

  const handleCreate = async () => {
    const task = await createTask({
      title,
      projectId: projectId!,
      folderId: targetFolderId,
    });
    onClose(task);
  };

  return (
    <Dialog open onClose={() => onClose(null)}>
      <DialogTitle>Create Task</DialogTitle>
      <DialogContent>
        <TextField
          label="Title"
          value={title}
          onChange={setTitle}
          autoFocus
        />
        <Select
          label="Project"
          value={projectId}
          onChange={setProjectId}
          options={projects.map(p => ({ value: p.id, label: p.name }))}
          required
        />
        <FolderSelector
          label="Folder"
          value={targetFolderId}
          onChange={setTargetFolderId}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={() => onClose(null)}>Cancel</Button>
        <Button
          onClick={handleCreate}
          disabled={!title.trim() || !projectId}
          variant="contained"
        >
          Create
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

- [ ] 🟥 Create `CreateTaskDialog.tsx`
- [ ] 🟥 Title field (required)
- [ ] 🟥 Project selector (required)
- [ ] 🟥 Folder selector (defaults to current folder or project default)
- [ ] 🟥 Initial state is first non-terminal state
- [ ] 🟥 Navigate to new task after creation
- [ ] 🟥 Update plan docs

### 3.6.3: Write Tests

- [ ] 🟥 Test dialog renders
- [ ] 🟥 Test create button disabled without project
- [ ] 🟥 Test create creates task and closes
- [ ] 🟥 Update plan docs

### 3.6.4: Write E2E Tests

- [ ] 🟥 E2E test: create task from folder view
- [ ] 🟥 E2E test: new task appears in list
- [ ] 🟥 E2E test: new task has correct initial state
- [ ] 🟥 Update plan docs

---

## 3.7: Project Management UI

**Goal:** Add project management to Settings panel.

**Deferred items from 3.2:**

- [ ] 🟥 Create `ColorPicker` component with predefined palette (from 3.2.3)

### 3.7.1: Create ProjectsSettings Component

```typescript
function ProjectsSettings() {
  const { projects, loading } = useProjects();
  const [selectedProject, setSelectedProject] = useState<UUID | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  return (
    <div className="projects-settings">
      <div className="projects-settings__header">
        <h2>Projects</h2>
        <Button onClick={() => setShowCreateDialog(true)}>
          Create Project
        </Button>
      </div>

      <List>
        {projects.map(project => (
          <ListItem
            key={project.id}
            selected={selectedProject === project.id}
            onClick={() => setSelectedProject(project.id)}
          >
            <ListItemText
              primary={project.name}
              secondary={project.slugPrefix}
            />
            {project.deleted && <Chip label="Archived" size="small" />}
          </ListItem>
        ))}
      </List>

      {selectedProject && (
        <ProjectSettingsPanel projectId={selectedProject} />
      )}

      {showCreateDialog && (
        <CreateProjectDialog onClose={() => setShowCreateDialog(false)} />
      )}
    </div>
  );
}
```

- [ ] 🟥 Add "Projects" section to Settings
- [ ] 🟥 Create `ProjectsSettings.tsx`
- [ ] 🟥 List all projects with archived indicator
- [ ] 🟥 Show selected project settings
- [ ] 🟥 Update plan docs

### 3.7.2: Create CreateProjectDialog Component

```typescript
function CreateProjectDialog({ onClose }: Props) {
  const [name, setName] = useState('');
  const [slugPrefix, setSlugPrefix] = useState('');
  const [slugError, setSlugError] = useState<string | null>(null);

  const handleSlugChange = (value: string) => {
    const normalized = value.toLowerCase();
    setSlugPrefix(normalized);

    if (!SLUG_PREFIX_REGEX.test(normalized) && normalized.length > 0) {
      setSlugError('Use lowercase letters, numbers, and underscores only. No hyphens.');
    } else {
      setSlugError(null);
    }
  };

  return (
    <Dialog open onClose={onClose}>
      <DialogTitle>Create Project</DialogTitle>
      <DialogContent>
        <TextField
          label="Project Name"
          value={name}
          onChange={setName}
          placeholder="My Project"
        />
        <TextField
          label="Slug Prefix"
          value={slugPrefix}
          onChange={handleSlugChange}
          placeholder="myproj"
          error={!!slugError}
          helperText={slugError || 'Used in task IDs (e.g., myproj-abc123)'}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={handleCreate} disabled={!name || !slugPrefix || !!slugError}>
          Create
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

- [ ] 🟥 Create `CreateProjectDialog.tsx`
- [ ] 🟥 Name field with validation
- [ ] 🟥 Slug prefix field with live validation
- [ ] 🟥 Show slug prefix rules
- [ ] 🟥 Update plan docs

### 3.7.3: Create ProjectSettingsPanel Component

```typescript
function ProjectSettingsPanel({ projectId }: Props) {
  const { project } = useProject(projectId);
  const { states, addState, updateState, removeState, reorderStates } = useProjectStates(projectId);
  const { types, addType, updateType, removeType, reorderTypes } = useProjectTypes(projectId);

  return (
    <div className="project-settings-panel">
      <TextField
        label="Project Name"
        value={project.name}
        onChange={(name) => updateProject(projectId, { name })}
      />

      <FolderSelector
        label="Default Folder"
        value={project.defaultFolderId}
        onChange={(folderId) => updateProject(projectId, { defaultFolderId: folderId })}
      />

      <Divider />

      <StateConfigList
        states={states}
        onAdd={addState}
        onUpdate={updateState}
        onRemove={removeState}
        onReorder={reorderStates}
      />

      <Divider />

      <TypeConfigList
        types={types}
        onAdd={addType}
        onUpdate={updateType}
        onRemove={removeType}
        onReorder={reorderTypes}
      />

      <Divider />

      {project.deleted ? (
        <Button onClick={() => restoreProject(projectId)}>
          Restore Project
        </Button>
      ) : (
        <Button color="error" onClick={() => archiveProject(projectId)}>
          Archive Project
        </Button>
      )}
    </div>
  );
}
```

- [ ] 🟥 Create `ProjectSettingsPanel.tsx`
- [ ] 🟥 Edit project name
- [ ] 🟥 Edit default folder
- [ ] 🟥 State configuration section
- [ ] 🟥 Type configuration section
- [ ] 🟥 Archive/restore buttons
- [ ] 🟥 Update plan docs

### 3.7.4: Create StateConfigList Component

```typescript
function StateConfigList({ states, onAdd, onUpdate, onRemove, onReorder }: Props) {
  return (
    <div className="state-config-list">
      <h3>States</h3>

      <DraggableList onReorder={onReorder}>
        {states.map(state => (
          <DraggableItem key={state.id} id={state.id}>
            <ColorPicker
              value={state.color}
              onChange={(color) => onUpdate(state.id, { color })}
            />
            <TextField
              value={state.name}
              onChange={(name) => onUpdate(state.id, { name })}
            />
            <Checkbox
              checked={state.isTerminal}
              onChange={(isTerminal) => onUpdate(state.id, { isTerminal })}
              label="Terminal"
            />
            <IconButton
              icon="delete"
              onClick={() => onRemove(state.id)}
              disabled={states.length <= 1}
            />
          </DraggableItem>
        ))}
      </DraggableList>

      <Button onClick={() => onAdd({ name: 'New State', color: '#888888', isTerminal: false })}>
        Add State
      </Button>
    </div>
  );
}
```

- [ ] 🟥 Create `StateConfigList.tsx`
- [ ] 🟥 Drag-and-drop reordering
- [ ] 🟥 Color picker per state
- [ ] 🟥 Terminal checkbox
- [ ] 🟥 Add/remove states
- [ ] 🟥 Prevent removing last state
- [ ] 🟥 Update plan docs

### 3.7.5: Write E2E Tests

- [ ] 🟥 E2E test: create new project
- [ ] 🟥 E2E test: edit project name
- [ ] 🟥 E2E test: add new state
- [ ] 🟥 E2E test: reorder states
- [ ] 🟥 E2E test: archive project
- [ ] 🟥 E2E test: restore project
- [ ] 🟥 Update plan docs

---

## 3.8: Task Search

**Goal:** Integrate tasks into search results.

### 3.8.1: Update Search Results

```typescript
// In SearchResults component
function SearchResults({ query }: Props) {
  const { results, loading } = useSearch(query);

  return (
    <div className="search-results">
      {results.map(result => (
        result.type === 'task'
          ? <TaskSearchResult key={result.id} task={result} query={query} />
          : <NoteSearchResult key={result.id} note={result} query={query} />
      ))}
    </div>
  );
}
```

- [ ] 🟥 Update `useSearch` hook to include tasks
- [ ] 🟥 Create `TaskSearchResult` component
- [ ] 🟥 Show task-specific info (state, project, priority)
- [ ] 🟥 Highlight matching text
- [ ] 🟥 Update plan docs

### 3.8.2: Write E2E Tests

- [ ] 🟥 E2E test: search finds tasks
- [ ] 🟥 E2E test: search result shows task info
- [ ] 🟥 E2E test: clicking result opens task
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

- `packages/desktop/src/renderer/src/components/TaskCard/TaskCard.tsx`
- `packages/desktop/src/renderer/src/components/TaskCard/PriorityIndicator.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailHeader.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailMetadata.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailEditor.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskCommentsSection.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskRelationshipsSection.tsx`
- `packages/desktop/src/renderer/src/components/TaskPickerDialog/TaskPickerDialog.tsx`
- `packages/desktop/src/renderer/src/components/FolderViewToolbar/FolderViewToolbar.tsx`
- `packages/desktop/src/renderer/src/components/CreateTaskDialog/CreateTaskDialog.tsx`
- `packages/desktop/src/renderer/src/components/ProjectsSettings/ProjectsSettings.tsx`
- `packages/desktop/src/renderer/src/components/ProjectsSettings/CreateProjectDialog.tsx`
- `packages/desktop/src/renderer/src/components/ProjectsSettings/ProjectSettingsPanel.tsx`
- `packages/desktop/src/renderer/src/components/ProjectsSettings/StateConfigList.tsx`
- `packages/desktop/src/renderer/src/components/ProjectsSettings/TypeConfigList.tsx`
- Plus test files and E2E specs

Files to modify:

- `packages/desktop/src/renderer/src/components/FolderView/FolderView.tsx`
- `packages/desktop/src/renderer/src/components/Settings/Settings.tsx`
- `packages/desktop/src/renderer/src/components/SearchResults/SearchResults.tsx`

---

## Technical Debt

### Refactor electron.d.ts into smaller parts

**Status:** 🟥 Pending

The file `packages/desktop/src/renderer/src/types/electron.d.ts` has grown large with the addition of task and project types. Refactor into smaller, domain-specific type files:

- [ ] 🟥 Create `types/electron/note-types.ts` - Note, History, Tag, Link types
- [ ] 🟥 Create `types/electron/folder-types.ts` - Folder types
- [ ] 🟥 Create `types/electron/sync-types.ts` - Sync, Polling, Recovery types
- [ ] 🟥 Create `types/electron/task-types.ts` - Task, TaskCache, TaskFilter types
- [ ] 🟥 Create `types/electron/project-types.ts` - Project, StateConfig, TypeConfig types
- [ ] 🟥 Create `types/electron/comment-types.ts` - Comment, Mention, User types
- [ ] 🟥 Create `types/electron/app-types.ts` - App, Config, Telemetry, Shell types
- [ ] 🟥 Create `types/electron/index.ts` - Re-export all and define ElectronAPI interface
- [ ] 🟥 Update imports in renderer code
- [ ] 🟥 Run typecheck to verify

---

## Deferred Enhancements (Post-v1)

The following items were identified during Phase 3 implementation but deferred to a future enhancement phase:

- [ ] 🟡 Full ColorPicker component with predefined palette (from 3.2.3, partially addressed in 3.7)
- [ ] 🟡 TaskSelector component for parent task selection in task detail view (from 3.2.3/3.4)
- [ ] 🟡 Custom date range picker (calendar-based) - currently using presets only in 3.5.3

---

## Completion Checklist

- [ ] All component tests pass
- [ ] All E2E tests pass
- [ ] No TypeScript errors
- [ ] Components follow existing styling patterns
- [ ] Accessibility checked (keyboard navigation, screen readers)
- [ ] PLAN.md updated with progress
