/**
 * Project IPC Handlers
 *
 * Handles all project-related IPC operations including CRUD,
 * state configuration, and type configuration.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type {
  UUID,
  CreateProjectInput,
  UpdateProjectInput,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
} from '@notecove/shared';
import type { ProjectCache } from '../../database/project-repository';
import type { SqliteDatabase } from '../../database';

// Helper to get project repository from database
function getProjectRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getProjectRepository();
}

// Helper to get board repository from database
function getBoardRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getBoardRepository();
}

/**
 * Register all project IPC handlers
 */
export function registerProjectHandlers(ctx: HandlerContext): void {
  // Project CRUD
  ipcMain.handle('project:create', handleCreateProject(ctx));
  ipcMain.handle('project:get', handleGetProject(ctx));
  ipcMain.handle('project:getBySlug', handleGetProjectBySlug(ctx));
  ipcMain.handle('project:update', handleUpdateProject(ctx));
  ipcMain.handle('project:delete', handleDeleteProject(ctx));
  ipcMain.handle('project:restore', handleRestoreProject(ctx));

  // Project queries
  ipcMain.handle('project:list', handleListProjects(ctx));
  ipcMain.handle('project:listBySd', handleListProjectsBySd(ctx));

  // State configuration
  ipcMain.handle('project:getStates', handleGetStates(ctx));
  ipcMain.handle('project:addState', handleAddState(ctx));
  ipcMain.handle('project:updateState', handleUpdateState(ctx));
  ipcMain.handle('project:removeState', handleRemoveState(ctx));
  ipcMain.handle('project:reorderStates', handleReorderStates(ctx));

  // Type configuration
  ipcMain.handle('project:getTypes', handleGetTypes(ctx));
  ipcMain.handle('project:addType', handleAddType(ctx));
  ipcMain.handle('project:updateType', handleUpdateType(ctx));
  ipcMain.handle('project:removeType', handleRemoveType(ctx));
  ipcMain.handle('project:reorderTypes', handleReorderTypes(ctx));

  // Board configuration
  ipcMain.handle('project:getBoards', handleGetBoards(ctx));
  ipcMain.handle('project:getBoard', handleGetBoard(ctx));
  ipcMain.handle('project:addBoard', handleAddBoard(ctx));
  ipcMain.handle('project:updateBoard', handleUpdateBoard(ctx));
  ipcMain.handle('project:deleteBoard', handleDeleteBoard(ctx));
}

/**
 * Unregister all project IPC handlers
 */
export function unregisterProjectHandlers(): void {
  ipcMain.removeHandler('project:create');
  ipcMain.removeHandler('project:get');
  ipcMain.removeHandler('project:getBySlug');
  ipcMain.removeHandler('project:update');
  ipcMain.removeHandler('project:delete');
  ipcMain.removeHandler('project:restore');
  ipcMain.removeHandler('project:list');
  ipcMain.removeHandler('project:listBySd');
  ipcMain.removeHandler('project:getStates');
  ipcMain.removeHandler('project:addState');
  ipcMain.removeHandler('project:updateState');
  ipcMain.removeHandler('project:removeState');
  ipcMain.removeHandler('project:reorderStates');
  ipcMain.removeHandler('project:getTypes');
  ipcMain.removeHandler('project:addType');
  ipcMain.removeHandler('project:updateType');
  ipcMain.removeHandler('project:removeType');
  ipcMain.removeHandler('project:reorderTypes');
  ipcMain.removeHandler('project:getBoards');
  ipcMain.removeHandler('project:getBoard');
  ipcMain.removeHandler('project:addBoard');
  ipcMain.removeHandler('project:updateBoard');
  ipcMain.removeHandler('project:deleteBoard');
}

// =============================================================================
// Project CRUD Handlers
// =============================================================================

function handleCreateProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: CreateProjectInput): Promise<ProjectCache> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);
    const boardRepo = getBoardRepo(ctx);

    const project = await projectRepo.createProject(input);

    // Auto-create default Kanban board based on project states
    try {
      const states = await projectRepo.getStates(project.id);

      // Create default state-based board with a column for each state
      const defaultBoard: KanbanBoardConfig = {
        id: crypto.randomUUID(),
        name: 'Main Board',
        boardType: 'state-based',
        columns: states.map((state: StateConfig, index: number) => ({
          id: crypto.randomUUID(),
          name: state.name,
          stateId: state.id,
          color: state.color,
          order: index,
        })),
      };

      // Cache the board in SQLite
      await boardRepo.upsertBoard(project.id, defaultBoard);
      await boardRepo.upsertColumns(project.id, defaultBoard.id, defaultBoard.columns);

      // Broadcast board creation event
      broadcastToAll('project:boardAdded', {
        projectId: project.id,
        board: defaultBoard,
      });
    } catch (error) {
      // Log error but don't fail project creation
      console.error('[project:create] Failed to create default board:', error);
    }

    broadcastToAll('project:created', {
      project,
      sdId: project.sdId,
    });

    return project;
  };
}

function handleGetProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<ProjectCache | null> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getProject(projectId);
  };
}

function handleGetProjectBySlug(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: UUID,
    slugPrefix: string
  ): Promise<ProjectCache | null> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getProjectBySlug(sdId, slugPrefix);
  };
}

function handleUpdateProject(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    updates: UpdateProjectInput
  ): Promise<ProjectCache> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const project = await projectRepo.updateProject(projectId, updates);

    broadcastToAll('project:updated', {
      project,
      sdId: project.sdId,
      updates,
    });

    return project;
  };
}

function handleDeleteProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<void> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project info before deletion for broadcast
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    await projectRepo.deleteProject(projectId);

    broadcastToAll('project:deleted', {
      projectId,
      sdId: project.sdId,
    });
  };
}

function handleRestoreProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<ProjectCache> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const project = await projectRepo.restoreProject(projectId);

    broadcastToAll('project:restored', {
      project,
      sdId: project.sdId,
    });

    return project;
  };
}

// =============================================================================
// Project Query Handlers
// =============================================================================

function handleListProjects(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, includeDeleted?: boolean): Promise<ProjectCache[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.listProjects(undefined, includeDeleted ?? false);
  };
}

function handleListProjectsBySd(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: UUID,
    includeDeleted?: boolean
  ): Promise<ProjectCache[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.listProjects(sdId, includeDeleted ?? false);
  };
}

// =============================================================================
// State Configuration Handlers
// =============================================================================

function handleGetStates(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<StateConfig[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getStates(projectId);
  };
}

function handleAddState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    state: Omit<StateConfig, 'order'>
  ): Promise<StateConfig> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const newState = await projectRepo.addState(projectId, state);

    broadcastToAll('project:stateAdded', {
      projectId,
      state: newState,
    });

    return newState;
  };
}

function handleUpdateState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    stateId: string,
    updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
  ): Promise<StateConfig> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const state = await projectRepo.updateState(projectId, stateId, updates);

    broadcastToAll('project:stateUpdated', {
      projectId,
      state,
      updates,
    });

    return state;
  };
}

function handleRemoveState(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID, stateId: string): Promise<void> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Note: removeState fails if tasks are using the state
    await projectRepo.removeState(projectId, stateId);

    broadcastToAll('project:stateRemoved', {
      projectId,
      stateId,
    });
  };
}

function handleReorderStates(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID, stateIds: string[]): Promise<void> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    await projectRepo.reorderStates(projectId, stateIds);

    broadcastToAll('project:statesReordered', {
      projectId,
      stateIds,
    });
  };
}

// =============================================================================
// Type Configuration Handlers
// =============================================================================

function handleGetTypes(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<TypeConfig[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getTypes(projectId);
  };
}

function handleAddType(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    type: Omit<TypeConfig, 'order'>
  ): Promise<TypeConfig> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const newType = await projectRepo.addType(projectId, type);

    broadcastToAll('project:typeAdded', {
      projectId,
      type: newType,
    });

    return newType;
  };
}

function handleUpdateType(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    typeId: string,
    updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>
  ): Promise<TypeConfig> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    const type = await projectRepo.updateType(projectId, typeId, updates);

    broadcastToAll('project:typeUpdated', {
      projectId,
      type,
      updates,
    });

    return type;
  };
}

function handleRemoveType(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID, typeId: string): Promise<void> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    await projectRepo.removeType(projectId, typeId);

    broadcastToAll('project:typeRemoved', {
      projectId,
      typeId,
    });
  };
}

function handleReorderTypes(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID, typeIds: string[]): Promise<void> => {
    const { broadcastToAll } = ctx;
    const projectRepo = getProjectRepo(ctx);

    await projectRepo.reorderTypes(projectId, typeIds);

    broadcastToAll('project:typesReordered', {
      projectId,
      typeIds,
    });
  };
}

// =============================================================================
// Board Configuration Handlers
// =============================================================================

function handleGetBoards(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID): Promise<KanbanBoardConfig[]> => {
    const boardRepo = getBoardRepo(ctx);
    return boardRepo.getBoards(projectId);
  };
}

function handleGetBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    boardId: string
  ): Promise<KanbanBoardConfig | null> => {
    const boardRepo = getBoardRepo(ctx);
    return boardRepo.getBoard(projectId, boardId);
  };
}

function handleAddBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    board: KanbanBoardConfig
  ): Promise<void> => {
    const { broadcastToAll } = ctx;
    const boardRepo = getBoardRepo(ctx);

    // Get next sort order
    const existingBoards = await boardRepo.getBoards(projectId);
    const sortOrder = existingBoards.length;

    await boardRepo.upsertBoard(projectId, board, sortOrder);

    broadcastToAll('project:boardAdded', {
      projectId,
      board,
    });
  };
}

function handleUpdateBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id'>>
  ): Promise<KanbanBoardConfig> => {
    const { broadcastToAll } = ctx;
    const boardRepo = getBoardRepo(ctx);

    // Get current board
    const currentBoard = await boardRepo.getBoard(projectId, boardId);
    if (!currentBoard) {
      throw new Error(`Board not found: ${boardId}`);
    }

    // Merge updates
    const updatedBoard: KanbanBoardConfig = {
      ...currentBoard,
      ...updates,
      id: boardId, // Ensure ID is preserved
    };

    await boardRepo.upsertBoard(projectId, updatedBoard);

    broadcastToAll('project:boardUpdated', {
      projectId,
      board: updatedBoard,
      updates,
    });

    return updatedBoard;
  };
}

function handleDeleteBoard(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: UUID, boardId: string): Promise<void> => {
    const { broadcastToAll } = ctx;
    const boardRepo = getBoardRepo(ctx);

    await boardRepo.deleteBoard(projectId, boardId);

    broadcastToAll('project:boardDeleted', {
      projectId,
      boardId,
    });
  };
}
