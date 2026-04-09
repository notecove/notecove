/**
 * Project Repository
 * Handles all project cache operations
 *
 * Projects are stored in the SD and synced via CRDT.
 * This repository handles the local cache used for efficient querying.
 */

import type {
  DatabaseAdapter,
  EntityId,
  Project,
  StateConfig,
  TypeConfig,
  CreateProjectInput,
  UpdateProjectInput,
  TaskFieldVisibilityConfig,
} from '@notecove/shared';
import {
  DEFAULT_STATES,
  DEFAULT_TYPES,
  DEFAULT_TASK_FIELD_VISIBILITY,
  validateSlugPrefix,
  generateBase32Id,
} from '@notecove/shared';

/**
 * Project cache with state and type counts
 */
export interface ProjectCache extends Project {
  /** Number of states */
  stateCount: number;
  /** Number of types */
  typeCount: number;
  /** Total task count (including deleted) */
  taskCount: number;
  /** Active task count */
  activeTaskCount: number;
  /** Task field visibility config (defaults applied for any missing field) */
  fieldVisibility: Required<TaskFieldVisibilityConfig>;
}

/**
 * Database row type for project queries
 */
interface ProjectRow {
  id: string;
  name: string;
  slug_prefix: string;
  sd_id: string;
  description: string | null;
  default_folder_id: string | null;
  deleted: number;
  purged: number;
  created: number;
  modified: number;
  sort_order: number;
  field_visibility: string | null;
  state_count: number;
  type_count: number;
  task_count: number;
  active_task_count: number;
}

