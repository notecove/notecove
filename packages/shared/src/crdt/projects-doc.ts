/**
 * CRDT document for all projects in a Storage Directory
 *
 * Similar to FolderTreeDoc, this is a singleton per SD containing all projects.
 * Each project is stored as a nested Y.Map with metadata, states, types, and boards.
 */

import * as Y from 'yjs';
import type { EntityId } from '../types.js';
import type { UpdateOrigin } from './update-origin.js';
import type {
  Project,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  KanbanColumnConfig,
  CreateProjectInput,
  UpdateProjectInput,
  TaskFieldVisibilityConfig,
} from '../types/project-types.js';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '../types/project-types.js';

interface InvariantViolation {
  type: 'count-decreased' | 'id-missing' | 'modified-regressed';
  details: string;
}

interface InvariantSnapshot {
  projectIds: Set<string>;
  modifiedTimestamps: Map<string, number>;
  count: number;
}
import { DEFAULT_STATES, DEFAULT_TYPES } from '../types/project-types.js';
import { generateBase32Id } from '../utils/id-generation.js';

/**
 * CRDT document for all projects in an SD
 */
export class ProjectsDoc {
  readonly doc: Y.Doc;
  readonly projects: Y.Map<Y.Map<unknown>>;
  private _entryCountHighWaterMark = 0;
  private _invariantSnapshot: InvariantSnapshot | null = null;

  constructor(_sdId: EntityId, existingDoc?: Y.Doc) {
    // Note: sdId is kept for API compatibility but not used for guid.
    // Yjs will use the guid from the applied update data.
    this.doc = existingDoc ?? new Y.Doc();
    this.projects = this.doc.getMap('projects');
    this._observeEntryCount();
  }

  private _observeEntryCount(): void {
    this.projects.observe(() => {
      const current = this.projects.size;
      if (current > this._entryCountHighWaterMark) {
        this._entryCountHighWaterMark = current;
      }
    });
  }

  /**
   * Create and initialize a new project document for an SD
   */
  static create(sdId: EntityId): ProjectsDoc {
    return new ProjectsDoc(sdId);
  }

  /**
   * Create a ProjectsDoc from an existing Yjs update
   */
  static fromUpdate(sdId: EntityId, update: Uint8Array): ProjectsDoc {
    const projectsDoc = new ProjectsDoc(sdId);
    projectsDoc.applyUpdate(update);
    return projectsDoc;
  }

  /**
   * Check if this document has any projects
   */
  hasProjects(): boolean {
    return this.projects.size > 0;
  }

  // ============================================================================
  // PROJECT CRUD
  // ============================================================================

  /**
   * Create a new project
   */
  createProject(input: CreateProjectInput): Project {
    const projectId = generateBase32Id();
    const now = Date.now();

    // Calculate the next order value (max existing order + 1)
    const nextOrder = this._getNextOrder();

    this.doc.transact(() => {
      const projectMap = new Y.Map<unknown>();

      // Metadata
      const metadataMap = new Y.Map<unknown>();
      metadataMap.set('id', projectId);
      metadataMap.set('name', input.name);
      metadataMap.set('slugPrefix', input.slugPrefix);
      metadataMap.set('sdId', input.sdId);
      metadataMap.set('description', input.description ?? null);
      metadataMap.set('defaultFolderId', input.defaultFolderId ?? null);
      metadataMap.set('deleted', false);
      metadataMap.set('purged', false);
      metadataMap.set('created', now);
      metadataMap.set('modified', now);
      metadataMap.set('order', nextOrder);
      projectMap.set('metadata', metadataMap);

      // Initialize states
      const statesArray = new Y.Array<Y.Map<unknown>>();
      const initialStates = input.states ?? DEFAULT_STATES;
      for (const state of initialStates) {
        const stateMap = new Y.Map<unknown>();
        stateMap.set('id', state.id);
        stateMap.set('name', state.name);
        stateMap.set('color', state.color);
        stateMap.set('isTerminal', state.isTerminal);
        stateMap.set('order', state.order);
        statesArray.push([stateMap]);
      }
      projectMap.set('states', statesArray);

      // Initialize types
      const typesArray = new Y.Array<Y.Map<unknown>>();
      const initialTypes = input.types ?? DEFAULT_TYPES;
      for (const type of initialTypes) {
        const typeMap = new Y.Map<unknown>();
        typeMap.set('id', type.id);
        typeMap.set('name', type.name);
        if (type.icon !== undefined) {
          typeMap.set('icon', type.icon);
        }
        typeMap.set('order', type.order);
        typesArray.push([typeMap]);
      }
      projectMap.set('types', typesArray);

      // Initialize boards (empty)
      const boardsArray = new Y.Array<Y.Map<unknown>>();
      projectMap.set('boards', boardsArray);

      // Initialize field visibility (empty map — defaults applied at read time)
      const fieldVisibilityMap = new Y.Map<boolean>();
      projectMap.set('fieldVisibility', fieldVisibilityMap);

      // Add project to projects map
      this.projects.set(projectId, projectMap);
    }, 'user');

    const created = this.extractProject(projectId);
    if (!created) {
      throw new Error(`Failed to extract project ${projectId} immediately after creating it`);
    }
    return created;
  }

