# Phase 4: Kanban (Desktop) - Detailed Plan

**Status:** 🟩 Done
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 3](./PLAN-PHASE-3.md)

---

## Overview

This phase implements Kanban boards for task visualization:

- Kanban board component with columns
- Drag-and-drop between columns
- State-based board type (MVP)
- Per-project board management

---

## MVP Scope vs Deferred

### MVP (Implemented)

- ✅ **State-based boards only** (one column per workflow state)
- ✅ **One default board per project** (auto-created)
- ✅ **Drag tasks between columns** to change task state
- ✅ **Project selection** in sidebar with close icon indicator
- ✅ Uses **react-dnd** (existing codebase pattern, not dnd-kit)
- ✅ **Auto-create default board** for new and existing projects

### Phase 4 Completion (January 2026)

- ✅ **Custom filter-based boards** - matchesFilter implemented in `kanban-filter.ts`
- ✅ **Multiple boards per project** - Board selector dropdown in ProjectKanbanView
- ✅ **Board configuration UI** - BoardSettingsDialog, StateColumnConfig, CustomColumnConfig, FilterBuilder
- ✅ **Custom column ordering/colors** - Via board settings UI
- ✅ **Position tracking** (schema v14) - `position` column added to tasks table
- ✅ **Column-level CRUD** - addColumn, updateColumn, removeColumn, reorderColumns in ProjectDoc
- ✅ **E2E tests** - kanban-board.spec.ts with 8 test cases

---

## 4.1: Kanban Board Data Model

### 4.1.1: Define Board Interfaces

File: `packages/shared/src/types/kanban-types.ts`

```typescript
export type KanbanBoardType = 'state-based' | 'custom';

export interface KanbanBoard {
  id: string;
  name: string;
  projectId: UUID;
  boardType: KanbanBoardType;
  columns: KanbanColumn[];
  created: number;
  modified: number;
}

export interface KanbanColumn {
  id: string;
  name: string;
  order: number;
  color?: string;
  // For state-based boards:
  stateId?: string; // Maps to a project state
  // For custom boards:
  filter?: KanbanColumnFilter; // Determines which tasks appear
}

export interface KanbanColumnFilter {
  stateIds?: string[]; // Tasks in these states
  typeIds?: string[]; // Tasks of these types
  priorities?: number[]; // Tasks with these priorities
  hasBlockers?: boolean; // Tasks that are blocked
  // Can extend with more filter criteria
}

// Default board for new projects
export function createDefaultStateBoard(projectId: UUID, states: StateConfig[]): KanbanBoard {
  return {
    id: generateId(),
    name: 'Main Board',
    projectId,
    boardType: 'state-based',
    columns: states.map((state, index) => ({
      id: state.id,
      name: state.name,
      order: index,
      color: state.color,
      stateId: state.id,
    })),
    created: Date.now(),
    modified: Date.now(),
  };
}
```

- [x] 🟩 Types defined in `packages/shared/src/crdt/project-doc.ts` (KanbanBoardConfig, KanbanColumnConfig)
- [x] 🟩 Default board creation in project-handlers.ts and ProjectKanbanView.tsx
- [x] 🟩 Export from shared types

### 4.1.2: Add Boards to ProjectDoc

**✅ ALREADY IMPLEMENTED** in `packages/shared/src/crdt/project-doc.ts`:

```typescript
// In ProjectDoc class
readonly boards: Y.Array<Y.Map<unknown>>;

// CRUD methods (all implemented)
extractBoards(): KanbanBoardConfig[];
addBoard(board: KanbanBoardConfig): void;
updateBoard(boardId: string, updates: Partial<KanbanBoardConfig>): void;
removeBoard(boardId: string): void;
```

- [x] 🟩 Add `boards` Y.Array to ProjectDoc
- [x] 🟩 Implement board CRUD methods
- [x] 🟩 Implement column CRUD methods (via nested Y.Array in board)
- [x] 🟩 Write tests for board operations (in project-doc.test.ts)
- [x] 🟩 Column-level CRUD methods (addColumn, updateColumn, removeColumn, reorderColumns) - added with 6 unit tests

### 4.1.3: Database Schema for Board Cache

**✅ IMPLEMENTED** in schema v13:

