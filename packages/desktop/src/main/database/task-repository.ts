/**
 * Task Repository
 * Handles all task cache operations
 *
 * Tasks are notes with additional project management metadata.
 * The task content (description) is stored in the notes table,
 * while task-specific metadata (state, priority, etc.) is in the tasks table.
 */

import { generateKeyBetween } from 'fractional-indexing';
import type {
  DatabaseAdapter,
  EntityId,
  Task,
  CreateTaskInput,
  UpdateTaskInput,
  TaskPriority,
  TaskBoardPosition,
  FormattedSlug,
  SlugResolutionResult,
  UnifiedSearchResult,
  TagFilter,
} from '@notecove/shared';
import {
  DEFAULT_PRIORITY,
  normalizeUuid,
  formatTaskSlug,
  formatTaskSlugs,
  calculateUniquePrefixLength,
  calculatePerTaskPrefixLengths,
  MIN_UNIQUE_PREFIX_LENGTH,
  generateBase32Id,
  isTaskSlugPattern,
  isBase64UrlPattern,
  parseTaskSlug,
  resolveLinksBatched,
  extractSnippet,
} from '@notecove/shared';
import { transformForFts } from './adapter';
import { buildTagFilterSQL } from './tag-filter-sql';

/**
 * Safely format a slug, falling back to a simple prefix if normalizeUuid fails
 * (e.g., for test IDs that aren't valid UUIDs or Base32 IDs).
 */
function safeFormatSlug(projectSlugPrefix: string, taskId: string): FormattedSlug {
  try {
    return formatTaskSlug(projectSlugPrefix, taskId, MIN_UNIQUE_PREFIX_LENGTH);
  } catch {
    const prefix = taskId.substring(0, MIN_UNIQUE_PREFIX_LENGTH);
    const rest = taskId.substring(MIN_UNIQUE_PREFIX_LENGTH);
    return {
      full: `${projectSlugPrefix}-${prefix}:${rest}`,
      short: `${projectSlugPrefix}-${prefix}`,
      uniquePrefix: prefix,
      rest,
    };
  }
}
import { syncNoteIndexes, type NoteIndexDb } from '../sync-note-indexes.js';

/**
 * Task cache entry (denormalized for efficient display)
 */
export interface TaskCache extends Task {
  /** State display name */
  stateName: string;
  /** State display color */
  stateColor: string;
  /** Whether state is terminal */
  isTerminal: boolean;
  /** Type display names (resolved from typeIds) */
  typeNames: string[];
  /** Number of child tasks */
  childCount: number;
  /** Whether any child tasks themselves have children */
  hasGrandchildren: boolean;
  /** Whether any grandchild tasks themselves have children */
  hasGreatGrandchildren: boolean;
  /** Whether task has uncompleted blockers */
  hasUncompletedBlockers: boolean;
  /** Total number of blocking tasks */
  blockerCount: number;
  /** Number of discovered-from relationships */
  discoveredFromCount: number;
  /** Project slug prefix for slug generation */
  projectSlugPrefix: string;
  /** Number of comment threads on this task */
  commentCount: number;
  /** Pre-computed slug with per-task adaptive prefix */
  slug: FormattedSlug;
}

/**
 * Filter options for listing tasks
 */
export interface TaskFilter {
  /** Filter by project */
  projectId?: EntityId;
  /** Filter by state */
  stateId?: string;
  /** Filter by multiple states */
  stateIds?: string[];
  /** Filter by folder (null = no folder) */
  folderId?: EntityId | null;
  /** Include tasks in subfolders */
  includeFolderDescendants?: boolean;
  /** Filter by parent task (null = root tasks only) */
  parentTaskId?: EntityId | null;
  /** Filter by exact priority */
  priority?: TaskPriority;
  /** Filter by minimum priority */
  minPriority?: TaskPriority;
  /** Filter by type (null = no type) */
  typeId?: string | null;
  /** Filter by multiple types (OR logic) */
  typeIds?: string[];
  /** Filter by terminal state */
  isTerminal?: boolean;
  /** Filter by has blockers */
  hasBlockers?: boolean;
  /** Filter by created after timestamp */
  createdAfter?: number;
  /** Filter by created before timestamp */
  createdBefore?: number;
  /** Filter by modified after timestamp */
  modifiedAfter?: number;
  /** Filter by modified before timestamp */
  modifiedBefore?: number;
  /** Include deleted tasks (default: false) */
  deleted?: boolean;
  /** Storage directory ID */
  sdId?: EntityId;
  /** Limit results */
  limit?: number;
  /** Tag filter (include/exclude by tag IDs) */
  tagFilter?: TagFilter;
  /** Filter by assignee IDs (any match) */
  assigneeIds?: string[];
  /** Only return unassigned tasks (assignee_id IS NULL) */
  unassigned?: boolean;
}

/**
 * Database row type for task queries
 */
interface TaskRow {
  note_id: string;
  title: string;
  sd_id: string;
  folder_id: string | null;
  created: number;
  modified: number;
  deleted: number;
  pinned: number;
  content_preview: string;
  project_id: string;
  state_id: string;
  priority: number;
  type_id: string | null;
  type_ids_json: string | null;
  parent_task_id: string | null;
  position: string | null;
  list_position: string | null;
  folder_list_position: string | null;
  assignee_id: string | null;
  task_created: number;
  task_modified: number;
  state_name: string;
  state_color: string;
  is_terminal: number;
  type_names_json: string | null;
  child_count: number;
  has_grandchildren: number;
  has_great_grandchildren: number;
  uncompleted_blocker_count: number;
  blocker_count: number;
  discovered_from_count: number;
  project_slug_prefix: string;
  comment_count: number;
}

/**
 * Build an FTS5 query with proper escaping for special characters.
 * Terms containing FTS5 special characters are quoted to prevent syntax errors.
 * Special characters include: - : . ` ^ ( ) * "
 * Terms >= 3 chars get prefix matching.
 */
