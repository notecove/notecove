# Phase 3: Task Views (Desktop) - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 2](./PLAN-PHASE-2.md)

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

The following items were deferred from Phase 2 and need to be completed at the start of this phase:

- [ ] 🟥 **3.0.1: Export Repositories from index.ts**
  - [ ] 🟥 Export TaskRepository from `packages/desktop/src/main/database/index.ts`
  - [ ] 🟥 Export ProjectRepository from `packages/desktop/src/main/database/index.ts`
  - [ ] 🟥 Update plan docs

- [ ] 🟥 **3.0.2: Prevent Default Folder Deletion**
  - [ ] 🟥 Add check in FolderRepository to prevent deleting folders used as project defaults
  - [ ] 🟥 Return helpful error message with project names
  - [ ] 🟥 Write test for folder deletion blocked by project default folder
  - [ ] 🟥 Update plan docs

- [ ] 🟥 **3.0.3: Create IPC Handlers for Tasks**
  - [ ] 🟥 Create task IPC handlers (CRUD, state changes, relationships)
  - [ ] 🟥 Create project IPC handlers (CRUD, state/type config)
  - [ ] 🟥 Integrate with existing database initialization
  - [ ] 🟥 Update plan docs

---

## 3.1: Task Card Component

**Goal:** Create a task card that is visually distinct from note cards.

### 3.1.1: Design Task Card Layout

Task card should show:

- Title (with truncation)
- Project slug (e.g., "myproj-abc")
- State badge (colored)
- Priority indicator (1-5, visual)
- Type badge (Bug/Feature/Chore)
- Background color tint (if set)
- Blocking indicator (if has uncompleted blockers)
- Child count badge (if has children)
- Modified date

Visual sketch:

```
┌─────────────────────────────────────────┐
│ 🔴 [myproj-abc] [Bug]            ⚠️ 3   │  <- State color dot, slug, type, blockers, children
│ Fix the login flow bug                  │  <- Title
│ Priority: ■■■□□  •  2 hours ago         │  <- Priority bars, modified
└─────────────────────────────────────────┘
```

- [ ] 🟥 Create design mockup in Figma or code
- [ ] 🟥 Define color scheme for states
- [ ] 🟥 Define priority visualization (bars, stars, or numbers)
- [ ] 🟥 Update plan docs

### 3.1.2: Create TaskCard Component

Create `packages/desktop/src/renderer/src/components/TaskCard/TaskCard.tsx`:

```typescript
import { Task } from '@/types';
import { formatTaskSlug, formatRelativeTime } from '@/utils';

interface TaskCardProps {
  task: Task;
  selected?: boolean;
  onClick?: () => void;
  onDoubleClick?: () => void;
}

export function TaskCard({ task, selected, onClick, onDoubleClick }: TaskCardProps) {
  const slug = formatTaskSlug(task);

  return (
    <div
      className={cn(
        'task-card',
        selected && 'task-card--selected',
        task.color && `task-card--color-${task.color}`,
        task.hasUncompletedBlockers && 'task-card--blocked'
      )}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      data-testid={`task-card-${task.id}`}
    >
      <div className="task-card__header">
        <span
          className="task-card__state-dot"
          style={{ backgroundColor: task.stateColor }}
          title={task.stateName}
        />
        <span className="task-card__slug">{slug.short}</span>
        {task.typeName && (
          <span className="task-card__type">{task.typeName}</span>
        )}
        {task.hasUncompletedBlockers && (
          <span className="task-card__blocked-indicator" title="Has uncompleted blockers">
            ⚠️
          </span>
        )}
        {task.childCount > 0 && (
          <span className="task-card__child-count" title={`${task.childCount} subtasks`}>
            {task.childCount}
          </span>
        )}
      </div>

      <div className="task-card__title">{task.title}</div>

      <div className="task-card__footer">
        <PriorityIndicator priority={task.priority} />
        <span className="task-card__modified">
          {formatRelativeTime(task.modified)}
        </span>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create `packages/desktop/src/renderer/src/components/TaskCard/TaskCard.tsx`
- [ ] 🟥 Create `TaskCard.css` or use styled-components/MUI
- [ ] 🟥 Implement state dot with dynamic color
- [ ] 🟥 Implement slug display (short form)
- [ ] 🟥 Implement type badge
- [ ] 🟥 Implement blocking indicator
- [ ] 🟥 Implement child count badge
- [ ] 🟥 Update plan docs

### 3.1.3: Create PriorityIndicator Component

```typescript
interface PriorityIndicatorProps {
  priority: 1 | 2 | 3 | 4 | 5;
}