```sql
-- Added to schema.ts (v13)
CREATE TABLE IF NOT EXISTS kanban_boards (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  board_type TEXT NOT NULL CHECK (board_type IN ('state-based', 'custom')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, id)
);

CREATE TABLE IF NOT EXISTS kanban_columns (
  id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  color TEXT,
  state_id TEXT,
  filter_json TEXT,  -- JSON serialized filter
  PRIMARY KEY (project_id, board_id, id),
  FOREIGN KEY (project_id, board_id) REFERENCES kanban_boards(project_id, id) ON DELETE CASCADE
);
```

- [x] 🟩 Add `kanban_boards` table
- [x] 🟩 Add `kanban_columns` table
- [x] 🟩 Add to schema migration (migrateToVersion13)
- [x] 🟩 Create BoardRepository for caching

---

## 4.2: Kanban Board Component

### 4.2.1: Create KanbanBoard Component

File: `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanBoard.tsx`

```typescript
interface KanbanBoardProps {
  board: KanbanBoard;
  tasks: Task[];
  onTaskMove: (taskId: UUID, toColumnId: string, position: number) => void;
  onTaskClick: (taskId: UUID) => void;
}

export function KanbanBoard({ board, tasks, onTaskMove, onTaskClick }: KanbanBoardProps) {
  const tasksByColumn = useMemo(() => {
    return groupTasksByColumn(board, tasks);
  }, [board, tasks]);

  return (
    <div className="kanban-board">
      <DndContext onDragEnd={handleDragEnd}>
        {board.columns.map(column => (
          <KanbanColumn
            key={column.id}
            column={column}
            tasks={tasksByColumn[column.id] || []}
            onTaskClick={onTaskClick}
          />
        ))}
      </DndContext>
    </div>
  );
}

function groupTasksByColumn(board: KanbanBoard, tasks: Task[]): Record<string, Task[]> {
  const result: Record<string, Task[]> = {};

  for (const column of board.columns) {
    result[column.id] = [];
  }

  for (const task of tasks) {
    if (board.boardType === 'state-based') {
      // Match by state
      const column = board.columns.find(c => c.stateId === task.stateId);
      if (column) {
        result[column.id].push(task);
      }
    } else {
      // Match by filter
      for (const column of board.columns) {
        if (matchesFilter(task, column.filter)) {
          result[column.id].push(task);
          break;  // Task appears in first matching column
        }
      }
    }
  }

  return result;
}
```

- [x] 🟩 Create `KanbanBoard.tsx` component
- [x] 🟩 Implement `groupTasksByColumn` logic (tasks grouped by stateId)
- [x] 🟩 Implement `matchesFilter` for custom boards (kanban-filter.ts with 3 unit tests)
- [x] 🟩 Horizontal scrolling layout
- [x] 🟩 Use **react-dnd** (existing pattern) for drag-drop

### 4.2.2: Create KanbanColumn Component

```typescript
interface KanbanColumnProps {
  column: KanbanColumn;
  tasks: Task[];
  onTaskClick: (taskId: UUID) => void;
}

export function KanbanColumn({ column, tasks, onTaskClick }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });

  return (
    <div
      ref={setNodeRef}
      className={cn('kanban-column', isOver && 'kanban-column--drag-over')}
      style={{ '--column-color': column.color }}
    >
      <div className="kanban-column__header">
        <span className="kanban-column__name">{column.name}</span>
        <span className="kanban-column__count">{tasks.length}</span>
      </div>

      <SortableContext items={tasks.map(t => t.id)}>
        <div className="kanban-column__tasks">
          {tasks.map(task => (
            <SortableTaskCard
              key={task.id}
              task={task}
              onClick={() => onTaskClick(task.id)}
            />
          ))}
        </div>
      </SortableContext>
    </div>
  );
}
```

- [x] 🟩 Create `KanbanColumn.tsx` component
- [x] 🟩 Column header with name and count
- [x] 🟩 Colored header bar
- [x] 🟩 Droppable area for cards
- [x] 🟩 Scroll within column if many tasks

### 4.2.3: Create SortableTaskCard Component

```typescript
export function SortableTaskCard({ task, onClick }: Props) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({
    id: task.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <TaskCard task={task} onClick={onClick} compact />
    </div>
  );
}
```

- [x] 🟩 Create `DraggableTaskCard.tsx` with react-dnd useDrag
- [x] 🟩 Visual feedback during drag (TaskDragLayer)
- [x] 🟩 Reuse `TaskCard` component (compact mode)