  /**
   * Create a project from existing data (for migration)
   */
  createProjectFromData(
    data: Project & {
      states: StateConfig[];
      types: TypeConfig[];
      boards: KanbanBoardConfig[];
    }
  ): void {
    this.doc.transact(() => {
      const projectMap = new Y.Map<unknown>();

      // Metadata
      const metadataMap = new Y.Map<unknown>();
      metadataMap.set('id', data.id);
      metadataMap.set('name', data.name);
      metadataMap.set('slugPrefix', data.slugPrefix);
      metadataMap.set('sdId', data.sdId);
      metadataMap.set('description', data.description ?? null);
      metadataMap.set('defaultFolderId', data.defaultFolderId);
      metadataMap.set('deleted', data.deleted);
      metadataMap.set('purged', data.purged);
      metadataMap.set('created', data.created);
      metadataMap.set('modified', data.modified);
      metadataMap.set('order', data.order ?? 0);
      projectMap.set('metadata', metadataMap);

      // States
      const statesArray = new Y.Array<Y.Map<unknown>>();
      for (const state of data.states) {
        const stateMap = new Y.Map<unknown>();
        stateMap.set('id', state.id);
        stateMap.set('name', state.name);
        stateMap.set('color', state.color);
        stateMap.set('isTerminal', state.isTerminal);
        stateMap.set('order', state.order);
        statesArray.push([stateMap]);
      }
      projectMap.set('states', statesArray);

      // Types
      const typesArray = new Y.Array<Y.Map<unknown>>();
      for (const type of data.types) {
        const typeMap = new Y.Map<unknown>();
        typeMap.set('id', type.id);
        typeMap.set('name', type.name);
        if (type.icon !== undefined) {
          typeMap.set('icon', type.icon);
        }
        typeMap.set('order', type.order);
        typesArray.push([typeMap]);
      }
      projectMap.set('types', typesArray);

      // Boards
      const boardsArray = new Y.Array<Y.Map<unknown>>();
      for (const board of data.boards) {
        const boardMap = this.createBoardMap(board);
        boardsArray.push([boardMap]);
      }
      projectMap.set('boards', boardsArray);

      // Initialize field visibility (empty map — defaults applied at read time)
      const fieldVisibilityMap = new Y.Map<boolean>();
      projectMap.set('fieldVisibility', fieldVisibilityMap);

      // Add project to projects map
      this.projects.set(data.id, projectMap);
    }, 'user');
  }

  /**
   * Update project metadata
   */
  updateProject(projectId: EntityId, updates: UpdateProjectInput): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      if (updates.name !== undefined) {
        metadataMap.set('name', updates.name);
      }
      if (updates.description !== undefined) {
        metadataMap.set('description', updates.description);
      }
      if (updates.defaultFolderId !== undefined) {
        metadataMap.set('defaultFolderId', updates.defaultFolderId);
      }
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Delete a project (soft delete)
   */
  deleteProject(projectId: EntityId): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('deleted', true);
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Purge a project — marks it as permanently deleted (irreversible)
   * Sets both purged and deleted to true. Cannot be restored after this.
   */
  purgeProject(projectId: EntityId): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('purged', true);
      metadataMap.set('deleted', true);
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Restore a deleted project
   */
  restoreProject(projectId: EntityId): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    if (metadataMap.get('purged') === true) {
      throw new Error('Cannot restore a purged project');
    }