function buildFts5Query(query: string): string {
  return query
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => {
      // Quote terms containing special FTS5 characters
      // Includes: / . - ' , ; % ? = ` + @ : ^ $ ( ) { } [ ] \ | ! & ~ < > *
      const needsQuoting = /[/@:.^$(){}[\]\\|!&~<>'\-,;%?=`+*]/.test(word);
      const escaped = word.replace(/"/g, '""'); // Escape any quotes
      if (needsQuoting) {
        // Put wildcard outside the quotes for prefix matching
        return word.length >= 3 ? `"${escaped}"*` : `"${escaped}"`;
      }
      return word.length >= 3 ? `${escaped}*` : escaped;
    })
    .join(' ');
}

/**
 * Resolved task data ready for CRDT initialization and SQL insertion.
 * Returned by prepareTaskCreation(); consumed by initializeNote() and insertPreparedTask().
 */
export interface PreparedTaskCreation {
  id: string;
  sdId: string;
  folderId: string | null;
  stateId: string;
  priority: TaskPriority;
  title: string;
  projectId: string;
  typeId: string | null;
  typeIds: string[];
  parentTaskId: string | null;
  assigneeId: string | null;
  content: string | undefined;
  contentPreview: string;
  contentText: string;
  listPosition: string;
  created: number;
  modified: number;
}

export class TaskRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  /**
   * Validate input and resolve all defaults for a new task without writing to the database.
   *
   * Returns a PreparedTaskCreation with the pre-generated ID, resolved sdId/folderId/stateId,
   * and computed timestamps. Callers use this to initialize the CRDT before calling
   * insertPreparedTask() to write to SQL — ensuring CRDT-before-SQL ordering at creation time,
   * consistent with the mutation tenet.
   */
  async prepareTaskCreation(input: CreateTaskInput): Promise<PreparedTaskCreation> {
    const id = input.id ?? generateBase32Id();
    const now = Date.now();

    // Get project to validate and get defaults
    const project = await this.adapter.get<{
      id: string;
      sd_id: string;
      default_folder_id: string | null;
      deleted: number;
    }>('SELECT id, sd_id, default_folder_id, deleted FROM projects WHERE id = ?', [
      input.projectId,
    ]);

    if (!project) {
      throw new Error(`Project not found: ${input.projectId}`);
    }
    if (project.deleted) {
      throw new Error(`Cannot create task in deleted project: ${input.projectId}`);
    }

    // Get initial state (first non-terminal state by order)
    const initialState =
      input.stateId ??
      (
        await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ? AND is_terminal = 0 ORDER BY sort_order ASC LIMIT 1',
          [input.projectId]
        )
      )?.id;

    if (!initialState) {
      throw new Error(`No initial state found for project: ${input.projectId}`);
    }

    // Validate state exists if provided
    if (input.stateId) {
      const state = await this.adapter.get<{ id: string }>(
        'SELECT id FROM project_states WHERE project_id = ? AND id = ?',
        [input.projectId, input.stateId]
      );
      if (!state) {
        throw new Error(`State not found: ${input.stateId}`);
      }
    }

    // Validate type exists if provided (single typeId)
    if (input.typeId) {
      const type = await this.adapter.get<{ id: string }>(
        'SELECT id FROM project_types WHERE project_id = ? AND id = ?',
        [input.projectId, input.typeId]
      );
      if (!type) {
        throw new Error(`Type not found: ${input.typeId}`);
      }
    }

    // Validate all types exist if typeIds provided
    if (input.typeIds && input.typeIds.length > 0) {
      for (const tid of input.typeIds) {
        const type = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_types WHERE project_id = ? AND id = ?',
          [input.projectId, tid]
        );
        if (!type) {
          throw new Error(`Type not found: ${tid}`);
        }
      }
    }

    // Validate parent task exists and is in same project
    if (input.parentTaskId) {
      const parentTask = await this.adapter.get<{ project_id: string }>(
        'SELECT project_id FROM tasks WHERE note_id = ?',
        [input.parentTaskId]
      );
      if (!parentTask) {
        throw new Error(`Parent task not found: ${input.parentTaskId}`);
      }
      if (parentTask.project_id !== input.projectId) {
        throw new Error('Parent task must be in the same project');
      }
    }

    // Compute list position now so CRDT and SQL receive the same value
    const lastTask = await this.adapter.get<{ list_position: string | null }>(
      `SELECT list_position FROM tasks WHERE project_id = ? ORDER BY created DESC LIMIT 1`,
      [input.projectId]
    );
    const listPosition = generateKeyBetween(lastTask?.list_position ?? null, null);

    const folderId = input.folderId ?? project.default_folder_id;
    const priority = input.priority ?? DEFAULT_PRIORITY;
    const contentText = input.content ?? '';
    const contentPreview = contentText ? extractSnippet(contentText, 200, false) : '';

    // Resolve typeIds: explicit typeIds array takes precedence over typeId
    const resolvedTypeIds =
      input.typeIds && input.typeIds.length > 0
        ? input.typeIds
        : input.typeId
          ? [input.typeId]
          : [];
    const resolvedTypeId =
      resolvedTypeIds.length > 0 ? resolvedTypeIds[0]! : (input.typeId ?? null);

    return {
      id,
      sdId: project.sd_id,
      folderId,
      stateId: initialState,
      priority,
      title: input.title,
      projectId: input.projectId,
      typeId: resolvedTypeId,
      typeIds: resolvedTypeIds,
      parentTaskId: input.parentTaskId ?? null,
      assigneeId: input.assigneeId ?? null,
      content: input.content,
      contentPreview,
      contentText,
      listPosition,
      created: now,
      modified: now,
    };
  }

  /**
   * Write a prepared task to the database (SQL only — CRDT must already be initialized).
   *
   * Call prepareTaskCreation() first, initialize the CRDT with the returned data,
   * then call this method. This maintains CRDT-before-SQL ordering at creation time.
   */
  async insertPreparedTask(prepared: PreparedTaskCreation): Promise<TaskCache> {
    // Insert note record
    await this.adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
      [
        prepared.id,
        prepared.title,
        prepared.sdId,
        prepared.folderId,
        prepared.created,
        prepared.modified,
        prepared.contentPreview,
        prepared.contentText,
      ]
    );

    // Insert task record (Kanban position is null until first added to board)
    const typeIdsJson = prepared.typeIds.length > 1 ? JSON.stringify(prepared.typeIds) : null;
    await this.adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, type_ids_json, parent_task_id, position, list_position, folder_list_position, assignee_id, created, modified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        prepared.id,
        prepared.projectId,
        prepared.stateId,
        prepared.priority,
        prepared.typeId,
        typeIdsJson,
        prepared.parentTaskId,
        null,
        prepared.listPosition,
        null,
        prepared.assigneeId,
        prepared.created,
        prepared.modified,
      ]
    );

    // Update FTS with transformations for hashtags and slash commands.
    // Delete first to prevent duplicate FTS entries.
    await this.adapter.exec('DELETE FROM tasks_fts WHERE note_id = ?', [prepared.id]);
    await this.adapter.exec('INSERT INTO tasks_fts(note_id, title, content) VALUES (?, ?, ?)', [
      prepared.id,
      transformForFts(prepared.title),
      transformForFts(prepared.contentText),
    ]);

    const task = await this.getTask(prepared.id);
    if (!task) {
      throw new Error('Failed to create task');
    }
    return task;
  }

  /**
   * Create a new task (convenience wrapper: prepare + insert in one call).
   *
   * For handlers that need CRDT-before-SQL ordering, use prepareTaskCreation() +
   * insertPreparedTask() directly instead.
   */
  async createTask(input: CreateTaskInput): Promise<TaskCache> {
    const prepared = await this.prepareTaskCreation(input);
    return this.insertPreparedTask(prepared);
  }

  /**
   * Get a task by ID
   */
  async getTask(taskId: EntityId): Promise<TaskCache | null> {
    const row = await this.adapter.get<TaskRow>(this.buildTaskQuery('WHERE t.note_id = ?'), [
      taskId,
    ]);
    if (!row) return null;
    const task = this.mapTaskRow(row);
    return this.attachSlugForSingleTask(task);
  }

  /**
   * Batch fetch multiple tasks by ID in a single query.
   * Returns only tasks that exist (non-existent IDs are silently skipped).
   */
  async getTasks(taskIds: EntityId[]): Promise<TaskCache[]> {
    if (taskIds.length === 0) return [];

    const placeholders = taskIds.map(() => '?').join(',');
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(`WHERE t.note_id IN (${placeholders})`),
      taskIds
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Lightweight batch existence check for task IDs.
   * Returns a Set of IDs that exist in the tasks table.
   */
  async taskIdsExist(taskIds: EntityId[]): Promise<Set<string>> {
    if (taskIds.length === 0) return new Set();

    const placeholders = taskIds.map(() => '?').join(',');
    const rows = await this.adapter.all<{ note_id: string }>(
      `SELECT note_id FROM tasks WHERE note_id IN (${placeholders})`,
      taskIds
    );
    return new Set(rows.map((r) => r.note_id));
  }

  /**
   * Update a task
   */
  async updateTask(taskId: EntityId, input: UpdateTaskInput): Promise<TaskCache> {
    const task = await this.getTask(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const now = Date.now();
    const updates: string[] = [];
    const params: unknown[] = [];

    // Note updates
    if (input.title !== undefined) {
      await this.adapter.exec('UPDATE notes SET title = ?, modified = ? WHERE id = ?', [
        input.title,
        now,
        taskId,
      ]);
      await this.adapter.exec('UPDATE tasks_fts SET title = ? WHERE note_id = ?', [
        transformForFts(input.title),
        taskId,
      ]);
    }

    if (input.folderId !== undefined) {
      await this.adapter.exec('UPDATE notes SET folder_id = ?, modified = ? WHERE id = ?', [
        input.folderId,
        now,
        taskId,
      ]);
    }

    // Task updates
    let hasSignificantUpdates = false;

    if (input.stateId !== undefined) {
      // Validate state exists
      const state = await this.adapter.get<{ id: string }>(
        'SELECT id FROM project_states WHERE project_id = ? AND id = ?',
        [task.projectId, input.stateId]
      );
      if (!state) {
        throw new Error(`State not found: ${input.stateId}`);
      }
      updates.push('state_id = ?');
      params.push(input.stateId);
      hasSignificantUpdates = true;
    }

    if (input.priority !== undefined) {
      updates.push('priority = ?');
      params.push(input.priority);
      hasSignificantUpdates = true;
    }

    if (input.typeId !== undefined) {
      if (input.typeId !== null) {
        // Validate type exists
        const type = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_types WHERE project_id = ? AND id = ?',
          [task.projectId, input.typeId]
        );
        if (!type) {
          throw new Error(`Type not found: ${input.typeId}`);
        }
      }
      updates.push('type_id = ?');
      params.push(input.typeId);
      hasSignificantUpdates = true;
    }

    if (input.typeIds !== undefined) {
      // Validate all types exist
      for (const tid of input.typeIds) {
        const type = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_types WHERE project_id = ? AND id = ?',
          [task.projectId, tid]
        );
        if (!type) {
          throw new Error(`Type not found: ${tid}`);
        }
      }
      const typeIdsJson = input.typeIds.length > 1 ? JSON.stringify(input.typeIds) : null;
      updates.push('type_ids_json = ?');
      params.push(typeIdsJson);
      // Also update type_id to the first type for backwards compat
      if (input.typeIds.length > 0) {
        updates.push('type_id = ?');
        params.push(input.typeIds[0]);
      } else {
        updates.push('type_id = ?');
        params.push(null);
      }
      hasSignificantUpdates = true;
    }

    if (input.parentTaskId !== undefined) {
      if (input.parentTaskId !== null) {
        // Validate parent task exists and is in same project
        const parentTask = await this.adapter.get<{ project_id: string }>(
          'SELECT project_id FROM tasks WHERE note_id = ?',
          [input.parentTaskId]
        );
        if (!parentTask) {
          throw new Error(`Parent task not found: ${input.parentTaskId}`);
        }
        if (parentTask.project_id !== task.projectId) {
          throw new Error('Parent task must be in the same project');
        }
        // Check for circular parent reference
        if (await this.wouldCreateParentCycle(taskId, input.parentTaskId)) {
          throw new Error('Cannot set parent: would create circular reference');
        }
      }
      updates.push('parent_task_id = ?');
      params.push(input.parentTaskId);
      hasSignificantUpdates = true;
    }

    if (input.position !== undefined) {
      updates.push('position = ?');
      params.push(input.position);
    }

    if (input.listPosition !== undefined) {
      updates.push('list_position = ?');
      params.push(input.listPosition);
    }

    if (input.folderListPosition !== undefined) {
      updates.push('folder_list_position = ?');
      params.push(input.folderListPosition);
    }

    if (input.assigneeId !== undefined) {
      updates.push('assignee_id = ?');
      params.push(input.assigneeId);
    }

    if (updates.length > 0) {
      updates.push('modified = ?');
      params.push(now);
      params.push(taskId);

      await this.adapter.exec(`UPDATE tasks SET ${updates.join(', ')} WHERE note_id = ?`, params);
    }

    if (hasSignificantUpdates) {
      await this.adapter.exec('UPDATE notes SET modified = ? WHERE id = ?', [now, taskId]);
    }

    const updatedTask = await this.getTask(taskId);
    if (!updatedTask) {
      throw new Error('Failed to update task');
    }
    return updatedTask;
  }

  /**
   * Move a task to a different project.
   * Maps state/type by name, clears parent if cross-project, updates folder to target default.
   * Subtasks are NOT moved — their parentTaskId is cleared.
   */
  async moveTaskToProject(
    taskId: EntityId,
    targetProjectId: EntityId,
    overrides?: { stateId?: string; typeId?: string | null },
    options?: { preserveParent?: boolean; preserveFolder?: boolean }
  ): Promise<{ task: TaskCache; affectedChildIds: EntityId[] }> {
    const task = await this.getTask(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    // Validate target project exists
    const targetProject = await this.adapter.get<{
      id: string;
      default_folder_id: string | null;
    }>('SELECT id, default_folder_id FROM projects WHERE id = ? AND deleted = 0', [
      targetProjectId,
    ]);
    if (!targetProject) {
      throw new Error(`Target project not found: ${targetProjectId}`);
    }

    // Get target project states and types
    const targetStates = await this.adapter.all<{
      id: string;
      name: string;
      is_terminal: number;
      sort_order: number;
    }>(
      'SELECT id, name, is_terminal, sort_order FROM project_states WHERE project_id = ? ORDER BY sort_order',
      [targetProjectId]
    );
    const targetTypes = await this.adapter.all<{
      id: string;
      name: string;
    }>('SELECT id, name FROM project_types WHERE project_id = ?', [targetProjectId]);

    // Resolve state: use override, or map by name, or first non-terminal
    let newStateId: string;
    if (overrides?.stateId) {
      newStateId = overrides.stateId;
    } else {
      const matchedState = targetStates.find((s) => s.name === task.stateName);
      if (matchedState) {
        newStateId = matchedState.id;
      } else {
        const firstNonTerminal = targetStates.find((s) => !s.is_terminal);
        const fallbackId = firstNonTerminal?.id ?? targetStates[0]?.id;
        if (!fallbackId) {
          throw new Error('Target project has no states');
        }
        newStateId = fallbackId;
      }
    }

    // Resolve type: use override, or map by name, or clear
    let newTypeId: string | null;
    if (overrides?.typeId !== undefined) {
      newTypeId = overrides.typeId;
    } else if (task.typeId && task.typeNames.length > 0) {
      const matchedType = targetTypes.find((t) => t.name === task.typeNames[0]);
      newTypeId = matchedType?.id ?? null;
    } else {
      newTypeId = null;
    }

    const newParentTaskId: string | null = options?.preserveParent ? task.parentTaskId : null;

    const now = Date.now();

    // Determine the folder for the moved task:
    // - preserveFolder === true:  always keep existing folder (never assign project default)
    // - preserveFolder === false: explicitly move to project's default folder
    // - undefined (default):      keep existing folder if task has one; else assign project default
    const newFolderId: string | null = (() => {
      if (options?.preserveFolder === true) return task.folderId ?? null;
      if (options?.preserveFolder === false) return targetProject.default_folder_id;
      return task.folderId ?? targetProject.default_folder_id;
    })();

    // Update the task (clear position/list_position since they're project-specific)
    await this.adapter.exec(
      `UPDATE tasks SET project_id = ?, state_id = ?, type_id = ?, parent_task_id = ?, position = NULL, list_position = NULL, folder_list_position = NULL, modified = ?
       WHERE note_id = ?`,
      [targetProjectId, newStateId, newTypeId, newParentTaskId, now, taskId]
    );

    // Update folder in notes table only when it needs to change
    if (newFolderId !== null && newFolderId !== task.folderId) {
      await this.adapter.exec('UPDATE notes SET folder_id = ?, modified = ? WHERE id = ?', [
        newFolderId,
        now,
        taskId,
      ]);
    }

    // Find children that reference this task
    const children = await this.adapter.all<{ note_id: string }>(
      'SELECT note_id FROM tasks WHERE parent_task_id = ?',
      [taskId]
    );
    const childIds = children.map((c) => c.note_id);

    // Clear parentTaskId on children only when not preserving parent references.
    // affectedChildIds reports which children were actually modified.
    let affectedChildIds: EntityId[] = [];
    if (!options?.preserveParent && childIds.length > 0) {
      await this.adapter.exec(
        'UPDATE tasks SET parent_task_id = NULL, modified = ? WHERE parent_task_id = ?',
        [now, taskId]
      );
      affectedChildIds = childIds;
    }

    const result = await this.getTask(taskId);
    if (!result) {
      throw new Error('Failed to move task');
    }
    return { task: result, affectedChildIds };
  }

  /**
   * Move a task to a project in a different Storage Directory (cross-SD migration).
   *
   * Creates a new task record Y with a caller-supplied ID, soft-deletes the old record X,
   * and returns Y. File-level CRDT migration (CrdtMigrationService) must be called by
   * the caller BEFORE this method — this method only handles the SQL layer.
   *
   * State and type are mapped by name; type is cleared when no match exists in the target.
   * Created timestamp is preserved from X; modified is set to now.
   */
  async moveTaskToProjectCrossSD(
    taskId: EntityId,
    newTaskId: EntityId,
    targetProjectId: EntityId,
    overrides?: { stateId?: string; typeId?: string | null }
  ): Promise<TaskCache> {
    const task = await this.getTask(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const targetProject = await this.adapter.get<{
      sd_id: string;
      default_folder_id: string | null;
    }>('SELECT sd_id, default_folder_id FROM projects WHERE id = ? AND deleted = 0', [
      targetProjectId,
    ]);
    if (!targetProject) {
      throw new Error(`Target project not found: ${targetProjectId}`);
    }

    const targetStates = await this.adapter.all<{
      id: string;
      name: string;
      is_terminal: number;
      sort_order: number;
    }>(
      'SELECT id, name, is_terminal, sort_order FROM project_states WHERE project_id = ? ORDER BY sort_order',
      [targetProjectId]
    );
    const targetTypes = await this.adapter.all<{ id: string; name: string }>(
      'SELECT id, name FROM project_types WHERE project_id = ?',
      [targetProjectId]
    );

    // Map state: override > name match > first non-terminal
    let newStateId: string;
    if (overrides?.stateId) {
      newStateId = overrides.stateId;
    } else {
      const matchedState = targetStates.find((s) => s.name === task.stateName);
      if (matchedState) {
        newStateId = matchedState.id;
      } else {
        const firstNonTerminal = targetStates.find((s) => !s.is_terminal);
        const fallbackId = firstNonTerminal?.id ?? targetStates[0]?.id;
        if (!fallbackId) {
          throw new Error('Target project has no states');
        }
        newStateId = fallbackId;
      }
    }

    // Map type: override > name match > null
    let newTypeId: string | null;
    if (overrides?.typeId !== undefined) {
      newTypeId = overrides.typeId;
    } else if (task.typeId && task.typeNames.length > 0) {
      const matchedType = targetTypes.find((t) => t.name === task.typeNames[0]);
      newTypeId = matchedType?.id ?? null;
    } else {
      newTypeId = null;
    }

    const now = Date.now();
    const newFolderId = targetProject.default_folder_id;

    // Create Y's note record (preserve created; set modified to now; use target SD)
    await this.adapter.exec(
      `INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        newTaskId,
        task.title,
        targetProject.sd_id,
        newFolderId,
        task.created,
        now,
        task.pinned ? 1 : 0,
        task.contentPreview,
        '',
      ]
    );

    // Create Y's task record (position/parent cleared — cross-project move)
    const initialListPosition = generateKeyBetween(null, null);
    await this.adapter.exec(
      `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, created, modified)
       VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?)`,
      [
        newTaskId,
        targetProjectId,
        newStateId,
        task.priority,
        newTypeId,
        initialListPosition,
        task.created,
        now,
      ]
    );

    // FTS for Y
    await this.adapter.exec('DELETE FROM tasks_fts WHERE note_id = ?', [newTaskId]);
    await this.adapter.exec('INSERT INTO tasks_fts(note_id, title, content) VALUES (?, ?, ?)', [
      newTaskId,
      transformForFts(task.title),
      transformForFts(''),
    ]);

    // Soft-delete X (tombstone via SQL; CRDT tombstone already written by CrdtMigrationService)
    await this.adapter.exec('UPDATE notes SET deleted = 1, modified = ? WHERE id = ?', [
      now,
      taskId,
    ]);

    const result = await this.getTask(newTaskId);
    if (!result) {
      throw new Error('Failed to create migrated task');
    }
    return result;
  }

  /**
   * Soft delete a task
   */
  async deleteTask(taskId: EntityId): Promise<void> {
    const now = Date.now();
    await this.adapter.exec('UPDATE notes SET deleted = 1, modified = ? WHERE id = ?', [
      now,
      taskId,
    ]);
  }

  /**
   * Upsert a task from sync (cross-instance sync)
   * Used when receiving task data from another instance via activity log.
   * This handles both creation and update of tasks.
   *
   * @remarks Deletion is a monotonic state transition — `input.deleted=true` will
   * propagate even when `input.modified ≤ existingTask.modified`. This ensures
   * concurrent field-update + delete scenarios always converge to deleted.
   */
  async upsertTaskFromSync(
    input: {
      id: EntityId;
      title: string;
      sdId: EntityId;
      folderId: EntityId | null;
      created: number;
      modified: number;
      deleted: boolean;
      pinned: boolean;
      contentPreview: string;
      contentText: string;
      projectId: EntityId;
      stateId: string | null;
      priority: TaskPriority | null;
      typeId: string | null;
      parentTaskId: EntityId | null;
      listPosition: string | null;
      folderListPosition?: string | null;
      boardPositions: Record<string, TaskBoardPosition> | null;
      assigneeId?: string | null;
    },
    /** Pass the database to sync hashtag/link indexes into note_tags after upsert */
    db?: NoteIndexDb
  ): Promise<TaskCache | null> {
    const existingTask = await this.getTask(input.id);

    if (!existingTask) {
      // Task doesn't exist - create it
      // First check if project exists
      const project = await this.adapter.get<{ id: string; deleted: number }>(
        'SELECT id, deleted FROM projects WHERE id = ?',
        [input.projectId]
      );

      if (!project) {
        // Project might not be synced yet - this is expected during cross-instance sync
        // where task sync might race with project sync. Throw error so activity sync
        // can retry with exponential backoff until project is available.
        console.log(
          `[TaskRepository] Task ${input.id} sync waiting for project ${input.projectId} - ActivitySync will retry`
        );
        throw new Error(`Project does not exist: ${input.projectId}`);
      }

      // Get default state if not provided
      let stateId = input.stateId;
      if (!stateId) {
        const defaultState = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_states WHERE project_id = ? AND is_terminal = 0 ORDER BY sort_order ASC LIMIT 1',
          [input.projectId]
        );
        stateId = defaultState?.id ?? null;
        if (!stateId) {
          // States might not be synced yet - this is expected during cross-instance sync
          // where task sync might race with project sync. Throw error so activity sync
          // can retry with exponential backoff until project states are available.
          console.log(
            `[TaskRepository] Task ${input.id} sync waiting for project ${input.projectId} states - ActivitySync will retry`
          );
          throw new Error(`Project states do not exist for project ${input.projectId}`);
        }
      }

      // Insert or replace note record (replace handles orphan note → task upgrade)
      await this.adapter.exec(
        `INSERT OR REPLACE INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned, content_preview, content_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.title,
          input.sdId,
          input.folderId,
          input.created,
          input.modified,
          input.deleted ? 1 : 0,
          input.pinned ? 1 : 0,
          input.contentPreview,
          input.contentText,
        ]
      );

      // Use positions from CRDT if provided, otherwise generate new ones
      const position = input.boardPositions ? JSON.stringify(input.boardPositions) : null;
      let listPosition = input.listPosition;

      if (!listPosition) {
        // Generate fractional index position if not provided
        const lastTask = await this.adapter.get<{
          list_position: string | null;
        }>(`SELECT list_position FROM tasks WHERE project_id = ? ORDER BY created DESC LIMIT 1`, [
          input.projectId,
        ]);
        listPosition = generateKeyBetween(lastTask?.list_position ?? null, null);
      }

      // Validate parentTaskId — it must exist in the tasks table or the FK will fail.
      // Parent may not exist if: (a) it was deleted on another device, or (b) it hasn't been
      // imported yet (ordering during cold-start discovery). Use NULL in either case; if the
      // parent arrives later, the relationship sync will update this field.
      let resolvedParentTaskId: string | null = input.parentTaskId;
      if (resolvedParentTaskId !== null) {
        const parentExists = await this.adapter.get<{ note_id: string }>(
          'SELECT note_id FROM tasks WHERE note_id = ?',
          [resolvedParentTaskId]
        );
        if (!parentExists) {
          console.log(
            `[TaskRepository] Task ${input.id} parent ${resolvedParentTaskId} not in DB yet, storing as root task`
          );
          resolvedParentTaskId = null;
        }
      }

      // Insert task record
      await this.adapter.exec(
        `INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, parent_task_id, position, list_position, folder_list_position, assignee_id, created, modified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.id,
          input.projectId,
          stateId,
          input.priority ?? DEFAULT_PRIORITY,
          input.typeId,
          resolvedParentTaskId,
          position,
          listPosition,
          input.folderListPosition ?? null,
          input.assigneeId ?? null,
          input.created,
          input.modified,
        ]
      );

      // Insert FTS record with transformations for hashtags and slash commands.
      // Delete first to prevent duplicate FTS entries if the task was previously
      // partially synced (e.g., FTS entry survived a failed sync cycle).
      await this.adapter.exec('DELETE FROM tasks_fts WHERE note_id = ?', [input.id]);
      await this.adapter.exec('INSERT INTO tasks_fts(note_id, title, content) VALUES (?, ?, ?)', [
        input.id,
        transformForFts(input.title),
        transformForFts(input.contentText),
      ]);

      console.log(`[TaskRepository] Created task ${input.id} from sync`);
    } else {
      // Task exists - update it
      // Preserve deleted state from database if already deleted (same as notes)
      const resolvedDeleted = existingTask.deleted ? true : input.deleted;

      // Validate state exists if being updated (prevent LEFT JOIN failure in getTask)
      if (input.stateId !== null && input.stateId !== existingTask.stateId) {
        const stateExists = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_states WHERE id = ? AND project_id = ?',
          [input.stateId, input.projectId]
        );
        if (!stateExists) {
          // State not synced yet - throw error so ActivitySync retries
          console.log(
            `[TaskRepository] Task ${input.id} update waiting for state ${input.stateId} - ActivitySync will retry`
          );
          throw new Error(`State ${input.stateId} does not exist for project ${input.projectId}`);
        }
      }

      // Validate type exists if being updated (prevent LEFT JOIN failure in getTask)
      if (input.typeId !== null && input.typeId !== existingTask.typeId) {
        const typeExists = await this.adapter.get<{ id: string }>(
          'SELECT id FROM project_types WHERE id = ? AND project_id = ?',
          [input.typeId, input.projectId]
        );
        if (!typeExists) {
          // Type not synced yet - throw error so ActivitySync retries
          console.log(
            `[TaskRepository] Task ${input.id} update waiting for type ${input.typeId} - ActivitySync will retry`
          );
          throw new Error(`Type ${input.typeId} does not exist for project ${input.projectId}`);
        }
      }

      // Update note record — only if incoming is strictly newer (modified-timestamp guard).
      // This prevents sdId rollback: if a stale SD-A activity log entry arrives after
      // the item has already been migrated to SD-B, the guard keeps sdId=SD-B.
      // See ADR/architecture/cross-sd-migration-protocol.md — NoSdIdRollback invariant.
      if (input.modified > existingTask.modified) {
        await this.adapter.exec(
          `UPDATE notes SET title = ?, sd_id = ?, folder_id = ?, modified = ?, deleted = ?, pinned = ?, content_preview = ?, content_text = ?
           WHERE id = ?`,
          [
            input.title,
            input.sdId,
            input.folderId,
            input.modified,
            resolvedDeleted ? 1 : 0,
            input.pinned ? 1 : 0,
            input.contentPreview,
            input.contentText,
            input.id,
          ]
        );
      }

      // Deletion is a monotonic state transition — propagate regardless of timestamp ordering.
      // In concurrent field-update + delete scenarios (e.g. A updated title at T2, B deleted
      // at T1 ≤ T2), the timestamp guard above blocks the general notes update, but the
      // deletion must still propagate. We intentionally do NOT advance notes.modified here:
      // the prior content-update timestamp correctly represents the last meaningful change,
      // and the CRDT metadata.modified (authoritative) already reflects the merged state.
      if (resolvedDeleted && !existingTask.deleted) {
        await this.adapter.exec(`UPDATE notes SET deleted = 1 WHERE id = ? AND deleted = 0`, [
          input.id,
        ]);
      }

      // Update task record (only fields that can be synced)
      const taskUpdates: string[] = ['modified = ?'];
      const taskParams: unknown[] = [input.modified];

      if (input.stateId !== null) {
        taskUpdates.push('state_id = ?');
        taskParams.push(input.stateId);
      }
      if (input.priority !== null) {
        taskUpdates.push('priority = ?');
        taskParams.push(input.priority);
      }
      if (input.typeId !== null) {
        taskUpdates.push('type_id = ?');
        taskParams.push(input.typeId);
      }
      // parentTaskId: null is a valid value (no parent), so always update it.
      // But validate that the parent exists first — if it doesn't, keep the current value
      // to avoid a FK violation. If parent arrives later, a subsequent sync will update it.
      let resolvedParentTaskId: string | null = input.parentTaskId;
      if (resolvedParentTaskId !== null) {
        const parentExists = await this.adapter.get<{ note_id: string }>(
          'SELECT note_id FROM tasks WHERE note_id = ?',
          [resolvedParentTaskId]
        );
        if (!parentExists) {
          console.log(
            `[TaskRepository] Task ${input.id} update: parent ${resolvedParentTaskId} not in DB yet, keeping current parent`
          );
          resolvedParentTaskId = existingTask.parentTaskId ?? null;
        }
      }
      taskUpdates.push('parent_task_id = ?');
      taskParams.push(resolvedParentTaskId);
      if (input.listPosition !== null) {
        taskUpdates.push('list_position = ?');
        taskParams.push(input.listPosition);
      }
      if (input.folderListPosition !== undefined && input.folderListPosition !== null) {
        taskUpdates.push('folder_list_position = ?');
        taskParams.push(input.folderListPosition);
      }
      if (input.boardPositions !== null) {
        taskUpdates.push('position = ?');
        taskParams.push(JSON.stringify(input.boardPositions));
      }
      // assigneeId: null is a valid value (unassigned), so always update it
      taskUpdates.push('assignee_id = ?');
      taskParams.push(input.assigneeId ?? null);

      taskParams.push(input.id);
      await this.adapter.exec(
        `UPDATE tasks SET ${taskUpdates.join(', ')} WHERE note_id = ?`,
        taskParams
      );

      // Update FTS record with transformations for hashtags and slash commands
      await this.adapter.exec('UPDATE tasks_fts SET title = ?, content = ? WHERE note_id = ?', [
        transformForFts(input.title),
        transformForFts(input.contentText),
        input.id,
      ]);

      console.log(`[TaskRepository] Updated task ${input.id} from sync`);
    }

    // Sync hashtag/link indexes so smart folder tag filters find this task
    if (db) {
      await syncNoteIndexes(db, input.id, input.contentText);
    }

    return await this.getTask(input.id);
  }

  /**
   * List tasks with filters
   */
  async listTasks(filter: TaskFilter = {}): Promise<TaskCache[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.projectId) {
      conditions.push('t.project_id = ?');
      params.push(filter.projectId);
    }

    if (filter.stateId) {
      conditions.push('t.state_id = ?');
      params.push(filter.stateId);
    }

    if (filter.stateIds && filter.stateIds.length > 0) {
      conditions.push(`t.state_id IN (${filter.stateIds.map(() => '?').join(', ')})`);
      params.push(...filter.stateIds);
    }

    if (filter.folderId !== undefined) {
      if (filter.folderId === null) {
        conditions.push('n.folder_id IS NULL');
      } else {
        conditions.push('n.folder_id = ?');
        params.push(filter.folderId);
      }
    }

    if (filter.parentTaskId !== undefined) {
      if (filter.parentTaskId === null) {
        conditions.push('t.parent_task_id IS NULL');
      } else {
        conditions.push('t.parent_task_id = ?');
        params.push(filter.parentTaskId);
      }
    }

    if (filter.priority !== undefined) {
      conditions.push('t.priority = ?');
      params.push(filter.priority);
    }

    if (filter.minPriority !== undefined) {
      conditions.push('t.priority >= ?');
      params.push(filter.minPriority);
    }

    if (filter.typeId !== undefined) {
      if (filter.typeId === null) {
        conditions.push('t.type_id IS NULL');
      } else {
        conditions.push('t.type_id = ?');
        params.push(filter.typeId);
      }
    }

    if (filter.typeIds && filter.typeIds.length > 0) {
      const placeholders = filter.typeIds.map(() => '?').join(', ');
      conditions.push(`t.type_id IN (${placeholders})`);
      params.push(...filter.typeIds);
    }

    if (filter.unassigned) {
      conditions.push('t.assignee_id IS NULL');
    } else if (filter.assigneeIds && filter.assigneeIds.length > 0) {
      const placeholders = filter.assigneeIds.map(() => '?').join(', ');
      conditions.push(`t.assignee_id IN (${placeholders})`);
      params.push(...filter.assigneeIds);
    }

    if (filter.isTerminal !== undefined) {
      conditions.push('ps.is_terminal = ?');
      params.push(filter.isTerminal ? 1 : 0);
    }

    if (filter.createdAfter !== undefined) {
      conditions.push('t.created >= ?');
      params.push(filter.createdAfter);
    }

    if (filter.createdBefore !== undefined) {
      conditions.push('t.created <= ?');
      params.push(filter.createdBefore);
    }

    if (filter.modifiedAfter !== undefined) {
      conditions.push('t.modified >= ?');
      params.push(filter.modifiedAfter);
    }

    if (filter.modifiedBefore !== undefined) {
      conditions.push('t.modified <= ?');
      params.push(filter.modifiedBefore);
    }

    if (filter.sdId) {
      conditions.push('n.sd_id = ?');
      params.push(filter.sdId);
    }

    // Default to non-deleted
    if (filter.deleted === undefined) {
      conditions.push('n.deleted = 0');
    } else {
      conditions.push('n.deleted = ?');
      params.push(filter.deleted ? 1 : 0);
    }

    // Tag filtering (appended as raw AND clauses)
    const tagSQL = buildTagFilterSQL('t.note_id', filter.tagFilter);
    params.push(...tagSQL.params);

    const whereClause =
      conditions.length > 0
        ? `WHERE ${conditions.join(' AND ')} ${tagSQL.clause}`
        : tagSQL.clause
          ? `WHERE ${tagSQL.clause.replace(/^AND /, '')}`
          : '';
    let sql = this.buildTaskQuery(whereClause);
    sql += ' ORDER BY t.modified DESC';

    if (filter.limit) {
      sql += ' LIMIT ?';
      params.push(filter.limit);
    }

    const rows = await this.adapter.all<TaskRow>(sql, params);
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Search tasks using full-text search or slug-based search
   */
  async searchTasks(query: string, filter: TaskFilter = {}): Promise<TaskCache[]> {
    const trimmedQuery = query.trim();

    // Check if query looks like a task slug (e.g., "me-NGE") or raw base64url ID (e.g., "NGE")
    if (isTaskSlugPattern(trimmedQuery) || isBase64UrlPattern(trimmedQuery)) {
      const slugResults = await this.searchTasksBySlug(trimmedQuery, filter);
      // If we found results via slug search, return them
      if (slugResults.length > 0) {
        return slugResults;
      }
      // Otherwise fall back to FTS search
    }

    // FTS search
    return this.searchTasksByFts(query, filter);
  }

  /**
   * Search tasks by slug pattern or raw base64url ID prefix
   */
  private async searchTasksBySlug(query: string, filter: TaskFilter): Promise<TaskCache[]> {
    const trimmedQuery = query.trim();

    // Parse as task slug if it has project prefix
    const parsedSlug = parseTaskSlug(trimmedQuery);
    let partialId: string;
    let projectSlugPrefix: string | null = null;

    if (parsedSlug) {
      // Query is in format "prefix-id" (e.g., "me-NGE")
      partialId = parsedSlug.partialId;
      projectSlugPrefix = parsedSlug.projectSlugPrefix;
    } else {
      // Query is just the ID portion (e.g., "NGE")
      partialId = trimmedQuery;
    }

    // Get all tasks and filter by ID prefix match
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.projectId) {
      conditions.push('t.project_id = ?');
      params.push(filter.projectId);
    }

    if (filter.sdId) {
      conditions.push('n.sd_id = ?');
      params.push(filter.sdId);
    }

    // Default to non-deleted
    if (filter.deleted === undefined) {
      conditions.push('n.deleted = 0');
    } else {
      conditions.push('n.deleted = ?');
      params.push(filter.deleted ? 1 : 0);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        t.note_id,
        n.title,
        n.sd_id,
        n.folder_id,
        n.created,
        n.modified,
        n.deleted,
        n.pinned,
        CASE WHEN n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '' THEN n.content_preview ELSE COALESCE(n.content_text, '') END AS content_preview,
        t.project_id,
        t.state_id,
        t.priority,
        t.type_id,
        t.parent_task_id,
        t.created as task_created,
        t.modified as task_modified,
        ps.name as state_name,
        ps.color as state_color,
        ps.is_terminal,
        (SELECT json_group_array(pt2.name) FROM json_each(COALESCE(t.type_ids_json, CASE WHEN t.type_id IS NOT NULL THEN json_array(t.type_id) ELSE '[]' END)) je JOIN project_types pt2 ON pt2.id = je.value AND pt2.project_id = t.project_id) as type_names_json,
        (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.note_id) as child_count,
        EXISTS(SELECT 1 FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id)) as has_grandchildren,
        EXISTS(SELECT 1 FROM tasks ggc WHERE ggc.parent_task_id IN (SELECT gc.note_id FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id))) as has_great_grandchildren,
        (SELECT COUNT(*) FROM task_relationships tr
         JOIN tasks bt ON tr.related_task_id = bt.note_id
         JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'blocks'
         AND bps.is_terminal = 0) as uncompleted_blocker_count,
        (SELECT COUNT(*) FROM task_relationships tr
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'blocks') as blocker_count,
        (SELECT COUNT(*) FROM task_relationships tr
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'discovered_from') as discovered_from_count,
        (SELECT COUNT(*) FROM comment_threads ct
         WHERE ct.note_id = t.note_id) as comment_count,
        p.slug_prefix as project_slug_prefix
      FROM tasks t
      INNER JOIN notes n ON t.note_id = n.id
      INNER JOIN projects p ON t.project_id = p.id
      INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      ${whereClause}
      ORDER BY n.modified DESC
    `;

    const rows = await this.adapter.all<TaskRow>(sql, params);
    const limit = filter.limit ?? 50;
    const results: TaskCache[] = [];

    for (const row of rows) {
      if (results.length >= limit) break;

      try {
        // Convert task ID to compact format and check prefix match
        const compactId = normalizeUuid(row.note_id);

        // Check if compact ID starts with the partial ID (case-insensitive)
        if (!compactId.toLowerCase().startsWith(partialId.toLowerCase())) {
          continue;
        }

        // If project prefix was specified, also check it matches
        if (
          projectSlugPrefix &&
          row.project_slug_prefix.toLowerCase() !== projectSlugPrefix.toLowerCase()
        ) {
          continue;
        }

        results.push(this.mapTaskRow(row));
      } catch {
        // Skip tasks with invalid UUIDs
        continue;
      }
    }

    return results;
  }

  /**
   * Search tasks using FTS5 full-text search
   */
  private async searchTasksByFts(query: string, filter: TaskFilter): Promise<TaskCache[]> {
    const fts5Query = buildFts5Query(query);

    const conditions: string[] = ['tasks_fts MATCH ?'];
    const params: unknown[] = [fts5Query];

    if (filter.projectId) {
      conditions.push('t.project_id = ?');
      params.push(filter.projectId);
    }

    if (filter.sdId) {
      conditions.push('n.sd_id = ?');
      params.push(filter.sdId);
    }

    // Default to non-deleted
    if (filter.deleted === undefined) {
      conditions.push('n.deleted = 0');
    } else {
      conditions.push('n.deleted = ?');
      params.push(filter.deleted ? 1 : 0);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const sql = `
      SELECT
        t.note_id,
        n.title,
        n.sd_id,
        n.folder_id,
        n.created,
        n.modified,
        n.deleted,
        n.pinned,
        CASE WHEN n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '' THEN n.content_preview ELSE COALESCE(n.content_text, '') END AS content_preview,
        t.project_id,
        t.state_id,
        t.priority,
        t.type_id,
        t.parent_task_id,
        t.created as task_created,
        t.modified as task_modified,
        ps.name as state_name,
        ps.color as state_color,
        ps.is_terminal,
        (SELECT json_group_array(pt2.name) FROM json_each(COALESCE(t.type_ids_json, CASE WHEN t.type_id IS NOT NULL THEN json_array(t.type_id) ELSE '[]' END)) je JOIN project_types pt2 ON pt2.id = je.value AND pt2.project_id = t.project_id) as type_names_json,
        (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.note_id) as child_count,
        EXISTS(SELECT 1 FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id)) as has_grandchildren,
        EXISTS(SELECT 1 FROM tasks ggc WHERE ggc.parent_task_id IN (SELECT gc.note_id FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id))) as has_great_grandchildren,
        (SELECT COUNT(*) FROM task_relationships tr
         JOIN tasks bt ON tr.related_task_id = bt.note_id
         JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'blocks'
         AND bps.is_terminal = 0) as uncompleted_blocker_count,
        p.slug_prefix as project_slug_prefix
      FROM tasks_fts
      INNER JOIN tasks t ON tasks_fts.note_id = t.note_id
      INNER JOIN notes n ON t.note_id = n.id
      INNER JOIN projects p ON t.project_id = p.id
      INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      ${whereClause}
      GROUP BY t.note_id
      ORDER BY MIN(tasks_fts.rank)
      LIMIT ?
    `;

    params.push(filter.limit ?? 50);

    const rows = await this.adapter.all<TaskRow>(sql, params);
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get recently modified tasks across all SDs, sorted by modified DESC.
   * Returns UnifiedSearchResult with type='task'.
   */
  async getRecentlyModifiedTasks(limit: number): Promise<UnifiedSearchResult[]> {
    const rows = await this.adapter.all<{
      note_id: string;
      title: string;
      project_id: string;
      state_id: string;
      priority: number;
      state_name: string;
      state_color: string;
      project_slug_prefix: string;
      folder_id: string | null;
      created: number;
      modified: number;
      sd_id: string;
    }>(
      `SELECT
        t.note_id,
        n.title,
        t.project_id,
        t.state_id,
        t.priority,
        ps.name as state_name,
        ps.color as state_color,
        p.slug_prefix as project_slug_prefix,
        n.folder_id,
        n.created,
        n.modified,
        n.sd_id
      FROM tasks t
      INNER JOIN notes n ON t.note_id = n.id
      INNER JOIN projects p ON t.project_id = p.id
      INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      WHERE n.deleted = 0
      ORDER BY n.modified DESC
      LIMIT ?`,
      [limit]
    );

    return rows.map(
      (row): UnifiedSearchResult => ({
        type: 'task',
        taskId: row.note_id,
        noteId: row.note_id,
        title: row.title,
        snippet: '',
        rank: 0,
        projectId: row.project_id,
        projectSlugPrefix: row.project_slug_prefix,
        stateId: row.state_id,
        stateName: row.state_name,
        stateColor: row.state_color,
        priority: row.priority as 1 | 2 | 3 | 4 | 5,
        folderId: row.folder_id,
        created: row.created,
        modified: row.modified,
        sdId: row.sd_id,
      })
    );
  }

  /**
   * Search tasks with snippet for unified search results.
   * Returns UnifiedSearchResult with type='task'.
   * Also matches task slugs (e.g., "NOTE-f94" or "f94").
   */
  async searchTasksWithSnippet(
    query: string,
    limit = 50,
    tagFilter?: TagFilter
  ): Promise<UnifiedSearchResult[]> {
    const trimmedQuery = query.trim();

    // Check if query looks like a task slug - if so, do slug search first
    if (isTaskSlugPattern(trimmedQuery) || isBase64UrlPattern(trimmedQuery)) {
      const slugResults = await this.searchTasksBySlug(trimmedQuery, {});
      if (slugResults.length > 0) {
        // Convert TaskCache results to UnifiedSearchResult format
        const slugSearchResults: UnifiedSearchResult[] = slugResults.slice(0, limit).map(
          (task): UnifiedSearchResult => ({
            type: 'task',
            taskId: task.id,
            noteId: task.id,
            title: task.title,
            snippet: task.contentPreview ?? '',
            rank: -1, // Slug matches rank highest
            projectId: task.projectId,
            projectSlugPrefix: task.projectSlugPrefix,
            stateId: task.stateId,
            stateName: task.stateName,
            stateColor: task.stateColor,
            priority: task.priority as 1 | 2 | 3 | 4 | 5,
            folderId: task.folderId,
            created: task.created,
            modified: task.modified,
            sdId: task.sdId,
          })
        );

        const resolvedResults = await resolveLinksBatched(slugSearchResults, async (noteIds) => {
          return this.getNotesTitlesBatch(noteIds);
        });
        return resolvedResults;
      }
    }

    const fts5Query = buildFts5Query(query);
    const tagSQL = buildTagFilterSQL('t.note_id', tagFilter);

    const sql = `
      SELECT
        t.note_id,
        n.title,
        snippet(tasks_fts, 1, '', '', '...', 32) as snippet,
        tasks_fts.rank,
        t.project_id,
        t.state_id,
        t.priority,
        ps.name as state_name,
        ps.color as state_color,
        p.slug_prefix as project_slug_prefix,
        n.folder_id,
        n.created,
        n.modified,
        n.sd_id
      FROM tasks_fts
      INNER JOIN tasks t ON tasks_fts.note_id = t.note_id
      INNER JOIN notes n ON t.note_id = n.id
      INNER JOIN projects p ON t.project_id = p.id
      INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      WHERE tasks_fts MATCH ? AND n.deleted = 0
      ${tagSQL.clause}
      ORDER BY tasks_fts.rank
      LIMIT ?
    `;

    const rows = await this.adapter.all<{
      note_id: string;
      title: string;
      snippet: string;
      rank: number;
      project_id: string;
      state_id: string;
      priority: number;
      state_name: string;
      state_color: string;
      project_slug_prefix: string;
      folder_id: string | null;
      created: number;
      modified: number;
      sd_id: string;
    }>(sql, [fts5Query, ...tagSQL.params, limit]);

    // Deduplicate by note_id (FTS5 tables can have duplicate entries)
    const seen = new Set<string>();
    const uniqueRows = rows.filter((row) => {
      if (seen.has(row.note_id)) return false;
      seen.add(row.note_id);
      return true;
    });

    const searchResults: UnifiedSearchResult[] = uniqueRows.map(
      (row): UnifiedSearchResult => ({
        type: 'task',
        taskId: row.note_id,
        noteId: row.note_id,
        title: row.title,
        snippet: row.snippet,
        rank: row.rank,
        projectId: row.project_id,
        projectSlugPrefix: row.project_slug_prefix,
        stateId: row.state_id,
        stateName: row.state_name,
        stateColor: row.state_color,
        priority: row.priority as 1 | 2 | 3 | 4 | 5,
        folderId: row.folder_id,
        created: row.created,
        modified: row.modified,
        sdId: row.sd_id,
      })
    );

    // Resolve [[uuid]] links to [[title]] in snippets and titles
    const resolvedResults = await resolveLinksBatched(searchResults, async (noteIds) => {
      return this.getNotesTitlesBatch(noteIds);
    });

    return resolvedResults;
  }

  /**
   * Batch fetch note titles for link resolution
   */
  private async getNotesTitlesBatch(noteIds: EntityId[]): Promise<Map<EntityId, string>> {
    if (noteIds.length === 0) {
      return new Map();
    }

    const placeholders = noteIds.map(() => '?').join(',');
    const sql = `SELECT id, title FROM notes WHERE id IN (${placeholders})`;

    const rows = await this.adapter.all<{ id: string; title: string }>(sql, noteIds);

    const titleMap = new Map<EntityId, string>();
    for (const row of rows) {
      titleMap.set(row.id, row.title);
    }
    return titleMap;
  }

  /**
   * Get task by slug (partial or full)
   */
  async getTaskBySlug(projectSlugPrefix: string, partialId: string): Promise<SlugResolutionResult> {
    // Find project by slug prefix (case-insensitive comparison)
    const project = await this.adapter.get<{ id: string }>(
      'SELECT id FROM projects WHERE LOWER(slug_prefix) = LOWER(?) AND deleted = 0',
      [projectSlugPrefix]
    );

    if (!project) {
      return { type: 'not_found', matches: [] };
    }

    // Get all tasks in project
    const tasks = await this.listTasks({ projectId: project.id });

    // Find matches using per-task prefix lengths
    const matches: { taskId: EntityId; title: string; slug: FormattedSlug }[] = [];

    // Normalize partialId to lowercase for case-insensitive matching (Base32 IDs are lowercase)
    const normalizedPartialId = partialId.toLowerCase();

    for (const task of tasks) {
      const encoded = normalizeUuid(task.id);
      if (encoded.toLowerCase().startsWith(normalizedPartialId)) {
        matches.push({
          taskId: task.id,
          title: task.title,
          slug: task.slug,
        });
      }
    }

    if (matches.length === 0) {
      return { type: 'not_found', matches: [] };
    }

    if (matches.length === 1) {
      return { type: 'exact', matches };
    }

    return { type: 'ambiguous', matches };
  }

  /**
   * Calculate unique prefix length for a task
   */
  async calculateUniquePrefix(projectId: EntityId, _taskId: EntityId): Promise<number> {
    const tasks = await this.listTasks({ projectId });
    const encodedIds = tasks.map((t) => normalizeUuid(t.id));
    return calculateUniquePrefixLength(encodedIds);
  }

  /**
   * Format task slug (returns the pre-computed slug from TaskCache)
   */
  formatSlug(task: TaskCache): FormattedSlug {
    return task.slug;
  }

  /**
   * Find tasks whose ID starts with a given prefix.
   * Used for near-miss link detection ("did you mean?" suggestions).
   *
   * @param partialId - The prefix to match against task IDs
   * @param limit - Maximum number of results (default 5)
   * @returns Array of matching TaskCache objects
   */
  async findByIdPrefix(partialId: string, limit: number = 5): Promise<TaskCache[]> {
    if (!partialId || partialId.length < 3) {
      return [];
    }

    // Tasks use note_id as PK, joined with notes table
    const rows = await this.adapter.all<{ note_id: string }>(
      `SELECT t.note_id FROM tasks t JOIN notes n ON t.note_id = n.id WHERE t.note_id LIKE ? AND n.deleted = 0 LIMIT ?`,
      [`${partialId}%`, limit]
    );

    const results: TaskCache[] = [];
    for (const row of rows) {
      const task = await this.getTask(row.note_id);
      if (task) {
        results.push(task);
      }
    }
    return results;
  }

  /**
   * Get child tasks
   */
  async getChildTasks(taskId: EntityId): Promise<TaskCache[]> {
    return this.listTasks({ parentTaskId: taskId });
  }

  /**
   * Get parent task
   */
  async getParentTask(taskId: EntityId): Promise<TaskCache | null> {
    const task = await this.getTask(taskId);
    if (!task?.parentTaskId) {
      return null;
    }
    return this.getTask(task.parentTaskId);
  }

  // ============================================================================
  // State Management
  // ============================================================================

  /**
   * Update task state with auto-completion check
   * This is the preferred method for state changes as it triggers auto-completion
   */
  async updateTaskState(taskId: EntityId, stateId: string): Promise<TaskCache> {
    const task = await this.getTask(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    // Validate state exists in project
    const state = await this.adapter.get<{ id: string; is_terminal: number }>(
      'SELECT id, is_terminal FROM project_states WHERE project_id = ? AND id = ?',
      [task.projectId, stateId]
    );
    if (!state) {
      throw new Error(`State not found: ${stateId}`);
    }

    // Update state
    const result = await this.updateTask(taskId, { stateId });

    // Check if this triggers auto-completion of parent
    if (task.parentTaskId && state.is_terminal === 1) {
      await this.checkAutoCompletion(task.parentTaskId);
    }

    return result;
  }

  /**
   * Check if all children of a task are in terminal state
   * If so, auto-complete the parent (and cascade to grandparents)
   */
  private async checkAutoCompletion(taskId: EntityId): Promise<void> {
    const task = await this.getTask(taskId);
    if (!task) return;

    // Don't auto-complete if task is already terminal
    if (task.isTerminal) return;

    // Get all child tasks
    const children = await this.getChildTasks(taskId);
    if (children.length === 0) return;

    // Check if all children are in terminal state
    const allTerminal = children.every((child) => child.isTerminal);

    if (allTerminal) {
      // Find the first terminal state (the "done" state)
      const doneState = await this.getFirstTerminalState(task.projectId);
      if (doneState && task.stateId !== doneState.id) {
        // Auto-complete parent
        await this.updateTask(taskId, { stateId: doneState.id });

        // Cascade to grandparent
        if (task.parentTaskId) {
          await this.checkAutoCompletion(task.parentTaskId);
        }
      }
    }
  }

  /**
   * Get the first terminal state for a project (used for auto-completion)
   */
  private async getFirstTerminalState(
    projectId: EntityId
  ): Promise<{ id: string; name: string } | null> {
    return this.adapter.get<{ id: string; name: string }>(
      `SELECT id, name FROM project_states
       WHERE project_id = ? AND is_terminal = 1
       ORDER BY sort_order ASC
       LIMIT 1`,
      [projectId]
    );
  }

  // ============================================================================
  // Task Relationships
  // ============================================================================

  /**
   * Add a blocking relationship (blocker blocks task)
   * @param taskId The task that is blocked
   * @param blockingTaskId The task that blocks it
   * @returns Warning message if circular blocking detected, null otherwise
   */
  async addBlockingTask(taskId: EntityId, blockingTaskId: EntityId): Promise<string | null> {
    const task = await this.getTask(taskId);
    const blocker = await this.getTask(blockingTaskId);

    if (!task) throw new Error(`Task not found: ${taskId}`);
    if (!blocker) throw new Error(`Blocking task not found: ${blockingTaskId}`);
    if (taskId === blockingTaskId) throw new Error('Task cannot block itself');

    // Check for circular blocking
    const circularWarning = await this.detectCircularBlocking(taskId, blockingTaskId);

    // Insert relationship
    await this.adapter.exec(
      `INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
       VALUES (?, ?, 'blocks', ?)`,
      [taskId, blockingTaskId, Date.now()]
    );

    // Return warning if circular detected
    if (circularWarning) {
      console.warn(`Circular blocking detected: ${circularWarning}`);
    }

    return circularWarning;
  }

  /**
   * Remove a blocking relationship
   */
  async removeBlockingTask(taskId: EntityId, blockingTaskId: EntityId): Promise<void> {
    await this.adapter.exec(
      `DELETE FROM task_relationships
       WHERE task_id = ? AND related_task_id = ? AND relationship_type = 'blocks'`,
      [taskId, blockingTaskId]
    );
  }

  /**
   * Get tasks that block the given task
   */
  async getBlockingTasks(taskId: EntityId): Promise<TaskCache[]> {
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(
        `INNER JOIN task_relationships tr ON tr.related_task_id = t.note_id
         WHERE tr.task_id = ? AND tr.relationship_type = 'blocks'`
      ),
      [taskId]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get tasks that this task blocks (reverse lookup)
   */
  async getBlockedByTasks(taskId: EntityId): Promise<TaskCache[]> {
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(
        `INNER JOIN task_relationships tr ON tr.task_id = t.note_id
         WHERE tr.related_task_id = ? AND tr.relationship_type = 'blocks'`
      ),
      [taskId]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Detect circular blocking when adding a new blocker
   * @returns Warning message if circular, null otherwise
   *
   * If we're adding "taskId is blocked by newBlockerId":
   * - This means "to do taskId, you must first complete newBlockerId"
   * - A cycle exists if newBlockerId is already blocked by taskId (directly or indirectly)
   * - i.e., starting from newBlockerId, following the "is blocked by" chain, can we reach taskId?
   */
  private async detectCircularBlocking(
    taskId: EntityId,
    newBlockerId: EntityId
  ): Promise<string | null> {
    // BFS to find if taskId is in the blocker chain of newBlockerId
    const queue: EntityId[] = [newBlockerId];
    const visited = new Set<EntityId>();

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || visited.has(current)) continue;
      visited.add(current);

      // Get tasks that block current (the blockers of current)
      const blockers = await this.getBlockingTasks(current);
      for (const blocker of blockers) {
        if (blocker.id === taskId) {
          // Found a cycle! taskId blocks something in newBlockerId's blocker chain
          return `Adding this blocker creates a cycle`;
        }
        queue.push(blocker.id);
      }
    }

    return null;
  }

  /**
   * Check if task has any circular blocking (for display)
   */
  async hasCircularBlocking(taskId: EntityId): Promise<boolean> {
    const visited = new Set<EntityId>();
    const stack = new Set<EntityId>();

    const hasCycle = async (id: EntityId): Promise<boolean> => {
      if (stack.has(id)) return true;
      if (visited.has(id)) return false;

      visited.add(id);
      stack.add(id);

      const blockers = await this.getBlockingTasks(id);
      for (const blocker of blockers) {
        if (await hasCycle(blocker.id)) return true;
      }

      stack.delete(id);
      return false;
    };

    return hasCycle(taskId);
  }

  /**
   * Add a discovered-from relationship
   */
  async addDiscoveredFrom(taskId: EntityId, sourceTaskId: EntityId): Promise<void> {
    const task = await this.getTask(taskId);
    const source = await this.getTask(sourceTaskId);

    if (!task) throw new Error(`Task not found: ${taskId}`);
    if (!source) throw new Error(`Source task not found: ${sourceTaskId}`);
    if (taskId === sourceTaskId) throw new Error('Task cannot be discovered from itself');

    await this.adapter.exec(
      `INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
       VALUES (?, ?, 'discovered_from', ?)`,
      [taskId, sourceTaskId, Date.now()]
    );
  }

  /**
   * Remove a discovered-from relationship
   */
  async removeDiscoveredFrom(taskId: EntityId, sourceTaskId: EntityId): Promise<void> {
    await this.adapter.exec(
      `DELETE FROM task_relationships
       WHERE task_id = ? AND related_task_id = ? AND relationship_type = 'discovered_from'`,
      [taskId, sourceTaskId]
    );
  }

  /**
   * Get tasks that this task was discovered from
   */
  async getDiscoveredFromTasks(taskId: EntityId): Promise<TaskCache[]> {
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(
        `INNER JOIN task_relationships tr ON tr.related_task_id = t.note_id
         WHERE tr.task_id = ? AND tr.relationship_type = 'discovered_from'`
      ),
      [taskId]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get tasks that were discovered from this task (inverse of getDiscoveredFromTasks)
   */
  async getExposedTasks(sourceTaskId: EntityId): Promise<TaskCache[]> {
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(
        `INNER JOIN task_relationships tr ON tr.task_id = t.note_id
         WHERE tr.related_task_id = ? AND tr.relationship_type = 'discovered_from'`
      ),
      [sourceTaskId]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Sync task relationships from CRDT to SQL database.
   * Used during cross-instance sync to ensure SQL matches CRDT state.
   * @param taskId The task whose relationships to sync
   * @param blockers Array of blocker task IDs from CRDT
   * @param discoveredFrom Array of discoveredFrom task IDs from CRDT
   */
  async syncRelationshipsFromCRDT(
    taskId: EntityId,
    blockers: EntityId[],
    discoveredFrom: EntityId[]
  ): Promise<void> {
    // Delete all existing relationships for this task
    await this.adapter.exec(`DELETE FROM task_relationships WHERE task_id = ?`, [taskId]);

    const now = Date.now();

    // Batch-check existence of all referenced task IDs
    const allRelatedIds = [...new Set([...blockers, ...discoveredFrom])];
    const existingIds = await this.taskIdsExist(allRelatedIds);

    // Insert blockers
    for (const blockerId of blockers) {
      if (existingIds.has(blockerId)) {
        await this.adapter.exec(
          `INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
           VALUES (?, ?, 'blocks', ?)`,
          [taskId, blockerId, now]
        );
      } else {
        console.warn(
          `[TaskRepository] Blocker task ${blockerId} not found, skipping relationship sync`
        );
      }
    }

    // Insert discoveredFrom
    for (const sourceId of discoveredFrom) {
      if (existingIds.has(sourceId)) {
        await this.adapter.exec(
          `INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
           VALUES (?, ?, 'discovered_from', ?)`,
          [taskId, sourceId, now]
        );
      } else {
        console.warn(
          `[TaskRepository] Source task ${sourceId} not found, skipping relationship sync`
        );
      }
    }

    console.log(
      `[TaskRepository] Synced relationships for task ${taskId}: ${blockers.length} blockers, ${discoveredFrom.length} discoveredFrom`
    );
  }

  /**
   * Get tasks that are ready to work on (not terminal, no uncompleted blockers)
   */
  async getReadyTasks(filter: TaskFilter = {}): Promise<TaskCache[]> {
    const conditions: string[] = [
      'n.deleted = 0',
      'ps.is_terminal = 0',
      // No uncompleted blockers
      `NOT EXISTS (
        SELECT 1 FROM task_relationships tr
        JOIN tasks bt ON tr.related_task_id = bt.note_id
        JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
        WHERE tr.task_id = t.note_id
        AND tr.relationship_type = 'blocks'
        AND bps.is_terminal = 0
      )`,
    ];
    const params: unknown[] = [];

    if (filter.projectId) {
      conditions.push('t.project_id = ?');
      params.push(filter.projectId);
    }

    if (filter.priority !== undefined) {
      conditions.push('t.priority = ?');
      params.push(filter.priority);
    }

    if (filter.minPriority !== undefined) {
      conditions.push('t.priority >= ?');
      params.push(filter.minPriority);
    }

    if (filter.typeId !== undefined) {
      if (filter.typeId === null) {
        conditions.push('t.type_id IS NULL');
      } else {
        conditions.push('t.type_id = ?');
        params.push(filter.typeId);
      }
    }

    if (filter.folderId !== undefined) {
      if (filter.folderId === null) {
        conditions.push('n.folder_id IS NULL');
      } else {
        conditions.push('n.folder_id = ?');
        params.push(filter.folderId);
      }
    }

    if (filter.sdId) {
      conditions.push('n.sd_id = ?');
      params.push(filter.sdId);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    let sql = this.buildTaskQuery(whereClause);
    sql += ' ORDER BY t.priority ASC, t.modified DESC';

    if (filter.limit) {
      sql += ' LIMIT ?';
      params.push(filter.limit);
    }

    const rows = await this.adapter.all<TaskRow>(sql, params);
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get ready tasks with circular blocking warnings
   */
  async getReadyTasksWithWarnings(filter: TaskFilter = {}): Promise<{
    tasks: TaskCache[];
    circularWarnings: { taskId: EntityId; title: string }[];
  }> {
    const tasks = await this.getReadyTasks(filter);

    // Check each task for circular blocking
    const circularWarnings: { taskId: EntityId; title: string }[] = [];
    for (const task of tasks) {
      if (await this.hasCircularBlocking(task.id)) {
        circularWarnings.push({ taskId: task.id, title: task.title });
      }
    }

    return { tasks, circularWarnings };
  }

  /**
   * Check if setting a parent would create a cycle
   */
  private async wouldCreateParentCycle(taskId: EntityId, parentTaskId: EntityId): Promise<boolean> {
    let current: EntityId | null = parentTaskId;
    const visited = new Set<EntityId>();

    while (current) {
      if (current === taskId) return true;
      if (visited.has(current)) return true;
      visited.add(current);

      const task = await this.getTask(current);
      current = task?.parentTaskId ?? null;
    }

    return false;
  }

  /**
   * Build the base task query with JOINs
   */
  /**
   * Get recently modified tasks (excluding deleted) within the given time window.
   * @param days - How many days back to look (default: 7)
   * @param limit - Max results (default: 20)
   * @param now - Reference timestamp in ms (default: Date.now()); injectable for testing
   */
  async getRecentTasks({
    days = 7,
    limit = 20,
    now = Date.now(),
  }: {
    days?: number;
    limit?: number;
    now?: number;
  } = {}): Promise<TaskCache[]> {
    const cutoff = now - days * 24 * 60 * 60 * 1000;
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery(
        'WHERE n.deleted = 0 AND n.modified >= ? ORDER BY n.modified DESC LIMIT ?'
      ),
      [cutoff, limit]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get cold tasks (excluding deleted) not modified in coldDays days.
   * Results ordered by modified ASC (oldest first).
   * @param coldDays - Inactivity threshold in days (default: 30)
   * @param limit - Max results (default: 20)
   * @param now - Reference timestamp in ms (default: Date.now()); injectable for testing
   */
  async getColdTasks({
    coldDays = 30,
    limit = 20,
    now = Date.now(),
  }: {
    coldDays?: number;
    limit?: number;
    now?: number;
  } = {}): Promise<TaskCache[]> {
    const cutoff = now - coldDays * 24 * 60 * 60 * 1000;
    const rows = await this.adapter.all<TaskRow>(
      this.buildTaskQuery('WHERE n.deleted = 0 AND n.modified < ? ORDER BY n.modified ASC LIMIT ?'),
      [cutoff, limit]
    );
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  private buildTaskQuery(whereClause: string): string {
    return `
      SELECT
        t.note_id,
        n.title,
        n.sd_id,
        n.folder_id,
        n.created,
        n.modified,
        n.deleted,
        n.pinned,
        CASE WHEN n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '' THEN n.content_preview ELSE COALESCE(n.content_text, '') END AS content_preview,
        t.project_id,
        t.state_id,
        t.priority,
        t.type_id,
        t.type_ids_json,
        t.parent_task_id,
        t.position,
        t.list_position,
        t.folder_list_position,
        t.assignee_id,
        t.created as task_created,
        t.modified as task_modified,
        ps.name as state_name,
        ps.color as state_color,
        ps.is_terminal,
        (SELECT json_group_array(pt2.name) FROM json_each(COALESCE(t.type_ids_json, CASE WHEN t.type_id IS NOT NULL THEN json_array(t.type_id) ELSE '[]' END)) je JOIN project_types pt2 ON pt2.id = je.value AND pt2.project_id = t.project_id) as type_names_json,
        (SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.note_id) as child_count,
        EXISTS(SELECT 1 FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id)) as has_grandchildren,
        EXISTS(SELECT 1 FROM tasks ggc WHERE ggc.parent_task_id IN (SELECT gc.note_id FROM tasks gc WHERE gc.parent_task_id IN (SELECT c.note_id FROM tasks c WHERE c.parent_task_id = t.note_id))) as has_great_grandchildren,
        (SELECT COUNT(*) FROM task_relationships tr
         JOIN tasks bt ON tr.related_task_id = bt.note_id
         JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'blocks'
         AND bps.is_terminal = 0) as uncompleted_blocker_count,
        (SELECT COUNT(*) FROM task_relationships tr
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'blocks') as blocker_count,
        (SELECT COUNT(*) FROM task_relationships tr
         WHERE tr.task_id = t.note_id
         AND tr.relationship_type = 'discovered_from') as discovered_from_count,
        (SELECT COUNT(*) FROM comment_threads ct
         WHERE ct.note_id = t.note_id) as comment_count,
        p.slug_prefix as project_slug_prefix
      FROM tasks t
      INNER JOIN notes n ON t.note_id = n.id
      INNER JOIN projects p ON t.project_id = p.id
      INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
      ${whereClause}
    `;
  }

  /**
   * Get all deleted tasks (for empty trash)
   */
  async getDeletedTasks(sdId?: EntityId, tagFilter?: TagFilter): Promise<TaskCache[]> {
    const conditions = ['n.deleted = 1'];
    const params: unknown[] = [];

    if (sdId) {
      conditions.push('n.sd_id = ?');
      params.push(sdId);
    }

    const tagSQL = buildTagFilterSQL('t.note_id', tagFilter);
    params.push(...tagSQL.params);

    const whereClause = `WHERE ${conditions.join(' AND ')} ${tagSQL.clause}`;
    const sql = this.buildTaskQuery(whereClause) + ' ORDER BY n.modified DESC';

    const rows = await this.adapter.all<TaskRow>(sql, params);
    return this.attachPerTaskSlugs(rows.map((row) => this.mapTaskRow(row)));
  }

  /**
   * Get count of deleted tasks
   */
  async getDeletedTaskCount(sdId?: EntityId): Promise<number> {
    const conditions = ['n.deleted = 1'];
    const params: unknown[] = [];

    if (sdId) {
      conditions.push('n.sd_id = ?');
      params.push(sdId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `SELECT COUNT(*) as count FROM tasks t INNER JOIN notes n ON t.note_id = n.id ${whereClause}`;

    const result = await this.adapter.get<{ count: number }>(sql, params);
    return result?.count ?? 0;
  }

  /**
   * Hard delete a task (permanent deletion from disk and database)
   * This also removes the task ID from any other tasks' relationship arrays
   */
  async hardDeleteTask(taskId: EntityId): Promise<void> {
    // Find all tasks that reference this task in their relationships
    const referencingTasks = await this.adapter.all<{ task_id: string }>(
      `SELECT DISTINCT task_id FROM task_relationships WHERE related_task_id = ?`,
      [taskId]
    );

    console.log(
      `[TaskRepository] Found ${referencingTasks.length} tasks referencing deleted task ${taskId}`
    );

    // Note: We don't remove the relationship from CRDTs here because the task deletion
    // will be synced via activity log. When other instances see the deletion event,
    // they will clean up their own relationship arrays.
    // For local cleanup, we just remove from SQL.

    // Delete all relationships involving this task (both directions)
    await this.adapter.exec(
      `DELETE FROM task_relationships WHERE task_id = ? OR related_task_id = ?`,
      [taskId, taskId]
    );

    // Delete task record
    await this.adapter.exec('DELETE FROM tasks WHERE note_id = ?', [taskId]);

    // Delete from task FTS
    await this.adapter.exec('DELETE FROM tasks_fts WHERE note_id = ?', [taskId]);

    // Delete note record
    await this.adapter.exec('DELETE FROM notes WHERE id = ?', [taskId]);

    console.log(`[TaskRepository] Hard deleted task ${taskId} from database`);
  }

  /**
   * Map database row to TaskCache
   */
  private mapTaskRow(row: TaskRow): TaskCache {
    return {
      id: row.note_id,
      title: row.title,
      sdId: row.sd_id,
      folderId: row.folder_id,
      created: row.created,
      modified: row.modified,
      deleted: row.deleted === 1,
      pinned: row.pinned === 1,
      contentPreview: row.content_preview,
      projectId: row.project_id,
      stateId: row.state_id,
      priority: row.priority as TaskPriority,
      typeId: row.type_id,
      typeIds: row.type_ids_json
        ? (JSON.parse(row.type_ids_json) as string[])
        : row.type_id
          ? [row.type_id]
          : [],
      parentTaskId: row.parent_task_id,
      position: row.position !== null ? String(row.position) : null,
      listPosition: row.list_position !== null ? String(row.list_position) : null,
      folderListPosition:
        row.folder_list_position !== null ? String(row.folder_list_position) : null,
      assigneeId: row.assignee_id,
      stateName: row.state_name,
      stateColor: row.state_color,
      isTerminal: row.is_terminal === 1,
      typeNames: row.type_names_json ? (JSON.parse(row.type_names_json) as string[]) : [],
      childCount: row.child_count,
      hasGrandchildren: row.has_grandchildren === 1,
      hasGreatGrandchildren: row.has_great_grandchildren === 1,
      hasUncompletedBlockers: row.uncompleted_blocker_count > 0,
      blockerCount: row.blocker_count,
      discoveredFromCount: row.discovered_from_count,
      commentCount: row.comment_count,
      projectSlugPrefix: row.project_slug_prefix,
      slug: safeFormatSlug(row.project_slug_prefix, row.note_id),
    };
  }

  /**
   * Recompute per-task slugs for a batch of TaskCache results.
   * Groups tasks by project and computes adaptive per-task prefix lengths
   * so that only colliding tasks get longer prefixes.
   */
  private attachPerTaskSlugs(tasks: TaskCache[]): TaskCache[] {
    if (tasks.length === 0) return tasks;

    // Group by project
    const byProject = new Map<string, TaskCache[]>();
    for (const task of tasks) {
      const key = `${task.projectId}:${task.projectSlugPrefix}`;
      let group = byProject.get(key);
      if (!group) {
        group = [];
        byProject.set(key, group);
      }
      group.push(task);
    }

    // Recompute slugs per project
    for (const group of byProject.values()) {
      if (group.length === 0) continue;
      try {
        const slugMap = formatTaskSlugs(
          group[0]!.projectSlugPrefix,
          group.map((t) => ({ id: t.id, title: t.title }))
        );
        for (const task of group) {
          const slug = slugMap.get(task.id);
          if (slug) {
            task.slug = slug;
          }
        }
      } catch {
        // If normalizeUuid fails (e.g., test IDs), keep default slugs from mapTaskRow
      }
    }

    return tasks;
  }

  /**
   * Get all task IDs for a project (lightweight query for slug computation).
   * Only returns non-deleted tasks so that slug prefix lengths are computed
   * against the live task set rather than accumulated historical records.
   */
  async getTaskIdsForProject(projectId: EntityId): Promise<string[]> {
    const rows = await this.adapter.all<{ note_id: string }>(
      'SELECT t.note_id FROM tasks t JOIN notes n ON t.note_id = n.id WHERE t.project_id = ? AND n.deleted = 0',
      [projectId]
    );
    return rows.map((row) => row.note_id);
  }

  /**
   * Compute per-task slug for a single task by loading all project task IDs.
   */
  private async attachSlugForSingleTask(task: TaskCache): Promise<TaskCache> {
    try {
      const allIds = await this.getTaskIdsForProject(task.projectId);
      const encodedIds = allIds.map((id) => normalizeUuid(id));
      const prefixLengths = calculatePerTaskPrefixLengths(encodedIds);
      const encoded = normalizeUuid(task.id);
      const prefixLen = prefixLengths.get(encoded) ?? MIN_UNIQUE_PREFIX_LENGTH;
      task.slug = formatTaskSlug(task.projectSlugPrefix, task.id, prefixLen);
    } catch {
      // Keep default slug from mapTaskRow if normalizeUuid fails
    }
    return task;
  }
}
