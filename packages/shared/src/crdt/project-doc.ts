/**
 * CRDT document for a project
 *
 * Projects are stored as CRDT documents, similar to notes.
 * Each project contains metadata, state configuration, type configuration,
 * and Kanban board configuration.
 */

import * as Y from 'yjs';
import type { UUID } from '../types.js';
import type { UpdateOrigin } from './update-origin.js';
import type {
  Project,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  KanbanColumnConfig,
  CreateProjectInput,
} from '../types/project-types.js';
import { DEFAULT_STATES, DEFAULT_TYPES } from '../types/project-types.js';

/**
 * CRDT document for a project
 */
export class ProjectDoc {
  readonly doc: Y.Doc;
  readonly metadata: Y.Map<unknown>;
  readonly states: Y.Array<Y.Map<unknown>>;
  readonly types: Y.Array<Y.Map<unknown>>;
  readonly boards: Y.Array<Y.Map<unknown>>;

  constructor(projectId: UUID, existingDoc?: Y.Doc) {
    this.doc = existingDoc ?? new Y.Doc({ guid: projectId });
    this.metadata = this.doc.getMap('metadata');
    this.states = this.doc.getArray('states');
    this.types = this.doc.getArray('types');
    this.boards = this.doc.getArray('boards');
  }

  /**
   * Create and initialize a new project document
   */
  static create(input: CreateProjectInput): ProjectDoc {
    const projectId = crypto.randomUUID();
    const now = Date.now();
    const projectDoc = new ProjectDoc(projectId);

    projectDoc.doc.transact(() => {
      // Set metadata
      projectDoc.metadata.set('id', projectId);
      projectDoc.metadata.set('name', input.name);
      projectDoc.metadata.set('slugPrefix', input.slugPrefix);
      projectDoc.metadata.set('sdId', input.sdId);
      projectDoc.metadata.set('defaultFolderId', input.defaultFolderId ?? null);
      projectDoc.metadata.set('deleted', false);
      projectDoc.metadata.set('created', now);
      projectDoc.metadata.set('modified', now);

      // Initialize states
      const initialStates = input.states ?? DEFAULT_STATES;
      for (const state of initialStates) {
        const stateMap = new Y.Map<unknown>();
        stateMap.set('id', state.id);
        stateMap.set('name', state.name);
        stateMap.set('color', state.color);
        stateMap.set('isTerminal', state.isTerminal);
        stateMap.set('order', state.order);
        projectDoc.states.push([stateMap]);
      }

      // Initialize types
      const initialTypes = input.types ?? DEFAULT_TYPES;
      for (const type of initialTypes) {
        const typeMap = new Y.Map<unknown>();
        typeMap.set('id', type.id);
        typeMap.set('name', type.name);
        if (type.icon !== undefined) {
          typeMap.set('icon', type.icon);
        }
        typeMap.set('order', type.order);
        projectDoc.types.push([typeMap]);
      }
    }, 'user');

    return projectDoc;
  }

  /**
   * Create a ProjectDoc from an existing Yjs update
   */
  static fromUpdate(projectId: UUID, update: Uint8Array): ProjectDoc {
    const projectDoc = new ProjectDoc(projectId);
    projectDoc.applyUpdate(update);
    return projectDoc;
  }

  /**
   * Check if this project has been initialized with metadata
   */
  hasMetadata(): boolean {
    return (
      this.metadata.has('id') &&
      this.metadata.has('name') &&
      this.metadata.has('slugPrefix') &&
      this.metadata.has('sdId')
    );
  }

  /**
   * Extract project metadata
   */
  extractProject(): Project {
    const now = Date.now();
    return {
      id: this.metadata.get('id') as UUID,
      name: this.metadata.get('name') as string,
      slugPrefix: this.metadata.get('slugPrefix') as string,
      sdId: this.metadata.get('sdId') as UUID,
      description: (this.metadata.get('description') as string | null) ?? null,
      defaultFolderId: (this.metadata.get('defaultFolderId') as UUID | null) ?? null,
      deleted: (this.metadata.get('deleted') as boolean | undefined) ?? false,
      purged: (this.metadata.get('purged') as boolean | undefined) ?? false,
      created: (this.metadata.get('created') as number | undefined) ?? now,
      modified: (this.metadata.get('modified') as number | undefined) ?? now,
    };
  }

  /**
   * Extract all state configurations
   */
  extractStates(): StateConfig[] {
    const states: StateConfig[] = [];
    for (let i = 0; i < this.states.length; i++) {
      const stateMap = this.states.get(i);
      states.push(this.mapToState(stateMap));
    }
    return states.sort((a, b) => a.order - b.order);
  }

  /**
   * Extract all type configurations
   */
  extractTypes(): TypeConfig[] {
    const types: TypeConfig[] = [];
    for (let i = 0; i < this.types.length; i++) {
      const typeMap = this.types.get(i);
      types.push(this.mapToType(typeMap));
    }
    return types.sort((a, b) => a.order - b.order);
  }

  /**
   * Extract all Kanban board configurations
   */
  extractBoards(): KanbanBoardConfig[] {
    const boards: KanbanBoardConfig[] = [];
    for (let i = 0; i < this.boards.length; i++) {
      const boardMap = this.boards.get(i);
      boards.push(this.mapToBoard(boardMap));
    }
    return boards;
  }

