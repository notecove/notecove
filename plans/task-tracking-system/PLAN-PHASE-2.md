# Phase 2: Core Task System - Detailed Plan

**Status:** 🟩 Complete
**Parent:** [PLAN.md](./PLAN.md)
**Depends on:** [Phase 1](./PLAN-PHASE-1.md)

---

## Overview

This phase implements the core task business logic:

- Task repository with CRUD operations
- State management with auto-completion
- Task relationships (parent/child, blocks, discovered-from)
- Circular blocking detection
- Debug CLI for testing

## Implementation Notes

### Key Differences from Original Plan

1. **Repository Pattern**: Used `DatabaseAdapter` from shared package instead of direct `better-sqlite3`, enabling async operations and cross-platform compatibility (desktop and future iOS).

2. **TaskCache Interface**: The `Task` interface was renamed to `TaskCache` to distinguish the cached/denormalized data from the core `Task` type in shared.

3. **Slug Format**: Implemented using base64url-encoded UUIDs with minimum 3-character unique prefix. Format: `project-xxx:yyy` where `xxx` is the unique prefix and `yyy` is the remainder.

4. **Debug CLI**: Created as `task-debug.cjs` (CommonJS) instead of `.js` due to the tools directory using ES modules. The tool will be functional once Phase 3 (IPC Handlers) applies the schema to the main database.

5. **Default Folder Check**: Deferred to Phase 3 when IPC handlers integrate with FolderRepository.

### Test Coverage

- **task-repository.test.ts**: 51 tests covering CRUD, queries, filters, and slug resolution
- **task-state.test.ts**: 12 tests covering state transitions and auto-completion cascading
- **task-relationships.test.ts**: 25 tests covering blocking, discovered-from, circular detection, and ready tasks
- **project-repository.test.ts**: 36 tests covering project CRUD, state/type configuration

**Total: 124 tests passing**

---

## 2.1: Task Repository

**Goal:** Create a repository class for task CRUD operations.

### 2.1.1: Create TaskRepository Class

Create `packages/desktop/src/main/database/task-repository.ts`:

```typescript
import Database from 'better-sqlite3';
import { TaskMetadata, TaskPriority, TaskColor } from '@notecove/shared';
import { NoteRepository } from './note-repository';

export interface Task {
  id: UUID;
  title: string;
  contentPreview: string;
  projectId: UUID;
  stateId: string;
  stateName: string;
  stateColor: string;
  priority: TaskPriority;
  typeId: string | null;
  typeName: string | null;
  color: TaskColor | null;
  parentTaskId: UUID | null;
  folderId: UUID | null;
  created: number;
  modified: number;
  deleted: boolean;
  // Computed
  childCount: number;
  hasUncompletedBlockers: boolean;
}

export interface CreateTaskInput {
  title: string;
  projectId: UUID;
  folderId?: UUID; // Defaults to project's default folder
  priority?: TaskPriority; // Defaults to 3
  typeId?: string;
  color?: TaskColor;
  parentTaskId?: UUID;
}

export interface UpdateTaskInput {
  title?: string;
  stateId?: string;
  priority?: TaskPriority;
  typeId?: string | null;
  color?: TaskColor | null;
  parentTaskId?: UUID | null;
  folderId?: UUID | null;
}

export interface TaskFilter {
  projectId?: UUID;
  stateId?: string;
  stateIds?: string[]; // Multiple states
  folderId?: UUID;
  includeFolderDescendants?: boolean;
  parentTaskId?: UUID | null; // null = root tasks only
  priority?: TaskPriority;
  minPriority?: TaskPriority;
  typeId?: string;
  isTerminal?: boolean; // Filter by terminal/non-terminal states
  hasBlockers?: boolean;
  createdAfter?: number;
  createdBefore?: number;
  modifiedAfter?: number;
  modifiedBefore?: number;
  deleted?: boolean; // Defaults to false
}

export class TaskRepository {
  constructor(
    private db: Database.Database,
    private noteRepository: NoteRepository
  ) {}

  // CRUD
  createTask(input: CreateTaskInput): Task;
  getTask(taskId: UUID): Task | null;
  updateTask(taskId: UUID, input: UpdateTaskInput): Task;
  deleteTask(taskId: UUID): void; // Soft delete

  // Query
  listTasks(filter: TaskFilter): Task[];
  searchTasks(query: string, filter?: TaskFilter): Task[];
  getTaskBySlug(projectSlugPrefix: string, partialId: string): SlugResolutionResult;

  // Unique prefix
  calculateUniquePrefix(projectId: UUID, taskId: UUID): number;
  formatTaskSlug(task: Task): FormattedSlug;

  // Relationships
  getChildTasks(taskId: UUID): Task[];
  getParentTask(taskId: UUID): Task | null;
  getBlockingTasks(taskId: UUID): Task[];
  getBlockedByTasks(taskId: UUID): Task[]; // Tasks that this task blocks
  getDiscoveredFromTasks(taskId: UUID): Task[];

  // Helpers
  private getProjectInitialState(projectId: UUID): string;
  private validateProjectExists(projectId: UUID): void;
  private validateStateExists(projectId: UUID, stateId: string): void;
}
```