export function PriorityIndicator({ priority }: PriorityIndicatorProps) {
  return (
    <div className="priority-indicator" title={`Priority ${priority}`}>
      {[1, 2, 3, 4, 5].map(i => (
        <span
          key={i}
          className={cn(
            'priority-indicator__bar',
            i <= priority && 'priority-indicator__bar--filled'
          )}
        />
      ))}
    </div>
  );
}
```

- [ ] 🟥 Create `PriorityIndicator.tsx` component
- [ ] 🟥 Style with 5 bars, filled based on priority
- [ ] 🟥 Add tooltip showing numeric priority
- [ ] 🟥 Update plan docs

### 3.1.4: Differentiate from Note Cards

- [ ] 🟥 Add distinct border or background to task cards
- [ ] 🟥 Use different icon or indicator for tasks vs notes
- [ ] 🟥 Ensure visual distinction is clear in folder list
- [ ] 🟥 Update plan docs

### 3.1.5: Write Component Tests

Create `packages/desktop/src/renderer/src/components/TaskCard/__tests__/TaskCard.test.tsx`:

- [ ] 🟥 Test renders task title
- [ ] 🟥 Test renders state with correct color
- [ ] 🟥 Test renders priority indicator
- [ ] 🟥 Test renders type badge
- [ ] 🟥 Test renders blocking indicator when blocked
- [ ] 🟥 Test renders child count when has children
- [ ] 🟥 Test applies color class when task has color
- [ ] 🟥 Test click handler is called
- [ ] 🟥 Test selected state styling
- [ ] 🟥 Update plan docs

### 3.1.6: Write E2E Tests

Create `packages/desktop/e2e/task-card.spec.ts`:

```typescript
test.describe('Task Card', () => {
  test('displays task information correctly', async ({ page }) => {
    // Create a task via API/setup
    // Navigate to folder view
    // Assert task card is visible with correct info
  });

  test('shows blocking indicator for blocked tasks', async ({ page }) => {
    // Create task with blocker
    // Assert blocking indicator is visible
  });

  test('clicking task card selects it', async ({ page }) => {
    // Click task card
    // Assert selected styling applied
  });

  test('double-clicking opens task detail', async ({ page }) => {
    // Double-click task card
    // Assert task detail panel opens
  });
});
```

- [ ] 🟥 E2E test: task card displays correctly
- [ ] 🟥 E2E test: blocking indicator shows
- [ ] 🟥 E2E test: click selection works
- [ ] 🟥 E2E test: double-click opens detail
- [ ] 🟥 Update plan docs

---

## 3.2: Task Detail View

**Goal:** Create the task detail panel with all task metadata and editor.

### 3.2.1: Create TaskDetailPanel Component

Create `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx`:

```typescript
interface TaskDetailPanelProps {
  taskId: UUID;
  onClose?: () => void;
}