### 4.2.4: Write Component Tests

- [x] 🟩 Test board renders columns (KanbanBoard.test.tsx)
- [x] 🟩 Test tasks appear in correct columns
- [x] 🟩 Test column headers show counts
- [x] 🟩 Test state-based grouping
- [x] 🟩 Test custom filter grouping (3 tests for priority, blockers, terminal filters)

### 4.2.5: Write E2E Tests

- [x] 🟩 E2E test: Kanban board displays (kanban-board.spec.ts)
- [x] 🟩 E2E test: tasks grouped correctly
- [x] 🟩 E2E test: task count in column headers
- [x] 🟩 E2E test: board selector dropdown
- [x] 🟩 E2E test: board settings dialog

---

## 4.3: Drag and Drop

### 4.3.1: Implement Drag End Handler

```typescript
function handleDragEnd(event: DragEndEvent) {
  const { active, over } = event;
  if (!over) return;

  const taskId = active.id as UUID;
  const toColumnId = over.id as string;
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;

  // Get position within column
  const columnTasks = tasksByColumn[toColumnId] || [];
  const overIndex = columnTasks.findIndex((t) => t.id === over.id);
  const position = overIndex >= 0 ? overIndex : columnTasks.length;

  // For state-based board, change task state
  if (board.boardType === 'state-based') {
    const column = board.columns.find((c) => c.id === toColumnId);
    if (column?.stateId && column.stateId !== task.stateId) {
      updateTaskState(taskId, column.stateId);
    }
  }

  onTaskMove(taskId, toColumnId, position);
}
```

- [x] 🟩 Implement drag end handler (handleTaskDrop in KanbanColumn)
- [x] 🟩 State-based: update task state on drop
- [x] 🟩 Custom: task stays, column filter determines display (matchesFilter)
- [x] 🟩 Handle reordering within column (position field in schema v14)

### 4.3.2: Implement Position Tracking

**✅ IMPLEMENTED** in schema v14:

- Added `position REAL` column to tasks table
- Added migration `migrateToVersion14()`
- Updated Task, UpdateTaskInput, and TaskCache types
- Updated TaskRepository to handle position in CRUD operations

### 4.3.3: Write E2E Tests

- [x] 🟩 E2E test: drag task to different column (kanban-board.spec.ts)
- [x] 🟩 E2E test: state-based - state changes on drop
- [x] 🟩 E2E test: task selection in Kanban view

---

## 4.4: Board Configuration UI

> **✅ IMPLEMENTED** - January 2026

### 4.4.1: Create BoardSettingsDialog

```typescript
function BoardSettingsDialog({ board, onSave, onClose }: Props) {
  const [name, setName] = useState(board.name);
  const [boardType, setBoardType] = useState(board.boardType);
  const [columns, setColumns] = useState(board.columns);

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>{board ? 'Edit Board' : 'Create Board'}</DialogTitle>
      <DialogContent>
        <TextField label="Board Name" value={name} onChange={setName} />

        <ToggleButtonGroup value={boardType} onChange={setBoardType}>
          <ToggleButton value="state-based">State-Based</ToggleButton>
          <ToggleButton value="custom">Custom</ToggleButton>
        </ToggleButtonGroup>

        {boardType === 'state-based' ? (
          <StateColumnConfig columns={columns} onChange={setColumns} />
        ) : (
          <CustomColumnConfig columns={columns} onChange={setColumns} />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button onClick={() => onSave({ ...board, name, boardType, columns })}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
```

- [x] 🟩 Create `BoardSettingsDialog.tsx`
- [x] 🟩 Board type toggle (state-based vs custom)
- [x] 🟩 Name field
- [x] 🟩 Update plan docs

### 4.4.2: Create StateColumnConfig

For state-based boards - select which states to show as columns:

```typescript
function StateColumnConfig({ columns, onChange, projectStates }: Props) {
  return (
    <div>
      <p>Select states to show as columns:</p>
      <DraggableList onReorder={(ids) => reorderColumns(ids)}>
        {projectStates.map(state => (
          <DraggableItem key={state.id} id={state.id}>
            <Checkbox
              checked={columns.some(c => c.stateId === state.id)}
              onChange={(checked) => toggleState(state.id, checked)}
            />
            <span style={{ color: state.color }}>{state.name}</span>
          </DraggableItem>
        ))}
      </DraggableList>
    </div>
  );
}
```