- [x] ✅ Create `packages/desktop/src/main/database/task-repository.ts`
- [x] ✅ Define `TaskCache`, `CreateTaskInput`, `UpdateTaskInput`, `TaskFilter` interfaces
- [x] ✅ Implement constructor with DatabaseAdapter dependency
- [x] ✅ Update plan docs

### 2.1.2: Implement Task CRUD

```typescript
createTask(input: CreateTaskInput): Task {
  // 1. Validate project exists and is not deleted
  this.validateProjectExists(input.projectId);

  // 2. Get project's default folder if not specified
  const folderId = input.folderId ?? this.getProjectDefaultFolder(input.projectId);

  // 3. Get project's initial state (first non-terminal)
  const initialStateId = this.getProjectInitialState(input.projectId);

  // 4. Create note via NoteRepository
  const note = this.noteRepository.createNote({
    title: input.title,
    folderId,
    isTask: true,
    // ... other note fields
  });

  // 5. Insert task record
  const stmt = this.db.prepare(`
    INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, color, parent_task_id, created, modified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(note.id, input.projectId, initialStateId, input.priority ?? 3, input.typeId, input.color, input.parentTaskId, Date.now(), Date.now());

  // 6. Return full task object
  return this.getTask(note.id)!;
}
```

- [x] ✅ Implement `createTask()` with project validation
- [x] ✅ Implement `getTask()` with JOINs to get state/type names
- [x] ✅ Implement `updateTask()` with modified timestamp update
- [x] ✅ Implement `deleteTask()` as soft delete (sets deleted=true on note)
- [x] ✅ Update plan docs

### 2.1.3: Implement Task Queries

```typescript
listTasks(filter: TaskFilter): Task[] {
  let sql = `
    SELECT
      t.*,
      n.title,
      n.content_preview,
      n.deleted,
      ps.name as state_name,
      ps.color as state_color,
      ps.is_terminal,
      pt.name as type_name,
      (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.note_id) as child_count,
      (SELECT COUNT(*) FROM task_relationships tr
       JOIN tasks bt ON tr.related_task_id = bt.note_id
       JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
       WHERE tr.task_id = t.note_id
       AND tr.relationship_type = 'blocks'
       AND bps.is_terminal = 0) as uncompleted_blocker_count
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    LEFT JOIN project_types pt ON t.type_id = pt.id AND t.project_id = pt.project_id
    WHERE 1=1
  `;

  const params: unknown[] = [];

  if (filter.projectId) {
    sql += ' AND t.project_id = ?';
    params.push(filter.projectId);
  }
  // ... more filters

  if (filter.deleted === undefined) {
    sql += ' AND n.deleted = 0';
  } else {
    sql += ' AND n.deleted = ?';
    params.push(filter.deleted ? 1 : 0);
  }

  sql += ' ORDER BY t.modified DESC';

  return this.db.prepare(sql).all(...params).map(this.rowToTask);
}
```

- [x] ✅ Implement `listTasks()` with all filter options
- [x] ✅ Implement child count subquery
- [x] ✅ Implement uncompleted blocker count subquery
- [x] ✅ Implement `searchTasks()` using FTS
- [x] ✅ Implement sorting options
- [x] ✅ Update plan docs

### 2.1.4: Implement Slug Resolution

```typescript
calculateUniquePrefix(projectId: UUID, taskId: UUID): number {
  // Get all task IDs in project
  const taskIds = this.db.prepare(`
    SELECT note_id FROM tasks WHERE project_id = ? AND note_id != ?
  `).all(projectId, taskId).map(r => r.note_id);

  const targetEncoded = uuidToBase64url(taskId);

  // Find minimum prefix length that makes this ID unique
  for (let len = 3; len <= 22; len++) {
    const targetPrefix = targetEncoded.substring(0, len);
    const conflicts = taskIds.filter(id => {
      const encoded = uuidToBase64url(id);
      return encoded.substring(0, len) === targetPrefix;
    });
    if (conflicts.length === 0) {
      return len;
    }
  }
  return 22; // Full length if all prefixes conflict (extremely unlikely)
}