    this.doc.transact(() => {
      metadataMap.set('deleted', false);
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Extract a single project
   */
  extractProject(projectId: EntityId): Project | null {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      return null;
    }

    const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
    if (!metadataMap) {
      console.log(`[ProjectsDoc] ERROR: No metadata map found for project ${projectId}`);
      return null;
    }

    const now = Date.now();

    const project = {
      id: (metadataMap.get('id') as EntityId) ?? '',
      name: (metadataMap.get('name') as string) ?? '',
      slugPrefix: (metadataMap.get('slugPrefix') as string) ?? '',
      sdId: (metadataMap.get('sdId') as EntityId) ?? '',
      description: (metadataMap.get('description') as string | null) ?? null,
      defaultFolderId: (metadataMap.get('defaultFolderId') as EntityId | null) ?? null,
      deleted: (metadataMap.get('deleted') as boolean | undefined) ?? false,
      purged: (metadataMap.get('purged') as boolean | undefined) ?? false,
      created: (metadataMap.get('created') as number | undefined) ?? now,
      modified: (metadataMap.get('modified') as number | undefined) ?? now,
      order: (metadataMap.get('order') as number | undefined) ?? 0,
    };

    return project;
  }

  /**
   * Extract all projects, sorted by order
   */
  extractAllProjects(): Project[] {
    const projects: Project[] = [];
    for (const [projectId] of this.projects) {
      const project = this.extractProject(projectId);
      if (project) {
        projects.push(project);
      }
    }
    return projects.sort((a, b) => a.order - b.order);
  }

  /**
   * Get the first non-terminal state for a project (used as default for new tasks)
   */
  getDefaultStateId(projectId: EntityId): string | null {
    const states = this.extractStates(projectId);
    const defaultState = states.find((s) => !s.isTerminal);
    return defaultState?.id ?? states[0]?.id ?? null;
  }

  /**
   * Reorder projects by setting order values based on the provided ID array
   */
  reorderProjects(projectIds: string[]): void {
    this.doc.transact(() => {
      for (let i = 0; i < projectIds.length; i++) {
        const projectId = projectIds[i];
        if (!projectId) continue;
        const projectMap = this.projects.get(projectId);
        if (!projectMap) continue;
        const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
        metadataMap.set('order', i);
        metadataMap.set('modified', Date.now());
      }
    }, 'user');
  }

  /**
   * Get the next order value for a new project (max existing + 1)
   */
  private _getNextOrder(): number {
    let maxOrder = -1;
    for (const [, projectMap] of this.projects) {
      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      const order = (metadataMap?.get('order') as number | undefined) ?? 0;
      if (order > maxOrder) {
        maxOrder = order;
      }
    }
    return maxOrder + 1;
  }

  // ============================================================================
  // STATE CRUD
  // ============================================================================

  /**
   * Add a new state to a project
   */
  addState(projectId: EntityId, state: StateConfig): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
      const stateMap = new Y.Map<unknown>();
      stateMap.set('id', state.id);
      stateMap.set('name', state.name);
      stateMap.set('color', state.color);
      stateMap.set('isTerminal', state.isTerminal);
      stateMap.set('order', state.order);
      statesArray.push([stateMap]);

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update an existing state
   */
  updateState(
    projectId: EntityId,
    stateId: string,
    updates: Partial<Omit<StateConfig, 'id'>>
  ): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < statesArray.length; i++) {
        const stateMap = statesArray.get(i);
        if (stateMap.get('id') === stateId) {
          if (updates.name !== undefined) {
            stateMap.set('name', updates.name);
          }
          if (updates.color !== undefined) {
            stateMap.set('color', updates.color);
          }
          if (updates.isTerminal !== undefined) {
            stateMap.set('isTerminal', updates.isTerminal);
          }
          if (updates.order !== undefined) {
            stateMap.set('order', updates.order);
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a state from a project
   */
  removeState(projectId: EntityId, stateId: string): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < statesArray.length; i++) {
        const stateMap = statesArray.get(i);
        if (stateMap.get('id') === stateId) {
          statesArray.delete(i, 1);
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder states in a project
   */
  reorderStates(projectId: EntityId, stateIds: string[]): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < statesArray.length; i++) {
        const stateMap = statesArray.get(i);
        const stateId = stateMap.get('id') as string;
        const newOrder = stateIds.indexOf(stateId);
        if (newOrder !== -1) {
          stateMap.set('order', newOrder);
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Extract all states for a project
   */
  extractStates(projectId: EntityId): StateConfig[] {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      return [];
    }

    const statesArray = projectMap.get('states') as Y.Array<Y.Map<unknown>>;
    const states: StateConfig[] = [];
    for (let i = 0; i < statesArray.length; i++) {
      const stateMap = statesArray.get(i);
      states.push(this.mapToState(stateMap));
    }
    return states.sort((a, b) => a.order - b.order);
  }

  // ============================================================================
  // TYPE CRUD
  // ============================================================================

  /**
   * Add a new type to a project
   */
  addType(projectId: EntityId, type: TypeConfig): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
      const typeMap = new Y.Map<unknown>();
      typeMap.set('id', type.id);
      typeMap.set('name', type.name);
      if (type.icon !== undefined) {
        typeMap.set('icon', type.icon);
      }
      typeMap.set('order', type.order);
      typesArray.push([typeMap]);

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update an existing type
   */
  updateType(projectId: EntityId, typeId: string, updates: Partial<Omit<TypeConfig, 'id'>>): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < typesArray.length; i++) {
        const typeMap = typesArray.get(i);
        if (typeMap.get('id') === typeId) {
          if (updates.name !== undefined) {
            typeMap.set('name', updates.name);
          }
          if (updates.icon !== undefined) {
            typeMap.set('icon', updates.icon);
          }
          if (updates.order !== undefined) {
            typeMap.set('order', updates.order);
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a type from a project
   */
  removeType(projectId: EntityId, typeId: string): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < typesArray.length; i++) {
        const typeMap = typesArray.get(i);
        if (typeMap.get('id') === typeId) {
          typesArray.delete(i, 1);
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder types in a project
   */
  reorderTypes(projectId: EntityId, typeIds: string[]): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < typesArray.length; i++) {
        const typeMap = typesArray.get(i);
        const typeId = typeMap.get('id') as string;
        const newOrder = typeIds.indexOf(typeId);
        if (newOrder !== -1) {
          typeMap.set('order', newOrder);
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Extract all types for a project
   */
  extractTypes(projectId: EntityId): TypeConfig[] {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      return [];
    }

    const typesArray = projectMap.get('types') as Y.Array<Y.Map<unknown>>;
    const types: TypeConfig[] = [];
    for (let i = 0; i < typesArray.length; i++) {
      const typeMap = typesArray.get(i);
      types.push(this.mapToType(typeMap));
    }
    return types.sort((a, b) => a.order - b.order);
  }

  // ============================================================================
  // BOARD CRUD
  // ============================================================================

  /**
   * Add a new Kanban board to a project
   */
  addBoard(projectId: EntityId, board: KanbanBoardConfig): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      const boardMap = this.createBoardMap(board);
      boardsArray.push([boardMap]);

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update a Kanban board
   */
  updateBoard(
    projectId: EntityId,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id' | 'columns'>>
  ): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          if (updates.name !== undefined) {
            boardMap.set('name', updates.name);
          }
          if (updates.boardType !== undefined) {
            boardMap.set('boardType', updates.boardType);
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a Kanban board from a project
   */
  removeBoard(projectId: EntityId, boardId: string): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          boardsArray.delete(i, 1);
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Extract all boards for a project
   */
  extractBoards(projectId: EntityId): KanbanBoardConfig[] {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      return [];
    }

    const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
    const boards: KanbanBoardConfig[] = [];
    for (let i = 0; i < boardsArray.length; i++) {
      const boardMap = boardsArray.get(i);
      boards.push(this.mapToBoard(boardMap));
    }
    return boards;
  }

  // ============================================================================
  // COLUMN CRUD
  // ============================================================================

  /**
   * Add a column to a board
   */
  addColumn(projectId: EntityId, boardId: string, column: KanbanColumnConfig): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          const columnsArray = boardMap.get('columns') as Y.Array<Y.Map<unknown>>;
          const columnMap = new Y.Map<unknown>();
          columnMap.set('id', column.id);
          columnMap.set('name', column.name);
          if (column.stateId !== undefined) {
            columnMap.set('stateId', column.stateId);
          }
          if (column.filter !== undefined) {
            columnMap.set('filter', column.filter);
          }
          if (column.color !== undefined) {
            columnMap.set('color', column.color);
          }
          if (column.sort !== undefined) {
            columnMap.set('sort', column.sort);
          }
          columnMap.set('order', column.order);
          columnsArray.push([columnMap]);
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update a column in a board
   */
  updateColumn(
    projectId: EntityId,
    boardId: string,
    columnId: string,
    updates: Partial<Omit<KanbanColumnConfig, 'id'>>
  ): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          const columnsArray = boardMap.get('columns') as Y.Array<Y.Map<unknown>>;
          for (let j = 0; j < columnsArray.length; j++) {
            const columnMap = columnsArray.get(j);
            if (columnMap.get('id') === columnId) {
              if (updates.name !== undefined) {
                columnMap.set('name', updates.name);
              }
              if (updates.stateId !== undefined) {
                columnMap.set('stateId', updates.stateId);
              }
              if (updates.filter !== undefined) {
                columnMap.set('filter', updates.filter);
              }
              if (updates.color !== undefined) {
                columnMap.set('color', updates.color);
              }
              if (updates.sort !== undefined) {
                // An empty string clears the sort (back to manual order)
                if (updates.sort === '') {
                  columnMap.delete('sort');
                } else {
                  columnMap.set('sort', updates.sort);
                }
              }
              if (updates.order !== undefined) {
                columnMap.set('order', updates.order);
              }
              break;
            }
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a column from a board
   */
  removeColumn(projectId: EntityId, boardId: string, columnId: string): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          const columnsArray = boardMap.get('columns') as Y.Array<Y.Map<unknown>>;
          for (let j = 0; j < columnsArray.length; j++) {
            const columnMap = columnsArray.get(j);
            if (columnMap.get('id') === columnId) {
              columnsArray.delete(j, 1);
              break;
            }
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder columns in a board
   */
  reorderColumns(projectId: EntityId, boardId: string, columnIds: string[]): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      const boardsArray = projectMap.get('boards') as Y.Array<Y.Map<unknown>>;
      for (let i = 0; i < boardsArray.length; i++) {
        const boardMap = boardsArray.get(i);
        if (boardMap.get('id') === boardId) {
          const columnsArray = boardMap.get('columns') as Y.Array<Y.Map<unknown>>;
          for (let j = 0; j < columnsArray.length; j++) {
            const columnMap = columnsArray.get(j);
            const columnId = columnMap.get('id') as string;
            const newOrder = columnIds.indexOf(columnId);
            if (newOrder !== -1) {
              columnMap.set('order', newOrder);
            }
          }
          break;
        }
      }

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // FIELD VISIBILITY
  // ============================================================================

  /**
   * Extract the field visibility config for a project.
   * Returns defaults for any field not explicitly set, and full defaults
   * if the project does not exist or has no fieldVisibility map.
   */
  extractFieldVisibility(projectId: EntityId): Required<TaskFieldVisibilityConfig> {
    const projectMap = this.projects.get(projectId);
    const defaults = { ...DEFAULT_TASK_FIELD_VISIBILITY };
    if (!projectMap) {
      return defaults;
    }

    const fvMap = projectMap.get('fieldVisibility') as Y.Map<boolean> | undefined;
    if (!fvMap) {
      return defaults;
    }

    const result = { ...defaults };
    for (const key of Object.keys(defaults) as Array<keyof TaskFieldVisibilityConfig>) {
      const stored = fvMap.get(key);
      if (stored !== undefined) {
        result[key] = stored;
      }
    }
    return result;
  }

  /**
   * Set a single field's visibility for a project.
   * Throws if the project does not exist.
   */
  setFieldVisibility(
    projectId: EntityId,
    field: keyof TaskFieldVisibilityConfig,
    visible: boolean
  ): void {
    const projectMap = this.projects.get(projectId);
    if (!projectMap) {
      throw new Error(`Project not found: ${projectId}`);
    }

    this.doc.transact(() => {
      let fvMap = projectMap.get('fieldVisibility') as Y.Map<boolean> | undefined;
      if (!fvMap) {
        fvMap = new Y.Map<boolean>();
        projectMap.set('fieldVisibility', fvMap);
      }
      fvMap.set(field, visible);

      const metadataMap = projectMap.get('metadata') as Y.Map<unknown>;
      metadataMap.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // SERIALIZATION
  // ============================================================================

  /**
   * Get the current state as an update
   */
  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  /**
   * Apply an update from another instance
   */
  applyUpdate(update: Uint8Array, origin: UpdateOrigin = 'remote'): void {
    const countBefore = this.projects.size;
    Y.applyUpdate(this.doc, update, origin);
    const countAfter = this.projects.size;

    if (countAfter < countBefore) {
      console.error(
        `[CRDT-INTEGRITY] ProjectsDoc entry count decreased: ${countBefore} → ${countAfter} (origin: ${String(origin)}). ` +
          `This indicates data loss — an incomplete state may have been applied.`
      );
    }
  }

  /** Current number of entries in the Y.Map (including purged) */
  getEntryCount(): number {
    return this.projects.size;
  }

  /** Highest entry count ever observed for this doc instance */
  getEntryCountHighWaterMark(): number {
    return this._entryCountHighWaterMark;
  }

  /** Returns true if current entry count is below the high-water mark */
  hasEntryCountViolation(): boolean {
    return this.projects.size < this._entryCountHighWaterMark;
  }

  // ============================================================================
  // INVARIANT ASSERTIONS
  // ============================================================================

  /**
   * Capture a snapshot of current project state for later invariant checking.
   * Call this BEFORE applying updates (e.g., before reload).
   * On initial load, call AFTER applying to establish baseline.
   */
  captureInvariantSnapshot(): void {
    const projectIds = new Set<string>();
    const modifiedTimestamps = new Map<string, number>();

    for (const [projectId] of this.projects) {
      projectIds.add(projectId);
      const projectMap = this.projects.get(projectId);
      if (projectMap) {
        const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
        if (metadataMap) {
          const modified = metadataMap.get('modified') as number | undefined;
          if (modified !== undefined) {
            modifiedTimestamps.set(projectId, modified);
          }
        }
      }
    }

    this._invariantSnapshot = {
      projectIds,
      modifiedTimestamps,
      count: this.projects.size,
    };
  }

  /**
   * Check current state against previously captured snapshot for invariant violations.
   * Returns empty array if no snapshot exists (first load) or no violations found.
   */
  checkInvariantViolations(): InvariantViolation[] {
    if (!this._invariantSnapshot) {
      return [];
    }

    const violations: InvariantViolation[] = [];
    const snapshot = this._invariantSnapshot;
    const currentCount = this.projects.size;

    // Check 1: Project count monotonically non-decreasing
    if (currentCount < snapshot.count) {
      violations.push({
        type: 'count-decreased',
        details:
          `Project count decreased from ${snapshot.count} to ${currentCount}. ` +
          `Projects can be soft-deleted but never removed from the Y.Map.`,
      });
    }

    // Check 2: All previous project IDs still present
    for (const previousId of snapshot.projectIds) {
      if (!this.projects.has(previousId)) {
        violations.push({
          type: 'id-missing',
          details:
            `Project ID ${previousId} was present in previous load but is now missing. ` +
            `Projects should never be removed from the Y.Map.`,
        });
      }
    }

    // Check 3: Modified timestamps non-regressing
    for (const [projectId, previousModified] of snapshot.modifiedTimestamps) {
      const projectMap = this.projects.get(projectId);
      if (projectMap) {
        const metadataMap = projectMap.get('metadata') as Y.Map<unknown> | undefined;
        if (metadataMap) {
          const currentModified = metadataMap.get('modified') as number | undefined;
          if (currentModified !== undefined && currentModified < previousModified) {
            violations.push({
              type: 'modified-regressed',
              details:
                `Project ${projectId} modified timestamp regressed from ${previousModified} ` +
                `to ${currentModified}. Timestamps should be monotonically non-decreasing.`,
            });
          }
        }
      }
    }

    return violations;
  }

  /**
   * Destroy the document and free resources
   */
  destroy(): void {
    this.doc.destroy();
  }

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  private createBoardMap(board: KanbanBoardConfig): Y.Map<unknown> {
    const boardMap = new Y.Map<unknown>();
    boardMap.set('id', board.id);
    boardMap.set('name', board.name);
    boardMap.set('boardType', board.boardType);

    const columnsArray = new Y.Array<Y.Map<unknown>>();
    for (const column of board.columns) {
      const columnMap = new Y.Map<unknown>();
      columnMap.set('id', column.id);
      columnMap.set('name', column.name);
      if (column.stateId !== undefined) {
        columnMap.set('stateId', column.stateId);
      }
      if (column.filter !== undefined) {
        columnMap.set('filter', column.filter);
      }
      if (column.color !== undefined) {
        columnMap.set('color', column.color);
      }
      if (column.sort !== undefined) {
        columnMap.set('sort', column.sort);
      }
      columnMap.set('order', column.order);
      columnsArray.push([columnMap]);
    }
    boardMap.set('columns', columnsArray);

    return boardMap;
  }

  private mapToState(map: Y.Map<unknown>): StateConfig {
    return {
      id: map.get('id') as string,
      name: map.get('name') as string,
      color: map.get('color') as string,
      isTerminal: (map.get('isTerminal') as boolean | undefined) ?? false,
      order: (map.get('order') as number | undefined) ?? 0,
    };
  }

  private mapToType(map: Y.Map<unknown>): TypeConfig {
    const type: TypeConfig = {
      id: map.get('id') as string,
      name: map.get('name') as string,
      order: (map.get('order') as number | undefined) ?? 0,
    };
    const icon = map.get('icon') as string | undefined;
    if (icon !== undefined) {
      type.icon = icon;
    }
    return type;
  }

  private mapToBoard(map: Y.Map<unknown>): KanbanBoardConfig {
    const columnsArray = map.get('columns') as Y.Array<Y.Map<unknown>> | undefined;
    const columns: KanbanColumnConfig[] = [];

    if (columnsArray) {
      for (let i = 0; i < columnsArray.length; i++) {
        const columnMap = columnsArray.get(i);
        columns.push(this.mapToColumn(columnMap));
      }
    }

    return {
      id: map.get('id') as string,
      name: map.get('name') as string,
      boardType: map.get('boardType') as 'state-based' | 'custom',
      columns: columns.sort((a, b) => a.order - b.order),
    };
  }

  private mapToColumn(map: Y.Map<unknown>): KanbanColumnConfig {
    const column: KanbanColumnConfig = {
      id: map.get('id') as string,
      name: map.get('name') as string,
      order: (map.get('order') as number | undefined) ?? 0,
    };
    const stateId = map.get('stateId') as string | undefined;
    const filter = map.get('filter') as string | undefined;
    const color = map.get('color') as string | undefined;
    const sort = map.get('sort') as string | undefined;
    if (stateId !== undefined) {
      column.stateId = stateId;
    }
    if (filter !== undefined) {
      column.filter = filter;
    }
    if (color !== undefined) {
      column.color = color;
    }
    if (sort !== undefined && sort !== '') {
      column.sort = sort;
    }
    return column;
  }
}