- [x] 🟩 Create `StateColumnConfig.tsx`
- [x] 🟩 Checkbox per state
- [x] 🟩 Up/down arrows to reorder columns
- [x] 🟩 Update plan docs

### 4.4.3: Create CustomColumnConfig

For custom boards - define filter per column:

```typescript
function CustomColumnConfig({ columns, onChange }: Props) {
  return (
    <div>
      <DraggableList onReorder={(ids) => reorderColumns(ids)}>
        {columns.map(column => (
          <DraggableItem key={column.id} id={column.id}>
            <TextField value={column.name} onChange={(name) => updateColumn(column.id, { name })} />
            <ColorPicker value={column.color} onChange={(color) => updateColumn(column.id, { color })} />
            <FilterBuilder filter={column.filter} onChange={(filter) => updateColumn(column.id, { filter })} />
            <IconButton onClick={() => removeColumn(column.id)} icon="delete" />
          </DraggableItem>
        ))}
      </DraggableList>
      <Button onClick={() => addColumn()}>Add Column</Button>
    </div>
  );
}
```

- [x] 🟩 Create `CustomColumnConfig.tsx`
- [x] 🟩 Add/remove columns
- [x] 🟩 Name and color per column (click to cycle colors)
- [x] 🟩 Filter builder per column (expandable)
- [x] 🟩 Update plan docs

### 4.4.4: Create FilterBuilder

```typescript
function FilterBuilder({ filter, onChange }: Props) {
  return (
    <div className="filter-builder">
      <MultiSelect
        label="States"
        options={states.map(s => ({ value: s.id, label: s.name }))}
        value={filter?.stateIds || []}
        onChange={(stateIds) => onChange({ ...filter, stateIds })}
      />
      <MultiSelect
        label="Types"
        options={types.map(t => ({ value: t.id, label: t.name }))}
        value={filter?.typeIds || []}
        onChange={(typeIds) => onChange({ ...filter, typeIds })}
      />
      <MultiSelect
        label="Priorities"
        options={[1,2,3,4,5].map(p => ({ value: p, label: `Priority ${p}` }))}
        value={filter?.priorities || []}
        onChange={(priorities) => onChange({ ...filter, priorities })}
      />
    </div>
  );
}
```

- [x] 🟩 Create `FilterBuilder.tsx`
- [ ] 🔜 State multi-select (deferred - can add later)
- [ ] 🔜 Type multi-select (deferred - can add later)
- [x] 🟩 Priority checkboxes
- [x] 🟩 Blocked/not blocked toggle (tri-state)
- [x] 🟩 Terminal/in-progress toggle (tri-state)
- [x] 🟩 Clear all filters button
- [x] 🟩 Update plan docs

### 4.4.5: Write E2E Tests

- [x] 🟩 E2E test: board selector shows boards (kanban-board.spec.ts)
- [x] 🟩 E2E test: edit board name via settings
- [x] 🟩 E2E test: board settings dialog opens
- [ ] 🔜 E2E test: add column to custom board (manual testing done)
- [ ] 🔜 E2E test: delete board (deferred)

---

## 4.5: Project Kanban Integration

### 4.5.1: Add Kanban View to Project Page

```typescript
function ProjectView({ projectId }: Props) {
  const [view, setView] = useState<'folder' | 'kanban'>('kanban');
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const { boards } = useProjectBoards(projectId);
  const { tasks } = useProjectTasks(projectId);

  const selectedBoard = boards.find(b => b.id === selectedBoardId) || boards[0];

  return (
    <div className="project-view">
      <ProjectViewHeader
        view={view}
        onViewChange={setView}
        boards={boards}
        selectedBoardId={selectedBoardId}
        onBoardChange={setSelectedBoardId}
        onBoardSettings={() => openBoardSettings(selectedBoard)}
      />

      {view === 'kanban' && selectedBoard && (
        <KanbanBoard board={selectedBoard} tasks={tasks} />
      )}

      {view === 'folder' && (
        <FolderView folderId={project.defaultFolderId} filterToProject={projectId} />
      )}
    </div>
  );
}
```

- [x] 🟩 Create `ProjectKanbanView.tsx` component
- [x] 🟩 View toggle (Kanban / List)
- [x] 🟩 Board selector dropdown with chip and menu
- [x] 🟩 Board settings button (gear icon)
- [x] 🟩 "New Board" option in dropdown menu