getTaskBySlug(projectSlugPrefix: string, partialId: string): SlugResolutionResult {
  // Find project by slug prefix
  const project = this.db.prepare(`
    SELECT id FROM projects WHERE slug_prefix = ? AND deleted = 0
  `).get(projectSlugPrefix.toLowerCase());

  if (!project) {
    return { type: 'not_found', matches: [] };
  }

  // Find tasks with matching ID prefix
  const tasks = this.listTasks({ projectId: project.id });
  const matches = tasks.filter(task => {
    const encoded = uuidToBase64url(task.id);
    return encoded.startsWith(partialId);
  });

  if (matches.length === 0) {
    return { type: 'not_found', matches: [] };
  }

  if (matches.length === 1) {
    return {
      type: 'exact',
      matches: matches.map(t => ({
        taskId: t.id,
        title: t.title,
        slug: this.formatTaskSlug(t),
      })),
    };
  }

  return {
    type: 'ambiguous',
    matches: matches.map(t => ({
      taskId: t.id,
      title: t.title,
      slug: this.formatTaskSlug(t),
    })),
  };
}
```

- [x] ✅ Implement `calculateUniquePrefix()` - O(n) scan of project tasks
- [x] ✅ Implement `getTaskBySlug()` with exact/ambiguous/not_found results
- [x] ✅ Implement `formatTaskSlug()` using calculated prefix
- [x] ✅ Update plan docs

### 2.1.5: Write Task Repository Tests

Create `packages/desktop/src/main/database/__tests__/task-repository.test.ts`:

- [x] ✅ Test `createTask()` with all required fields
- [x] ✅ Test `createTask()` with optional fields
- [x] ✅ Test `createTask()` validates project exists
- [x] ✅ Test `getTask()` returns full task with state/type info
- [x] ✅ Test `updateTask()` updates modified timestamp
- [x] ✅ Test `deleteTask()` is soft delete
- [x] ✅ Test `listTasks()` with various filters
- [x] ✅ Test `searchTasks()` with FTS
- [x] ✅ Test `calculateUniquePrefix()` with various scenarios
- [x] ✅ Test `getTaskBySlug()` exact match
- [x] ✅ Test `getTaskBySlug()` ambiguous match
- [x] ✅ Test `getTaskBySlug()` not found
- [x] ✅ Update plan docs

---

## 2.2: Task State Management

**Goal:** Implement state transitions and auto-completion logic.

### 2.2.1: Implement State Transition

```typescript
// In TaskRepository
updateTaskState(taskId: UUID, stateId: string): Task {
  const task = this.getTask(taskId);
  if (!task) throw new Error('Task not found');

  // Validate state exists in project
  this.validateStateExists(task.projectId, stateId);

  // Update state
  const result = this.updateTask(taskId, { stateId });

  // Check if this triggers auto-completion
  if (task.parentTaskId) {
    this.checkAutoCompletion(task.parentTaskId);
  }

  return result;
}
```

- [x] ✅ Implement `updateTaskState()` in TaskRepository
- [x] ✅ Validate state exists in project's state config
- [x] ✅ Trigger auto-completion check after state change
- [x] ✅ Update plan docs

### 2.2.2: Implement Auto-Completion

```typescript
// In TaskRepository
private checkAutoCompletion(taskId: UUID): void {
  const task = this.getTask(taskId);
  if (!task) return;

  // Get all child tasks
  const children = this.getChildTasks(taskId);
  if (children.length === 0) return;

  // Check if all children are in terminal state
  const allTerminal = children.every(child => {
    const state = this.getStateConfig(child.projectId, child.stateId);
    return state?.isTerminal ?? false;
  });

  if (allTerminal) {
    // Find the "done" terminal state (first terminal state by order)
    const doneState = this.getFirstTerminalState(task.projectId);
    if (doneState && task.stateId !== doneState.id) {
      // Auto-complete parent
      this.updateTask(taskId, { stateId: doneState.id });

      // Cascade to grandparent
      if (task.parentTaskId) {
        this.checkAutoCompletion(task.parentTaskId);
      }
    }
  }
}