  /**
   * Get the first non-terminal state (used as default for new tasks)
   */
  getDefaultStateId(): string | null {
    const states = this.extractStates();
    const defaultState = states.find((s) => !s.isTerminal);
    return defaultState?.id ?? states[0]?.id ?? null;
  }

  // ============================================================================
  // MUTATIONS
  // ============================================================================

  /**
   * Update project metadata
   */
  updateProject(updates: Partial<Pick<Project, 'name' | 'defaultFolderId'>>): void {
    this.doc.transact(() => {
      if (updates.name !== undefined) {
        this.metadata.set('name', updates.name);
      }
      if (updates.defaultFolderId !== undefined) {
        this.metadata.set('defaultFolderId', updates.defaultFolderId);
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Mark project as deleted (soft delete)
   */
  markDeleted(): void {
    this.doc.transact(() => {
      this.metadata.set('deleted', true);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Restore a deleted project
   */
  markRestored(): void {
    this.doc.transact(() => {
      this.metadata.set('deleted', false);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // STATE MUTATIONS
  // ============================================================================

  /**
   * Add a new state
   */
  addState(state: StateConfig): void {
    this.doc.transact(() => {
      const stateMap = new Y.Map<unknown>();
      stateMap.set('id', state.id);
      stateMap.set('name', state.name);
      stateMap.set('color', state.color);
      stateMap.set('isTerminal', state.isTerminal);
      stateMap.set('order', state.order);
      this.states.push([stateMap]);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update an existing state
   */
  updateState(stateId: string, updates: Partial<Omit<StateConfig, 'id'>>): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.states.length; i++) {
        const stateMap = this.states.get(i);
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
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a state
   */
  removeState(stateId: string): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.states.length; i++) {
        const stateMap = this.states.get(i);
        if (stateMap.get('id') === stateId) {
          this.states.delete(i, 1);
          break;
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder states by setting new order values
   */
  reorderStates(stateIds: string[]): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.states.length; i++) {
        const stateMap = this.states.get(i);
        const stateId = stateMap.get('id') as string;
        const newOrder = stateIds.indexOf(stateId);
        if (newOrder !== -1) {
          stateMap.set('order', newOrder);
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // TYPE MUTATIONS
  // ============================================================================

  /**
   * Add a new type
   */
  addType(type: TypeConfig): void {
    this.doc.transact(() => {
      const typeMap = new Y.Map<unknown>();
      typeMap.set('id', type.id);
      typeMap.set('name', type.name);
      if (type.icon !== undefined) {
        typeMap.set('icon', type.icon);
      }
      typeMap.set('order', type.order);
      this.types.push([typeMap]);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update an existing type
   */
  updateType(typeId: string, updates: Partial<Omit<TypeConfig, 'id'>>): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.types.length; i++) {
        const typeMap = this.types.get(i);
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
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a type
   */
  removeType(typeId: string): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.types.length; i++) {
        const typeMap = this.types.get(i);
        if (typeMap.get('id') === typeId) {
          this.types.delete(i, 1);
          break;
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder types by setting new order values
   */
  reorderTypes(typeIds: string[]): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.types.length; i++) {
        const typeMap = this.types.get(i);
        const typeId = typeMap.get('id') as string;
        const newOrder = typeIds.indexOf(typeId);
        if (newOrder !== -1) {
          typeMap.set('order', newOrder);
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // BOARD MUTATIONS
  // ============================================================================

  /**
   * Add a new Kanban board
   */
  addBoard(board: KanbanBoardConfig): void {
    this.doc.transact(() => {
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
        columnMap.set('order', column.order);
        columnsArray.push([columnMap]);
      }
      boardMap.set('columns', columnsArray);

      this.boards.push([boardMap]);
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update a Kanban board
   */
  updateBoard(boardId: string, updates: Partial<Omit<KanbanBoardConfig, 'id' | 'columns'>>): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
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
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a Kanban board
   */
  removeBoard(boardId: string): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
        if (boardMap.get('id') === boardId) {
          this.boards.delete(i, 1);
          break;
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  // ============================================================================
  // COLUMN MUTATIONS
  // ============================================================================

  /**
   * Add a column to a board
   */
  addColumn(boardId: string, column: KanbanColumnConfig): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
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
          columnMap.set('order', column.order);
          columnsArray.push([columnMap]);
          break;
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Update a column in a board
   */
  updateColumn(
    boardId: string,
    columnId: string,
    updates: Partial<Omit<KanbanColumnConfig, 'id'>>
  ): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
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
              if (updates.order !== undefined) {
                columnMap.set('order', updates.order);
              }
              break;
            }
          }
          break;
        }
      }
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Remove a column from a board
   */
  removeColumn(boardId: string, columnId: string): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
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
      this.metadata.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Reorder columns in a board by setting new order values
   */
  reorderColumns(boardId: string, columnIds: string[]): void {
    this.doc.transact(() => {
      for (let i = 0; i < this.boards.length; i++) {
        const boardMap = this.boards.get(i);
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
      this.metadata.set('modified', Date.now());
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
    Y.applyUpdate(this.doc, update, origin);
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
    if (stateId !== undefined) {
      column.stateId = stateId;
    }
    if (filter !== undefined) {
      column.filter = filter;
    }
    if (color !== undefined) {
      column.color = color;
    }
    return column;
  }
}