export class ProjectRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  // ============================================================================
  // Project CRUD
  // ============================================================================

  /**
   * Create a new project with default states and types
   */
  async createProject(input: CreateProjectInput): Promise<ProjectCache> {
    const slugPrefix = input.slugPrefix.toUpperCase().replace(/[^A-Z0-9]/g, '');

    // Validate slug prefix
    const validationError = validateSlugPrefix(slugPrefix);
    if (validationError) {
      throw new Error(validationError);
    }

    // Check slug availability
    if (!(await this.isSlugPrefixAvailable(input.sdId, slugPrefix))) {
      throw new Error(`Slug prefix "${slugPrefix}" is already in use`);
    }

    const id = generateBase32Id();
    const now = Date.now();

    // Insert project
    // Get next sort order
    const maxOrderRow = await this.adapter.get<{ max: number | null }>(
      'SELECT MAX(sort_order) as max FROM projects WHERE sd_id = ? AND deleted = 0',
      [input.sdId]
    );
    const sortOrder = (maxOrderRow?.max ?? -1) + 1;

    await this.adapter.exec(
      `INSERT INTO projects (id, sd_id, name, slug_prefix, description, default_folder_id, deleted, created, modified, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
      [
        id,
        input.sdId,
        input.name,
        slugPrefix,
        input.description ?? null,
        input.defaultFolderId ?? null,
        now,
        now,
        sortOrder,
      ]
    );

    // Insert states (custom or defaults)
    const states = input.states ?? DEFAULT_STATES;
    for (const state of states) {
      await this.adapter.exec(
        `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [state.id, id, state.name, state.color, state.isTerminal ? 1 : 0, state.order]
      );
    }

    // Insert types (custom or defaults)
    const types = input.types ?? DEFAULT_TYPES;
    for (const type of types) {
      await this.adapter.exec(
        `INSERT INTO project_types (id, project_id, name, icon, sort_order)
         VALUES (?, ?, ?, ?, ?)`,
        [type.id, id, type.name, type.icon ?? null, type.order]
      );
    }

    const project = await this.getProject(id);
    if (!project) {
      throw new Error('Failed to create project');
    }
    return project;
  }

  /**
   * Get a project by ID
   */
  async getProject(projectId: EntityId): Promise<ProjectCache | null> {
    const row = await this.adapter.get<ProjectRow>(this.buildProjectQuery('WHERE p.id = ?'), [
      projectId,
    ]);
    return row ? this.mapProjectRow(row) : null;
  }

  /**
   * Get a project by slug prefix within an SD
   */
  async getProjectBySlug(sdId: EntityId, slugPrefix: string): Promise<ProjectCache | null> {
    const row = await this.adapter.get<ProjectRow>(
      this.buildProjectQuery('WHERE p.sd_id = ? AND p.slug_prefix = ? AND p.deleted = 0'),
      [sdId, slugPrefix.toUpperCase()]
    );
    return row ? this.mapProjectRow(row) : null;
  }

  /**
   * Update a project
   */
  async updateProject(projectId: EntityId, updates: UpdateProjectInput): Promise<ProjectCache> {
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    const now = Date.now();
    const setters: string[] = [];
    const params: unknown[] = [];

    if (updates.name !== undefined) {
      setters.push('name = ?');
      params.push(updates.name);
    }

    if (updates.description !== undefined) {
      setters.push('description = ?');
      params.push(updates.description);
    }

    if (updates.defaultFolderId !== undefined) {
      setters.push('default_folder_id = ?');
      params.push(updates.defaultFolderId);
    }

    if (setters.length > 0) {
      setters.push('modified = ?');
      params.push(now);
      params.push(projectId);

      await this.adapter.exec(`UPDATE projects SET ${setters.join(', ')} WHERE id = ?`, params);
    }

    const updatedProject = await this.getProject(projectId);
    if (!updatedProject) {
      throw new Error('Failed to update project');
    }
    return updatedProject;
  }

  /**
   * Soft delete a project
   */
  async deleteProject(projectId: EntityId): Promise<void> {
    const now = Date.now();
    await this.adapter.exec('UPDATE projects SET deleted = 1, modified = ? WHERE id = ?', [
      now,
      projectId,
    ]);
  }

  /**
   * Restore a soft-deleted project
   */
  async restoreProject(projectId: EntityId): Promise<ProjectCache> {
    const now = Date.now();
    await this.adapter.exec('UPDATE projects SET deleted = 0, modified = ? WHERE id = ?', [
      now,
      projectId,
    ]);

    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }
    return project;
  }

  /**
   * Hard-delete a project and all related data from SQLite.
   * Used after purging all tasks — frees the slug for reuse.
   * CASCADE handles project_states, project_types, kanban_boards, kanban_columns.
   * Tasks table doesn't cascade, so we clean up any remaining task rows as a safety net.
   */
  async hardDeleteProject(projectId: EntityId): Promise<void> {
    // Safety net: delete any remaining task rows referencing this project
    await this.adapter.exec('DELETE FROM tasks WHERE project_id = ?', [projectId]);
    // Delete the project row (CASCADE handles states, types, boards, columns)
    await this.adapter.exec('DELETE FROM projects WHERE id = ?', [projectId]);
  }

  /**
   * Get all task IDs (note_id) for a project, including deleted tasks.
   * Used by purge to enumerate tasks before permanent deletion.
   */
  async getTaskIdsForProject(projectId: EntityId): Promise<string[]> {
    const rows = await this.adapter.all<{ note_id: string }>(
      'SELECT note_id FROM tasks WHERE project_id = ?',
      [projectId]
    );
    return rows.map((row) => row.note_id);
  }

  /**
   * Get task IDs for non-deleted tasks in a project.
   * Used for slug prefix computation so accumulated deleted tasks don't inflate prefix lengths.
   */
  async getActiveTaskIdsForProject(projectId: EntityId): Promise<string[]> {
    const rows = await this.adapter.all<{ note_id: string }>(
      'SELECT t.note_id FROM tasks t JOIN notes n ON t.note_id = n.id WHERE t.project_id = ? AND n.deleted = 0',
      [projectId]
    );
    return rows.map((row) => row.note_id);
  }

  /**
   * List projects, optionally filtered by SD
   */
  async listProjects(sdId?: EntityId, includeDeleted = false): Promise<ProjectCache[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (sdId) {
      conditions.push('p.sd_id = ?');
      params.push(sdId);
    }

    if (!includeDeleted) {
      conditions.push('p.deleted = 0');
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = this.buildProjectQuery(whereClause) + ' ORDER BY p.sort_order ASC, p.modified DESC';

    const rows = await this.adapter.all<ProjectRow>(sql, params);
    return rows.map((row) => this.mapProjectRow(row));
  }

  /**
   * Reorder projects by updating sort_order
   */
  async reorderProjects(projectIds: string[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      for (let i = 0; i < projectIds.length; i++) {
        await this.adapter.exec('UPDATE projects SET sort_order = ? WHERE id = ?', [
          i,
          projectIds[i],
        ]);
      }
      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  /**
   * Check if a slug prefix is available in an SD
   */
  async isSlugPrefixAvailable(sdId: EntityId, slugPrefix: string): Promise<boolean> {
    const existing = await this.adapter.get<{ id: string }>(
      'SELECT id FROM projects WHERE sd_id = ? AND slug_prefix = ? COLLATE NOCASE',
      [sdId, slugPrefix]
    );
    return !existing;
  }

  // ============================================================================
  // State Configuration
  // ============================================================================

  /**
   * Get all states for a project
   */
  async getStates(projectId: EntityId): Promise<StateConfig[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      color: string;
      is_terminal: number;
      sort_order: number;
    }>(
      'SELECT id, name, color, is_terminal, sort_order FROM project_states WHERE project_id = ? ORDER BY sort_order',
      [projectId]
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color,
      isTerminal: row.is_terminal === 1,
      order: row.sort_order,
    }));
  }

  /**
   * Add a new state at the end of the list
   */
  async addState(projectId: EntityId, state: Omit<StateConfig, 'order'>): Promise<StateConfig> {
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Get next order
    const maxOrderRow = await this.adapter.get<{ max: number | null }>(
      'SELECT MAX(sort_order) as max FROM project_states WHERE project_id = ?',
      [projectId]
    );
    const order = (maxOrderRow?.max ?? -1) + 1;

    await this.adapter.exec(
      `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [state.id, projectId, state.name, state.color, state.isTerminal ? 1 : 0, order]
    );

    return { ...state, order };
  }

  /**
   * Update a state
   */
  async updateState(
    projectId: EntityId,
    stateId: string,
    updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
  ): Promise<StateConfig> {
    const setters: string[] = [];
    const params: unknown[] = [];

    if (updates.name !== undefined) {
      setters.push('name = ?');
      params.push(updates.name);
    }

    if (updates.color !== undefined) {
      setters.push('color = ?');
      params.push(updates.color);
    }

    if (updates.isTerminal !== undefined) {
      setters.push('is_terminal = ?');
      params.push(updates.isTerminal ? 1 : 0);
    }

    if (setters.length > 0) {
      params.push(projectId, stateId);
      await this.adapter.exec(
        `UPDATE project_states SET ${setters.join(', ')} WHERE project_id = ? AND id = ?`,
        params
      );
    }

    const states = await this.getStates(projectId);
    const state = states.find((s) => s.id === stateId);
    if (!state) {
      throw new Error(`State not found: ${stateId}`);
    }
    return state;
  }

  /**
   * Remove a state (fails if tasks use it)
   */
  async removeState(projectId: EntityId, stateId: string): Promise<void> {
    // Check if any tasks use this state
    const taskCount = await this.adapter.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND state_id = ?',
      [projectId, stateId]
    );

    if (taskCount && taskCount.count > 0) {
      throw new Error(`Cannot remove state: ${taskCount.count} tasks are using it`);
    }

    await this.adapter.exec('DELETE FROM project_states WHERE project_id = ? AND id = ?', [
      projectId,
      stateId,
    ]);
  }

  /**
   * Reorder states
   */
  async reorderStates(projectId: EntityId, stateIds: string[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      for (let i = 0; i < stateIds.length; i++) {
        await this.adapter.exec(
          'UPDATE project_states SET sort_order = ? WHERE project_id = ? AND id = ?',
          [i, projectId, stateIds[i]]
        );
      }
      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  // ============================================================================
  // Type Configuration
  // ============================================================================

  /**
   * Get all types for a project
   */
  async getTypes(projectId: EntityId): Promise<TypeConfig[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      icon: string | null;
      sort_order: number;
    }>(
      'SELECT id, name, icon, sort_order FROM project_types WHERE project_id = ? ORDER BY sort_order',
      [projectId]
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ...(row.icon !== null && { icon: row.icon }),
      order: row.sort_order,
    }));
  }

  /**
   * Add a new type at the end of the list
   */
  async addType(projectId: EntityId, type: Omit<TypeConfig, 'order'>): Promise<TypeConfig> {
    const project = await this.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Get next order
    const maxOrderRow = await this.adapter.get<{ max: number | null }>(
      'SELECT MAX(sort_order) as max FROM project_types WHERE project_id = ?',
      [projectId]
    );
    const order = (maxOrderRow?.max ?? -1) + 1;

    await this.adapter.exec(
      `INSERT INTO project_types (id, project_id, name, icon, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
      [type.id, projectId, type.name, type.icon ?? null, order]
    );

    return { ...type, order };
  }

  /**
   * Update a type
   */
  async updateType(
    projectId: EntityId,
    typeId: string,
    updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>
  ): Promise<TypeConfig> {
    const setters: string[] = [];
    const params: unknown[] = [];

    if (updates.name !== undefined) {
      setters.push('name = ?');
      params.push(updates.name);
    }

    if (updates.icon !== undefined) {
      setters.push('icon = ?');
      params.push(updates.icon ?? null);
    }

    if (setters.length > 0) {
      params.push(projectId, typeId);
      await this.adapter.exec(
        `UPDATE project_types SET ${setters.join(', ')} WHERE project_id = ? AND id = ?`,
        params
      );
    }

    const types = await this.getTypes(projectId);
    const type = types.find((t) => t.id === typeId);
    if (!type) {
      throw new Error(`Type not found: ${typeId}`);
    }
    return type;
  }

  /**
   * Remove a type (fails if tasks use it)
   */
  async removeType(projectId: EntityId, typeId: string): Promise<void> {
    // Check if any tasks use this type
    const taskCount = await this.adapter.get<{ count: number }>(
      'SELECT COUNT(*) as count FROM tasks WHERE project_id = ? AND type_id = ?',
      [projectId, typeId]
    );

    if (taskCount && taskCount.count > 0) {
      throw new Error(`Cannot remove type: ${taskCount.count} tasks are using it`);
    }

    await this.adapter.exec('DELETE FROM project_types WHERE project_id = ? AND id = ?', [
      projectId,
      typeId,
    ]);
  }

  /**
   * Reorder types
   */
  async reorderTypes(projectId: EntityId, typeIds: string[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      for (let i = 0; i < typeIds.length; i++) {
        await this.adapter.exec(
          'UPDATE project_types SET sort_order = ? WHERE project_id = ? AND id = ?',
          [i, projectId, typeIds[i]]
        );
      }
      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  // ============================================================================
  // CRDT Sync Methods
  // ============================================================================

  /**
   * Sync states from CRDT (replace all states for a project)
   * Used when syncing from CRDT source of truth to SQLite cache
   */
  async syncStatesFromCrdt(projectId: EntityId, states: StateConfig[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      // Delete all existing states for this project
      await this.adapter.exec('DELETE FROM project_states WHERE project_id = ?', [projectId]);

      // Insert all states from CRDT
      for (const state of states) {
        await this.adapter.exec(
          `INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [state.id, projectId, state.name, state.color, state.isTerminal ? 1 : 0, state.order]
        );
      }

      // Reassign tasks whose state_id no longer exists to the first non-terminal state
      // (or first state overall if all are terminal). This handles the case where a state
      // is removed on another instance and tasks we haven't synced yet still reference it.
      if (states.length > 0) {
        const defaultState =
          states.filter((s) => !s.isTerminal).sort((a, b) => a.order - b.order)[0] ??
          states.sort((a, b) => a.order - b.order)[0]!;

        const stateIds = states.map((s) => s.id);
        const placeholders = stateIds.map(() => '?').join(', ');
        await this.adapter.exec(
          `UPDATE tasks SET state_id = ? WHERE project_id = ? AND state_id NOT IN (${placeholders})`,
          [defaultState.id, projectId, ...stateIds]
        );
      }

      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  /**
   * Sync types from CRDT (replace all types for a project)
   * Used when syncing from CRDT source of truth to SQLite cache
   */
  async syncTypesFromCrdt(projectId: EntityId, types: TypeConfig[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      // Delete all existing types for this project
      await this.adapter.exec('DELETE FROM project_types WHERE project_id = ?', [projectId]);

      // Insert all types from CRDT
      for (const type of types) {
        await this.adapter.exec(
          `INSERT INTO project_types (id, project_id, name, icon, sort_order)
           VALUES (?, ?, ?, ?, ?)`,
          [type.id, projectId, type.name, type.icon ?? null, type.order]
        );
      }

      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }

    // Background cleanup: nullify type_id on tasks whose type no longer exists.
    // Fire-and-forget so it doesn't block the IPC response, even for large task counts.
    if (types.length > 0) {
      const typeIds = types.map((t) => t.id);
      const placeholders = typeIds.map(() => '?').join(', ');
      void this.adapter
        .exec(
          `UPDATE tasks SET type_id = NULL WHERE project_id = ? AND type_id IS NOT NULL AND type_id NOT IN (${placeholders})`,
          [projectId, ...typeIds]
        )
        .catch((err: unknown) => {
          console.error('[syncTypesFromCrdt] Background type_id cleanup failed:', err);
        });
    } else {
      void this.adapter
        .exec(`UPDATE tasks SET type_id = NULL WHERE project_id = ? AND type_id IS NOT NULL`, [
          projectId,
        ])
        .catch((err: unknown) => {
          console.error('[syncTypesFromCrdt] Background type_id cleanup failed:', err);
        });
    }
  }

  // ============================================================================
  // Folder Integration
  // ============================================================================

  /**
   * Get projects that use a folder as their default folder
   * Used to prevent deleting folders that are project defaults
   */
  async getProjectsUsingFolderAsDefault(
    folderId: EntityId
  ): Promise<{ id: EntityId; name: string; slugPrefix: string }[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      slug_prefix: string;
    }>('SELECT id, name, slug_prefix FROM projects WHERE default_folder_id = ? AND deleted = 0', [
      folderId,
    ]);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      slugPrefix: row.slug_prefix,
    }));
  }

  // ============================================================================
  // Private Helpers
  // ============================================================================

  /**
   * Build the base project query with counts
   */
  private buildProjectQuery(whereClause: string): string {
    return `
      SELECT
        p.id,
        p.name,
        p.slug_prefix,
        p.sd_id,
        p.description,
        p.default_folder_id,
        p.deleted,
        p.purged,
        p.created,
        p.modified,
        p.sort_order,
        p.field_visibility,
        (SELECT COUNT(*) FROM project_states ps WHERE ps.project_id = p.id) as state_count,
        (SELECT COUNT(*) FROM project_types pt WHERE pt.project_id = p.id) as type_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) as task_count,
        (SELECT COUNT(*) FROM tasks t JOIN notes n ON t.note_id = n.id WHERE t.project_id = p.id AND n.deleted = 0) as active_task_count
      FROM projects p
      ${whereClause}
    `;
  }

  /**
   * Map database row to ProjectCache
   */
  private mapProjectRow(row: ProjectRow): ProjectCache {
    let fieldVisibility: Required<TaskFieldVisibilityConfig> = { ...DEFAULT_TASK_FIELD_VISIBILITY };
    if (row.field_visibility) {
      try {
        const stored = JSON.parse(row.field_visibility) as TaskFieldVisibilityConfig;
        fieldVisibility = { ...DEFAULT_TASK_FIELD_VISIBILITY, ...stored };
      } catch {
        // Malformed JSON — fall back to defaults
      }
    }
    return {
      id: row.id,
      name: row.name,
      slugPrefix: row.slug_prefix,
      sdId: row.sd_id,
      description: row.description,
      defaultFolderId: row.default_folder_id,
      deleted: row.deleted === 1,
      purged: row.purged === 1,
      created: row.created,
      modified: row.modified,
      order: row.sort_order,
      fieldVisibility,
      stateCount: row.state_count,
      typeCount: row.type_count,
      taskCount: row.task_count,
      activeTaskCount: row.active_task_count,
    };
  }
}