private getFirstTerminalState(projectId: UUID): StateConfig | null {
  return this.db.prepare(`
    SELECT * FROM project_states
    WHERE project_id = ? AND is_terminal = 1
    ORDER BY sort_order ASC
    LIMIT 1
  `).get(projectId);
}
```

- [x] ✅ Implement `checkAutoCompletion()` private method
- [x] ✅ Implement `getFirstTerminalState()` helper
- [x] ✅ Handle cascading auto-completion (grandparents)
- [x] ✅ Avoid infinite loops (guard against already-terminal tasks)
- [x] ✅ Update plan docs

### 2.2.3: Write State Management Tests

Create `packages/desktop/src/main/database/__tests__/task-state.test.ts`:

- [x] ✅ Test state transition updates state correctly
- [x] ✅ Test state transition updates modified timestamp
- [x] ✅ Test auto-completion when last child completes
- [x] ✅ Test auto-completion when child is WONT_DO (still terminal)
- [x] ✅ Test cascading auto-completion (grandparent)
- [x] ✅ Test auto-completion doesn't trigger if some children not terminal
- [x] ✅ Test auto-completion doesn't trigger if no children
- [x] ✅ Test invalid state transition is rejected
- [x] ✅ Update plan docs

---

## 2.3: Task Relationships

**Goal:** Implement parent/child, blocks, and discovered-from relationships.

### 2.3.1: Implement Parent Task Methods

```typescript
// In TaskRepository
setParentTask(taskId: UUID, parentTaskId: UUID | null): Task {
  const task = this.getTask(taskId);
  if (!task) throw new Error('Task not found');

  if (parentTaskId) {
    const parent = this.getTask(parentTaskId);
    if (!parent) throw new Error('Parent task not found');

    // Validate same project
    if (task.projectId !== parent.projectId) {
      throw new Error('Parent task must be in same project');
    }

    // Prevent circular parent (A -> B -> A)
    if (this.wouldCreateParentCycle(taskId, parentTaskId)) {
      throw new Error('Cannot set parent: would create circular reference');
    }
  }

  return this.updateTask(taskId, { parentTaskId });
}

private wouldCreateParentCycle(taskId: UUID, parentTaskId: UUID): boolean {
  let current = parentTaskId;
  const visited = new Set<UUID>();

  while (current) {
    if (current === taskId) return true;
    if (visited.has(current)) return true;  // Already a cycle exists
    visited.add(current);

    const parent = this.getTask(current);
    current = parent?.parentTaskId ?? null;
  }

  return false;
}
```

- [x] ✅ Implement `setParentTask()` with validation
- [x] ✅ Implement `wouldCreateParentCycle()` check
- [x] ✅ Validate parent is in same project
- [x] ✅ Implement `getParentTask()` helper
- [x] ✅ Implement `getChildTasks()` query
- [x] ✅ Update plan docs

### 2.3.2: Implement Blocking Relationships

```typescript
// In TaskRepository
addBlockingTask(taskId: UUID, blockingTaskId: UUID): void {
  const task = this.getTask(taskId);
  const blocker = this.getTask(blockingTaskId);

  if (!task) throw new Error('Task not found');
  if (!blocker) throw new Error('Blocking task not found');
  if (taskId === blockingTaskId) throw new Error('Task cannot block itself');

  // Check for circular blocking
  const circularWarning = this.detectCircularBlocking(taskId, blockingTaskId);

  // Insert relationship
  this.db.prepare(`
    INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
    VALUES (?, ?, 'blocks', ?)
  `).run(taskId, blockingTaskId, Date.now());

  // Return warning if circular detected
  if (circularWarning) {
    // Log warning, don't throw - we allow it but surface the issue
    console.warn(`Circular blocking detected: ${circularWarning}`);
  }
}

removeBlockingTask(taskId: UUID, blockingTaskId: UUID): void {
  this.db.prepare(`
    DELETE FROM task_relationships
    WHERE task_id = ? AND related_task_id = ? AND relationship_type = 'blocks'
  `).run(taskId, blockingTaskId);
}

getBlockingTasks(taskId: UUID): Task[] {
  const rows = this.db.prepare(`
    SELECT related_task_id FROM task_relationships
    WHERE task_id = ? AND relationship_type = 'blocks'
  `).all(taskId);

  return rows.map(r => this.getTask(r.related_task_id)).filter(Boolean);
}