export function TaskDetailPanel({ taskId, onClose }: TaskDetailPanelProps) {
  const { task, loading, error } = useTask(taskId);
  const { project } = useProject(task?.projectId);
  const { states } = useProjectStates(task?.projectId);
  const { types } = useProjectTypes(task?.projectId);

  if (loading) return <LoadingSpinner />;
  if (error || !task) return <ErrorMessage error={error} />;

  return (
    <div className="task-detail-panel">
      <TaskDetailHeader
        task={task}
        project={project}
        onClose={onClose}
      />

      <TaskDetailMetadata
        task={task}
        states={states}
        types={types}
        onUpdate={handleUpdate}
      />

      <TaskDetailEditor
        taskId={taskId}
        content={task.content}
      />

      <TaskRelationshipsSection taskId={taskId} />

      <TaskCommentsSection taskId={taskId} />
    </div>
  );
}
```

- [ ] 🟥 Create `TaskDetailPanel.tsx` main component
- [ ] 🟥 Create `useTask` hook for fetching task data
- [ ] 🟥 Create `useProject` hook for project data
- [ ] 🟥 Create `useProjectStates` and `useProjectTypes` hooks
- [ ] 🟥 Handle loading and error states
- [ ] 🟥 Update plan docs

### 3.2.2: Create TaskDetailHeader Component

```typescript
function TaskDetailHeader({ task, project, onClose }: Props) {
  const slug = formatTaskSlug(task);

  return (
    <div className="task-detail-header">
      <div className="task-detail-header__top">
        <span className="task-detail-header__slug">
          {slug.full}
          <CopyButton text={slug.short} tooltip="Copy slug" />
        </span>
        <IconButton onClick={onClose} icon="close" />
      </div>

      <div className="task-detail-header__timestamps">
        <span>Created: {formatDateTime(task.created)}</span>
        <span>Modified: {formatDateTime(task.modified)}</span>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create `TaskDetailHeader.tsx`
- [ ] 🟥 Display full slug with copy button
- [ ] 🟥 Display created timestamp
- [ ] 🟥 Display modified timestamp
- [ ] 🟥 Close button
- [ ] 🟥 Update plan docs

### 3.2.3: Create TaskDetailMetadata Component

```typescript
function TaskDetailMetadata({ task, states, types, onUpdate }: Props) {
  return (
    <div className="task-detail-metadata">
      <div className="task-detail-metadata__row">
        <label>State</label>
        <Select
          value={task.stateId}
          onChange={(stateId) => onUpdate({ stateId })}
          options={states.map(s => ({
            value: s.id,
            label: s.name,
            color: s.color,
          }))}
        />
      </div>

      <div className="task-detail-metadata__row">
        <label>Priority</label>
        <PrioritySelector
          value={task.priority}
          onChange={(priority) => onUpdate({ priority })}
        />
      </div>

      <div className="task-detail-metadata__row">
        <label>Type</label>
        <Select
          value={task.typeId}
          onChange={(typeId) => onUpdate({ typeId })}
          options={types.map(t => ({ value: t.id, label: t.name }))}
          clearable
        />
      </div>

      <div className="task-detail-metadata__row">
        <label>Color</label>
        <ColorPicker
          value={task.color}
          onChange={(color) => onUpdate({ color })}
          colors={TASK_COLORS}
        />
      </div>

      <div className="task-detail-metadata__row">
        <label>Project</label>
        <ProjectSelector
          value={task.projectId}
          onChange={(projectId) => onUpdate({ projectId })}
        />
      </div>

      <div className="task-detail-metadata__row">
        <label>Parent Task</label>
        <TaskSelector
          projectId={task.projectId}
          value={task.parentTaskId}
          onChange={(parentTaskId) => onUpdate({ parentTaskId })}
          excludeTaskId={task.id}  // Can't be own parent
        />
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create `TaskDetailMetadata.tsx`
- [ ] 🟥 Create `PrioritySelector` component (1-5)
- [ ] 🟥 Create `ColorPicker` component with predefined palette
- [ ] 🟥 Create `ProjectSelector` component
- [ ] 🟥 Create `TaskSelector` component for parent selection
- [ ] 🟥 Wire up `onUpdate` to API calls
- [ ] 🟥 Update plan docs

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

### 3.2.6: Write E2E Tests

```typescript
test.describe('Task Detail Panel', () => {
  test('displays task metadata correctly', async ({ page }) => {
    // Create task
    // Open detail panel
    // Assert all metadata fields visible
  });

  test('changing state updates task', async ({ page }) => {
    // Open task
    // Change state via dropdown
    // Assert task updated
  });

  test('editing description syncs', async ({ page }) => {
    // Open task
    // Type in editor
    // Reload and verify content saved
  });

  test('shows created and modified timestamps', async ({ page }) => {
    // Open task
    // Assert timestamps visible
    // Modify task
    // Assert modified timestamp updated
  });
});
```

- [ ] 🟥 E2E test: metadata display
- [ ] 🟥 E2E test: state change
- [ ] 🟥 E2E test: priority change
- [ ] 🟥 E2E test: description editing
- [ ] 🟥 E2E test: timestamps update
- [ ] 🟥 Update plan docs

---

## 3.3: Task Comments Section

**Goal:** Create dedicated comments section below task description.

### 3.3.1: Create TaskCommentsSection Component

```typescript
function TaskCommentsSection({ taskId }: { taskId: UUID }) {
  const { comments, loading } = useTaskComments(taskId);
  const [newComment, setNewComment] = useState('');

  const handleSubmit = async () => {
    await addComment(taskId, newComment, { anchor: 'document' });
    setNewComment('');
  };

  return (
    <div className="task-comments-section">
      <h3>Discussion</h3>

      <div className="task-comments-list">
        {comments.map(comment => (
          <CommentThread
            key={comment.id}
            comment={comment}
            // Reuse existing comment components
          />
        ))}
      </div>

      <div className="task-comments-input">
        <TextArea
          value={newComment}
          onChange={setNewComment}
          placeholder="Add a comment..."
        />
        <Button onClick={handleSubmit} disabled={!newComment.trim()}>
          Comment
        </Button>
      </div>
    </div>
  );
}
```

- [ ] 🟥 Create `TaskCommentsSection.tsx`
- [ ] 🟥 Create `useTaskComments` hook
- [ ] 🟥 Reuse existing `CommentThread` component
- [ ] 🟥 Default new comments to document-level anchor
- [ ] 🟥 Style as dedicated section below editor
- [ ] 🟥 Update plan docs

### 3.3.2: Modify Comment Creation for Tasks

- [ ] 🟥 Update `addComment` API to accept anchor type
- [ ] 🟥 Default anchor to 'document' for tasks
- [ ] 🟥 Still allow positioned comments on task description text
- [ ] 🟥 Update plan docs

### 3.3.3: Write Tests

- [ ] 🟥 Test comments section renders
- [ ] 🟥 Test adding a comment
- [ ] 🟥 Test replying to a comment
- [ ] 🟥 Test reactions work
- [ ] 🟥 Update plan docs

### 3.3.4: Write E2E Tests

- [ ] 🟥 E2E test: add comment to task
- [ ] 🟥 E2E test: reply to comment
- [ ] 🟥 E2E test: add reaction
- [ ] 🟥 Update plan docs

---

## 3.4: Task Relationships UI

**Goal:** Display and manage task relationships.

### 3.4.1: Create TaskRelationshipsSection Component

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

- [ ] 🟥 Create `TaskRelationshipsSection.tsx`
- [ ] 🟥 Create `RelationshipGroup` component
- [ ] 🟥 Create `TaskLink` component (clickable, navigates to task)
- [ ] 🟥 Show circular blocking warning
- [ ] 🟥 Allow adding/removing blockers
- [ ] 🟥 Allow adding/removing discovered-from
- [ ] 🟥 Update plan docs

### 3.4.2: Create Task Picker Dialog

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

- [ ] 🟥 Create `TaskPickerDialog.tsx`
- [ ] 🟥 Implement task search within project
- [ ] 🟥 Exclude current task and already-selected tasks
- [ ] 🟥 Show compact task cards in list
- [ ] 🟥 Update plan docs

### 3.4.3: Write Tests

- [ ] 🟥 Test parent task link is clickable
- [ ] 🟥 Test children list renders
- [ ] 🟥 Test adding blocker
- [ ] 🟥 Test removing blocker
- [ ] 🟥 Test circular warning displays
- [ ] 🟥 Update plan docs

### 3.4.4: Write E2E Tests

- [ ] 🟥 E2E test: navigate to parent task
- [ ] 🟥 E2E test: add blocking task
- [ ] 🟥 E2E test: remove blocking task
- [ ] 🟥 E2E test: circular warning shows
- [ ] 🟥 Update plan docs

---

## 3.5: Folder View Integration

**Goal:** Mix tasks with notes in folder view with filtering.

### 3.5.1: Update FolderView Component

```typescript
// In existing FolderView component
function FolderView({ folderId }: Props) {
  const [filter, setFilter] = useState<'all' | 'notes' | 'tasks'>('all');
  const [sortBy, setSortBy] = useState<SortOption>('modified');

  const { items } = useFolderItems(folderId, { filter, sortBy });

  return (
    <div className="folder-view">
      <FolderViewToolbar
        filter={filter}
        onFilterChange={setFilter}
        sortBy={sortBy}
        onSortChange={setSortBy}
      />

      <div className="folder-view__items">
        {items.map(item => (
          item.isTask
            ? <TaskCard key={item.id} task={item} />
            : <NoteCard key={item.id} note={item} />
        ))}
      </div>
    </div>
  );
}
```

- [ ] 🟥 Modify `FolderView` to include tasks
- [ ] 🟥 Update `useFolderItems` hook to fetch both notes and tasks
- [ ] 🟥 Add filter state (all/notes/tasks)
- [ ] 🟥 Add sort state
- [ ] 🟥 Update plan docs

### 3.5.2: Create FolderViewToolbar Component

```typescript
function FolderViewToolbar({ filter, onFilterChange, sortBy, onSortChange }: Props) {
  return (
    <div className="folder-view-toolbar">
      <ToggleButtonGroup value={filter} onChange={onFilterChange}>
        <ToggleButton value="all">All</ToggleButton>
        <ToggleButton value="notes">Notes</ToggleButton>
        <ToggleButton value="tasks">Tasks</ToggleButton>
      </ToggleButtonGroup>

      <Select
        value={sortBy}
        onChange={onSortChange}
        options={[
          { value: 'modified', label: 'Modified' },
          { value: 'created', label: 'Created' },
          { value: 'title', label: 'Title' },
          { value: 'priority', label: 'Priority' },  // Tasks only
          { value: 'state', label: 'State' },        // Tasks only
        ]}
      />
    </div>
  );
}
```

- [ ] 🟥 Create `FolderViewToolbar.tsx`
- [ ] 🟥 Implement filter toggle (all/notes/tasks)
- [ ] 🟥 Implement sort dropdown
- [ ] 🟥 Add task-specific sort options (priority, state)
- [ ] 🟥 Update plan docs

### 3.5.3: Make Timestamps Filterable

- [ ] 🟥 Add "Created after" date filter
- [ ] 🟥 Add "Modified after" date filter
- [ ] 🟥 Add date range picker UI
- [ ] 🟥 Update plan docs

### 3.5.4: Write Tests

- [ ] 🟥 Test folder shows both notes and tasks
- [ ] 🟥 Test filter shows only notes
- [ ] 🟥 Test filter shows only tasks
- [ ] 🟥 Test sort by modified works
- [ ] 🟥 Test sort by priority works (tasks)
- [ ] 🟥 Update plan docs

### 3.5.5: Write E2E Tests

- [ ] 🟥 E2E test: folder view shows tasks
- [ ] 🟥 E2E test: filter to tasks only
- [ ] 🟥 E2E test: sort by priority
- [ ] 🟥 Update plan docs

---

## 3.6: Create Task Flow

**Goal:** Add UI for creating new tasks.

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

## Completion Checklist

- [ ] All component tests pass
- [ ] All E2E tests pass
- [ ] No TypeScript errors
- [ ] Components follow existing styling patterns
- [ ] Accessibility checked (keyboard navigation, screen readers)
- [ ] PLAN.md updated with progress
