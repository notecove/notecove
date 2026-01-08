# Phase 4: Kanban (Desktop) - Detailed Plan

**Status:** 🟥 To Do
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 3](./PLAN-PHASE-3.md)

---

## Overview

This phase implements Kanban boards for task visualization:

- Kanban board component with columns
- Drag-and-drop between columns
- State-based and custom board types
- Board configuration UI
- Per-project board management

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

- [ ] 🟥 Create `packages/shared/src/types/kanban-types.ts`
- [ ] 🟥 Define `KanbanBoard`, `KanbanColumn`, `KanbanColumnFilter` interfaces
- [ ] 🟥 Define `createDefaultStateBoard()` helper
- [ ] 🟥 Export from `packages/shared/src/types/index.ts`
- [ ] 🟥 Update plan docs

### 4.1.2: Add Boards to ProjectDoc

Update `packages/shared/src/crdt/project-doc.ts`:

```typescript
// In ProjectDoc class
readonly boards: Y.Array<Y.Map<unknown>>;

// CRUD methods
extractBoards(): KanbanBoard[];
addBoard(board: KanbanBoard): void;
updateBoard(boardId: string, updates: Partial<KanbanBoard>): void;
removeBoard(boardId: string): void;
addColumn(boardId: string, column: KanbanColumn): void;
updateColumn(boardId: string, columnId: string, updates: Partial<KanbanColumn>): void;
removeColumn(boardId: string, columnId: string): void;
reorderColumns(boardId: string, columnIds: string[]): void;
```

- [ ] 🟥 Add `boards` Y.Array to ProjectDoc
- [ ] 🟥 Implement board CRUD methods
- [ ] 🟥 Implement column CRUD methods
- [ ] 🟥 Write tests for board operations
- [ ] 🟥 Update plan docs

### 4.1.3: Database Schema for Board Cache

```sql
-- Add to schema v12 or v13
CREATE TABLE IF NOT EXISTS kanban_boards (
  id TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  board_type TEXT NOT NULL CHECK (board_type IN ('state-based', 'custom')),
  created INTEGER NOT NULL,
  modified INTEGER NOT NULL,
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

- [ ] 🟥 Add `kanban_boards` table
- [ ] 🟥 Add `kanban_columns` table
- [ ] 🟥 Add to schema migration
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `KanbanBoard.tsx` component
- [ ] 🟥 Implement `groupTasksByColumn` logic
- [ ] 🟥 Implement `matchesFilter` for custom boards
- [ ] 🟥 Horizontal scrolling layout
- [ ] 🟥 Use dnd-kit or similar for drag-drop
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `KanbanColumn.tsx` component
- [ ] 🟥 Column header with name and count
- [ ] 🟥 Colored header bar
- [ ] 🟥 Droppable area for cards
- [ ] 🟥 Scroll within column if many tasks
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `SortableTaskCard.tsx` with drag handles
- [ ] 🟥 Visual feedback during drag
- [ ] 🟥 Reuse `TaskCard` component (compact mode)
- [ ] 🟥 Update plan docs

### 4.2.4: Write Component Tests

- [ ] 🟥 Test board renders columns
- [ ] 🟥 Test tasks appear in correct columns
- [ ] 🟥 Test column headers show counts
- [ ] 🟥 Test state-based grouping
- [ ] 🟥 Test custom filter grouping
- [ ] 🟥 Update plan docs

### 4.2.5: Write E2E Tests

- [ ] 🟥 E2E test: Kanban board displays
- [ ] 🟥 E2E test: tasks grouped correctly
- [ ] 🟥 E2E test: column scrolls with many tasks
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Implement drag end handler
- [ ] 🟥 State-based: update task state on drop
- [ ] 🟥 Custom: task stays, column filter determines display
- [ ] 🟥 Handle reordering within column
- [ ] 🟥 Update plan docs

### 4.3.2: Implement Position Tracking (Optional)

For custom boards where order matters within columns:

```typescript
// May need a task_column_positions table
// or store position in task metadata
```

- [ ] 🟥 Decide if custom column position persists
- [ ] 🟥 If yes, add position storage mechanism
- [ ] 🟥 Update plan docs

### 4.3.3: Write E2E Tests

- [ ] 🟥 E2E test: drag task to different column
- [ ] 🟥 E2E test: state-based - state changes on drop
- [ ] 🟥 E2E test: reorder within column
- [ ] 🟥 Update plan docs

---

## 4.4: Board Configuration UI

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

- [ ] 🟥 Create `BoardSettingsDialog.tsx`
- [ ] 🟥 Board type toggle (state-based vs custom)
- [ ] 🟥 Name field
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `StateColumnConfig.tsx`
- [ ] 🟥 Checkbox per state
- [ ] 🟥 Drag to reorder columns
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `CustomColumnConfig.tsx`
- [ ] 🟥 Add/remove columns
- [ ] 🟥 Name and color per column
- [ ] 🟥 Filter builder per column
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `FilterBuilder.tsx`
- [ ] 🟥 State multi-select
- [ ] 🟥 Type multi-select
- [ ] 🟥 Priority multi-select
- [ ] 🟥 Blocked/not blocked toggle
- [ ] 🟥 Update plan docs

### 4.4.5: Write E2E Tests

- [ ] 🟥 E2E test: create new board
- [ ] 🟥 E2E test: edit board name
- [ ] 🟥 E2E test: add column to custom board
- [ ] 🟥 E2E test: reorder columns
- [ ] 🟥 E2E test: delete board
- [ ] 🟥 Update plan docs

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

- [ ] 🟥 Create `ProjectView.tsx` or update existing
- [ ] 🟥 View toggle (Kanban / Folder)
- [ ] 🟥 Board selector dropdown
- [ ] 🟥 Board settings button
- [ ] 🟥 Update plan docs

### 4.5.2: Create Default Board for New Projects

```typescript
// In ProjectRepository.createProject
const defaultBoard = createDefaultStateBoard(projectId, DEFAULT_STATES);
this.addBoard(projectId, defaultBoard);
```

- [ ] 🟥 Auto-create default board on project creation
- [ ] 🟥 Board has columns for default states
- [ ] 🟥 Update plan docs

### 4.5.3: Write E2E Tests

- [ ] 🟥 E2E test: new project has default board
- [ ] 🟥 E2E test: switch between Kanban and folder view
- [ ] 🟥 E2E test: switch between boards
- [ ] 🟥 E2E test: create new board from project view
- [ ] 🟥 Update plan docs

---

## File Summary

New files:

- `packages/shared/src/types/kanban-types.ts`
- `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanBoard.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/KanbanColumn.tsx`
- `packages/desktop/src/renderer/src/components/KanbanBoard/SortableTaskCard.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettingsDialog/BoardSettingsDialog.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettingsDialog/StateColumnConfig.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettingsDialog/CustomColumnConfig.tsx`
- `packages/desktop/src/renderer/src/components/BoardSettingsDialog/FilterBuilder.tsx`
- `packages/desktop/src/renderer/src/components/ProjectView/ProjectView.tsx`
- Plus test files

Files to modify:

- `packages/shared/src/crdt/project-doc.ts` - add boards
- `packages/shared/src/database/schema.ts` - add board tables
- `packages/desktop/src/main/database/project-repository.ts` - add board methods

---

## Completion Checklist

- [ ] All component tests pass
- [ ] All E2E tests pass
- [ ] Drag-and-drop works smoothly
- [ ] State-based boards update task state
- [ ] Custom boards filter correctly
- [ ] PLAN.md updated with progress