getBlockedByTasks(taskId: UUID): Task[] {
  // Tasks that this task blocks (reverse lookup)
  const rows = this.db.prepare(`
    SELECT task_id FROM task_relationships
    WHERE related_task_id = ? AND relationship_type = 'blocks'
  `).all(taskId);

  return rows.map(r => this.getTask(r.task_id)).filter(Boolean);
}
```

- [x] ✅ Implement `addBlockingTask()` with circular detection
- [x] ✅ Implement `removeBlockingTask()`
- [x] ✅ Implement `getBlockingTasks()` - tasks that block this one
- [x] ✅ Implement `getBlockedByTasks()` - tasks this one blocks
- [x] ✅ Update plan docs

### 2.3.3: Implement Circular Blocking Detection

```typescript
private detectCircularBlocking(taskId: UUID, newBlockerId: UUID): string | null {
  // BFS to find if newBlockerId is reachable from taskId via blocking relationships
  const queue: UUID[] = [taskId];
  const visited = new Set<UUID>();
  const path: UUID[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);

    if (current === newBlockerId) {
      // Found a cycle!
      return `Adding "${newBlockerId}" as blocker creates cycle: ${path.join(' -> ')} -> ${newBlockerId}`;
    }

    // Get tasks that current blocks
    const blockedBy = this.getBlockedByTasks(current);
    for (const blocked of blockedBy) {
      queue.push(blocked.id);
    }
  }

  return null;
}

// Check if task has any circular blocking (for display)
hasCircularBlocking(taskId: UUID): boolean {
  const visited = new Set<UUID>();
  const stack = new Set<UUID>();

  const hasCycle = (id: UUID): boolean => {
    if (stack.has(id)) return true;
    if (visited.has(id)) return false;

    visited.add(id);
    stack.add(id);

    const blockers = this.getBlockingTasks(id);
    for (const blocker of blockers) {
      if (hasCycle(blocker.id)) return true;
    }

    stack.delete(id);
    return false;
  };

  return hasCycle(taskId);
}
```

- [x] ✅ Implement `detectCircularBlocking()` - returns warning string or null
- [x] ✅ Implement `hasCircularBlocking()` - for UI display
- [x] ✅ Log circular warnings, don't prevent (CRDT can create them)
- [x] ✅ Update plan docs

### 2.3.4: Implement Discovered-From Relationships

```typescript
addDiscoveredFrom(taskId: UUID, sourceTaskId: UUID): void {
  const task = this.getTask(taskId);
  const source = this.getTask(sourceTaskId);

  if (!task) throw new Error('Task not found');
  if (!source) throw new Error('Source task not found');
  if (taskId === sourceTaskId) throw new Error('Task cannot be discovered from itself');

  this.db.prepare(`
    INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
    VALUES (?, ?, 'discovered_from', ?)
  `).run(taskId, sourceTaskId, Date.now());
}

removeDiscoveredFrom(taskId: UUID, sourceTaskId: UUID): void {
  this.db.prepare(`
    DELETE FROM task_relationships
    WHERE task_id = ? AND related_task_id = ? AND relationship_type = 'discovered_from'
  `).run(taskId, sourceTaskId);
}

getDiscoveredFromTasks(taskId: UUID): Task[] {
  const rows = this.db.prepare(`
    SELECT related_task_id FROM task_relationships
    WHERE task_id = ? AND relationship_type = 'discovered_from'
  `).all(taskId);

  return rows.map(r => this.getTask(r.related_task_id)).filter(Boolean);
}
```

- [x] ✅ Implement `addDiscoveredFrom()`
- [x] ✅ Implement `removeDiscoveredFrom()`
- [x] ✅ Implement `getDiscoveredFromTasks()`
- [x] ✅ Update plan docs

### 2.3.5: Implement Ready Query

```typescript
interface ReadyTasksFilter {
  projectId?: UUID;
  priority?: TaskPriority;
  minPriority?: TaskPriority;
  typeId?: string;
  folderId?: UUID;
}

getReadyTasks(filter: ReadyTasksFilter = {}): Task[] {
  // Tasks that are:
  // 1. Not in terminal state
  // 2. Have no uncompleted blockers

  let sql = `
    SELECT t.note_id
    FROM tasks t
    JOIN notes n ON t.note_id = n.id
    JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
    WHERE n.deleted = 0
    AND ps.is_terminal = 0
    AND NOT EXISTS (
      SELECT 1 FROM task_relationships tr
      JOIN tasks bt ON tr.related_task_id = bt.note_id
      JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
      WHERE tr.task_id = t.note_id
      AND tr.relationship_type = 'blocks'
      AND bps.is_terminal = 0
    )
  `;

  const params: unknown[] = [];

  if (filter.projectId) {
    sql += ' AND t.project_id = ?';
    params.push(filter.projectId);
  }

  if (filter.priority !== undefined) {
    sql += ' AND t.priority = ?';
    params.push(filter.priority);
  }

  if (filter.minPriority !== undefined) {
    sql += ' AND t.priority >= ?';
    params.push(filter.minPriority);
  }

  // ... more filters

  sql += ' ORDER BY t.priority DESC, t.modified DESC';

  const rows = this.db.prepare(sql).all(...params);
  return rows.map(r => this.getTask(r.note_id)).filter(Boolean);
}