### 4.5.2: Create Default Board for New Projects

- [x] 🟩 Auto-create default board on project creation (project-handlers.ts)
- [x] 🟩 Auto-create default board for existing projects (ProjectKanbanView.tsx)
- [x] 🟩 Board has columns for default states

### 4.5.3: Project Selection UI

- [x] 🟩 ProjectsSection component in FolderPanel
- [x] 🟩 Close icon indicator on selected project
- [x] 🟩 Component tests (11 tests in ProjectsSection.test.tsx)

### 4.5.4: Write E2E Tests

- [x] 🟩 E2E test: project has default board (kanban-board.spec.ts)
- [ ] 🔜 E2E test: switch between Kanban and folder view
- [x] 🟩 E2E test: switch between boards via dropdown

---

## File Summary

### New Files Created (MVP)

- `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanBoard.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanColumn.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/DraggableTaskCard.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/TaskDragLayer.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/index.ts`
- `packages/desktop/src/renderer/src/components/KanbanBoard/__tests__/KanbanBoard.test.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/__tests__/KanbanColumn.test.tsx`
- `packages/desktop/src/renderer/src/components/ProjectKanbanView/ProjectKanbanView.tsx`
- `packages/desktop/src/renderer/src/components/ProjectKanbanView/index.ts`
- `packages/desktop/src/renderer/src/components/FolderPanel/ProjectsSection.tsx`
- `packages/desktop/src/renderer/src/components/FolderPanel/__tests__/ProjectsSection.test.tsx`
- `packages/desktop/src/main/database/board-repository.ts`

### New Files Created (Phase 4 Completion - January 2026)

- `packages/shared/src/utils/kanban-filter.ts` - matchesFilter and filter utilities
- `packages/desktop/src/renderer/src/components/BoardSettings/BoardSettingsDialog.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettings/StateColumnConfig.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettings/CustomColumnConfig.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettings/FilterBuilder.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettings/index.ts`
- `packages/desktop/e2e/kanban-board.spec.ts` - E2E tests for Kanban

### Files Modified (MVP)

- `packages/shared/src/database/schema.ts` - add board tables (v13)
- `packages/desktop/src/main/database/schema-repository.ts` - migrateToVersion13
- `packages/desktop/src/main/database/database.ts` - inject BoardRepository
- `packages/desktop/src/preload/api.ts` - add board IPC methods
- `packages/desktop/src/main/ipc/handlers/project-handlers.ts` - add board handlers
- `packages/desktop/src/renderer/src/hooks/useTasks.ts` - add useProjectBoards hook
- `packages/desktop/src/renderer/src/App.tsx` - add selectedProjectId state
- `packages/desktop/src/renderer/src/components/FolderPanel/FolderPanel.tsx` - add ProjectsSection
- `packages/desktop/src/renderer/src/components/LeftSidebar/LeftSidebar.tsx` - pass props

### Files Modified (Phase 4 Completion - January 2026)

- `packages/shared/src/database/schema.ts` - add position column (v14)
- `packages/desktop/src/main/database/schema-repository.ts` - migrateToVersion14
- `packages/shared/src/types/task-types.ts` - add position to Task, UpdateTaskInput
- `packages/shared/src/crdt/project-doc.ts` - add column-level CRUD methods
- `packages/desktop/src/main/database/task-repository.ts` - add position support
- `packages/desktop/src/preload/api/task-api.ts` - add position to TaskCache
- `packages/desktop/src/renderer/src/types/electron/task-types.ts` - add position
- `packages/desktop/src/renderer/src/components/ProjectKanbanView/ProjectKanbanView.tsx` - add board selector, settings
- `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanBoard.tsx` - add matchesFilter for custom boards

---

## Completion Checklist

- [x] All component tests pass (26+ tests including custom filter tests)
- [x] E2E tests implemented (kanban-board.spec.ts - 8 test cases)
- [x] Drag-and-drop works smoothly
- [x] State-based boards update task state
- [x] Custom boards filter correctly via matchesFilter
- [x] Board selector dropdown with settings button
- [x] Board configuration UI (BoardSettingsDialog, StateColumnConfig, CustomColumnConfig, FilterBuilder)
- [x] Position tracking in schema v14
- [x] Column-level CRUD in ProjectDoc
- [x] PLAN.md updated with progress