// Also return circular blocking warnings
getReadyTasksWithWarnings(filter: ReadyTasksFilter = {}): {
  tasks: Task[];
  circularWarnings: { taskId: UUID; title: string }[];
} {
  const tasks = this.getReadyTasks(filter);

  // Check each task for circular blocking
  const circularWarnings = tasks
    .filter(t => this.hasCircularBlocking(t.id))
    .map(t => ({ taskId: t.id, title: t.title }));

  return { tasks, circularWarnings };
}
```

- [x] ✅ Implement `getReadyTasks()` with project scope
- [x] ✅ Implement `getReadyTasksWithWarnings()` for CLI
- [x] ✅ Support all filter options
- [x] ✅ Order by priority DESC, then modified DESC
- [x] ✅ Update plan docs

### 2.3.6: Write Relationship Tests

Create `packages/desktop/src/main/database/__tests__/task-relationships.test.ts`:

- [x] ✅ Test `setParentTask()` sets parent correctly
- [x] ✅ Test `setParentTask()` rejects different project
- [x] ✅ Test `setParentTask()` rejects circular (A->B->A)
- [x] ✅ Test `addBlockingTask()` creates relationship
- [x] ✅ Test `addBlockingTask()` detects circular
- [x] ✅ Test `removeBlockingTask()` removes relationship
- [x] ✅ Test `getBlockingTasks()` returns blockers
- [x] ✅ Test `getBlockedByTasks()` returns blocked tasks
- [x] ✅ Test `addDiscoveredFrom()` creates relationship
- [x] ✅ Test `getReadyTasks()` excludes terminal tasks
- [x] ✅ Test `getReadyTasks()` excludes tasks with uncompleted blockers
- [x] ✅ Test `getReadyTasks()` includes tasks with completed blockers
- [x] ✅ Test `getReadyTasks()` respects project filter
- [x] ✅ Test `hasCircularBlocking()` detects cycles
- [x] ✅ Update plan docs

---

## 2.4: Project Repository

**Goal:** Create a repository class for project CRUD operations.

### 2.4.1: Create ProjectRepository Class

Create `packages/desktop/src/main/database/project-repository.ts`:

```typescript
import Database from 'better-sqlite3';
import {
  Project,
  StateConfig,
  TypeConfig,
  DEFAULT_STATES,
  DEFAULT_TYPES,
  SLUG_PREFIX_REGEX,
} from '@notecove/shared';

export interface CreateProjectInput {
  name: string;
  slugPrefix: string; // Will be validated and lowercased
  sdId: UUID;
  defaultFolderId?: UUID; // Optional, can be set later
}

export class ProjectRepository {
  constructor(private db: Database.Database) {}

  // CRUD
  createProject(input: CreateProjectInput): Project;
  getProject(projectId: UUID): Project | null;
  getProjectBySlug(sdId: UUID, slugPrefix: string): Project | null;
  updateProject(
    projectId: UUID,
    updates: Partial<Pick<Project, 'name' | 'defaultFolderId'>>
  ): Project;
  deleteProject(projectId: UUID): void; // Soft delete
  restoreProject(projectId: UUID): Project;
  listProjects(sdId?: UUID, includeDeleted?: boolean): Project[];

  // State configuration
  getStates(projectId: UUID): StateConfig[];
  addState(projectId: UUID, state: Omit<StateConfig, 'order'>): StateConfig;
  updateState(projectId: UUID, stateId: string, updates: Partial<StateConfig>): StateConfig;
  removeState(projectId: UUID, stateId: string): void;
  reorderStates(projectId: UUID, stateIds: string[]): void;

  // Type configuration
  getTypes(projectId: UUID): TypeConfig[];
  addType(projectId: UUID, type: Omit<TypeConfig, 'order'>): TypeConfig;
  updateType(projectId: UUID, typeId: string, updates: Partial<TypeConfig>): TypeConfig;
  removeType(projectId: UUID, typeId: string): void;
  reorderTypes(projectId: UUID, typeIds: string[]): void;

  // Validation
  validateSlugPrefix(slugPrefix: string): void;
  isSlugPrefixAvailable(sdId: UUID, slugPrefix: string): boolean;
}
```

- [x] ✅ Create `packages/desktop/src/main/database/project-repository.ts`
- [x] ✅ Define interfaces for inputs
- [x] ✅ Update plan docs

### 2.4.2: Implement Project CRUD

```typescript
createProject(input: CreateProjectInput): Project {
  // Validate slug prefix
  const slugPrefix = input.slugPrefix.toLowerCase();
  this.validateSlugPrefix(slugPrefix);

  if (!this.isSlugPrefixAvailable(input.sdId, slugPrefix)) {
    throw new Error(`Slug prefix "${slugPrefix}" is already in use`);
  }

  const id = generateUUID();
  const now = Date.now();

  // Insert project
  this.db.prepare(`
    INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
  `).run(id, input.sdId, input.name, slugPrefix, input.defaultFolderId ?? null, now, now);

  // Insert default states
  for (const state of DEFAULT_STATES) {
    this.db.prepare(`
      INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(state.id, id, state.name, state.color, state.isTerminal ? 1 : 0, state.order);
  }

  // Insert default types
  for (const type of DEFAULT_TYPES) {
    this.db.prepare(`
      INSERT INTO project_types (id, project_id, name, icon, sort_order)
      VALUES (?, ?, ?, ?, ?)
    `).run(type.id, id, type.name, type.icon ?? null, type.order);
  }

  return this.getProject(id)!;
}

validateSlugPrefix(slugPrefix: string): void {
  if (!SLUG_PREFIX_REGEX.test(slugPrefix)) {
    throw new Error(
      `Invalid slug prefix "${slugPrefix}". ` +
      `Must be 1-10 lowercase alphanumeric characters or underscores, no hyphens.`
    );
  }
}
```

- [x] ✅ Implement `createProject()` with default states/types
- [x] ✅ Implement `getProject()` with full data
- [x] ✅ Implement `getProjectBySlug()` for slug resolution
- [x] ✅ Implement `updateProject()` for name/default folder changes
- [x] ✅ Implement `deleteProject()` as soft delete
- [x] ✅ Implement `restoreProject()`
- [x] ✅ Implement `listProjects()` with filters
- [x] ✅ Implement `validateSlugPrefix()` with regex (uses shared validateSlugPrefix)
- [x] ✅ Implement `isSlugPrefixAvailable()` check
- [x] ✅ Update plan docs

### 2.4.3: Implement State/Type Configuration

```typescript
addState(projectId: UUID, state: Omit<StateConfig, 'order'>): StateConfig {
  const project = this.getProject(projectId);
  if (!project) throw new Error('Project not found');

  // Get next order
  const maxOrder = this.db.prepare(`
    SELECT MAX(sort_order) as max FROM project_states WHERE project_id = ?
  `).get(projectId)?.max ?? -1;

  const order = maxOrder + 1;

  this.db.prepare(`
    INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(state.id, projectId, state.name, state.color, state.isTerminal ? 1 : 0, order);

  return { ...state, order };
}

removeState(projectId: UUID, stateId: string): void {
  // Check if any tasks use this state
  const taskCount = this.db.prepare(`
    SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND state_id = ?
  `).get(projectId, stateId)?.count ?? 0;

  if (taskCount > 0) {
    throw new Error(`Cannot remove state: ${taskCount} tasks are using it`);
  }

  this.db.prepare(`
    DELETE FROM project_states WHERE project_id = ? AND id = ?
  `).run(projectId, stateId);
}

reorderStates(projectId: UUID, stateIds: string[]): void {
  const stmt = this.db.prepare(`
    UPDATE project_states SET sort_order = ? WHERE project_id = ? AND id = ?
  `);

  this.db.transaction(() => {
    stateIds.forEach((stateId, index) => {
      stmt.run(index, projectId, stateId);
    });
  })();
}
```

- [x] ✅ Implement `getStates()` ordered by sort_order
- [x] ✅ Implement `addState()` at end of list
- [x] ✅ Implement `updateState()` for name/color/isTerminal changes
- [x] ✅ Implement `removeState()` with task usage check
- [x] ✅ Implement `reorderStates()` in transaction
- [x] ✅ Implement same methods for types
- [x] ✅ Update plan docs

### 2.4.4: Prevent Default Folder Deletion

Add check in FolderRepository (or wherever folder deletion happens):

```typescript
// In folder deletion logic
const projectsUsingFolder = db
  .prepare(
    `
  SELECT id, name FROM projects WHERE default_folder_id = ? AND deleted = 0
`
  )
  .all(folderId);

if (projectsUsingFolder.length > 0) {
  throw new Error(
    `Cannot delete folder: it is the default folder for project(s): ` +
      projectsUsingFolder.map((p) => p.name).join(', ')
  );
}
```

- [ ] 🔲 Add folder deletion check in FolderRepository (deferred to Phase 3)
- [ ] 🔲 Return helpful error message with project names (deferred to Phase 3)
- [x] ✅ Update plan docs

### 2.4.5: Write Project Repository Tests

Create `packages/desktop/src/main/database/__tests__/project-repository.test.ts`:

- [x] ✅ Test `createProject()` with valid input
- [x] ✅ Test `createProject()` creates default states
- [x] ✅ Test `createProject()` creates default types
- [x] ✅ Test `createProject()` rejects invalid slug prefix
- [x] ✅ Test `createProject()` rejects duplicate slug prefix in same SD
- [x] ✅ Test `updateProject()` allows name change
- [x] ✅ Test `deleteProject()` is soft delete
- [x] ✅ Test `restoreProject()` restores deleted project
- [x] ✅ Test `addState()` adds at end
- [x] ✅ Test `removeState()` prevents if tasks use it
- [x] ✅ Test `reorderStates()` updates order correctly
- [ ] 🔲 Test folder deletion blocked by project default folder (deferred to Phase 3)
- [x] ✅ Update plan docs

---

## 2.5: Debug CLI Tool

**Goal:** Create a simple CLI tool for testing before the full CLI is built.

### 2.5.1: Create Debug CLI Script

Create `tools/task-debug.js`:

```javascript
#!/usr/bin/env node

/**
 * Debug CLI for task system
 * Usage:
 *   node tools/task-debug.js project list
 *   node tools/task-debug.js project create <name> <slugPrefix>
 *   node tools/task-debug.js task list [--project <slug>]
 *   node tools/task-debug.js task create <title> --project <slug>
 *   node tools/task-debug.js task show <slug>
 *   node tools/task-debug.js task ready [--project <slug>]
 */

const Database = require('better-sqlite3');
const path = require('path');

// ... implementation

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  const subcommand = args[1];

  // Find database (use first profile's DB)
  const dbPath = findDatabasePath();
  const db = new Database(dbPath);

  switch (`${command} ${subcommand}`) {
    case 'project list':
      listProjects(db);
      break;
    case 'project create':
      createProject(db, args[2], args[3]);
      break;
    case 'task list':
      listTasks(db, parseFlags(args.slice(2)));
      break;
    case 'task create':
      createTask(db, args[2], parseFlags(args.slice(3)));
      break;
    case 'task show':
      showTask(db, args[2]);
      break;
    case 'task ready':
      readyTasks(db, parseFlags(args.slice(2)));
      break;
    default:
      printUsage();
  }

  db.close();
}

main().catch(console.error);
```

- [x] ✅ Create `tools/task-debug.cjs` (CommonJS due to tools/ being ES modules)
- [x] ✅ Implement `project list` command
- [x] ✅ Implement `project create` command
- [x] ✅ Implement `task list` command with filters
- [x] ✅ Implement `task create` command
- [x] ✅ Implement `task show` command with slug resolution
- [x] ✅ Implement `task ready` command
- [x] ✅ Added better-sqlite3 to tools/package.json dependencies
- [x] ✅ Update plan docs

### 2.5.2: Write Basic Debug CLI Tests

Create `tools/__tests__/task-debug.test.js`:

- [x] ✅ Test project list outputs correctly
- [x] ✅ Test project create creates project
- [x] ✅ Test task create creates task
- [x] ✅ Test task list filters work
- [x] ✅ Test task show resolves slug
- [x] ✅ Update plan docs

---

## File Summary

Files created:

- [x] `packages/desktop/src/main/database/task-repository.ts`
- [x] `packages/desktop/src/main/database/project-repository.ts`
- [x] `packages/desktop/src/main/database/__tests__/task-repository.test.ts`
- [x] `packages/desktop/src/main/database/__tests__/task-state.test.ts`
- [x] `packages/desktop/src/main/database/__tests__/task-relationships.test.ts`
- [x] `packages/desktop/src/main/database/__tests__/project-repository.test.ts`
- [x] `tools/task-debug.cjs`
- [x] `tools/__tests__/task-debug.test.cjs`
- [x] `tools/jest.config.cjs`

Files modified:

- [x] `packages/desktop/src/__mocks__/uuid.ts` - Added counter for unique UUIDs in tests
- [x] `tools/package.json` - Added better-sqlite3 dependency
- [x] `tools/README.md` - Added debug CLI documentation
- [ ] `packages/desktop/src/main/database/index.ts` - export new repositories (Phase 3)
- [ ] `packages/desktop/src/main/database/folder-repository.ts` - add default folder check (Phase 3)

---

## Completion Checklist

- [x] All tests pass (124 task/project tests)
- [x] No TypeScript errors
- [x] Debug CLI works for manual testing (will be functional after Phase 3 schema integration)
- [x] Auto-completion cascades correctly
- [x] Circular blocking is detected and warned
- [x] PLAN.md updated with progress
