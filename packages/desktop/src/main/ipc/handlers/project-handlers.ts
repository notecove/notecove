/**
 * Project IPC Handlers
 *
 * Handles all project-related IPC operations including CRUD,
 * state configuration, and type configuration.
 */

import { ipcMain, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import type { HandlerContext } from './types';
import type {
  EntityId,
  CreateProjectInput,
  UpdateProjectInput,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
} from '@notecove/shared';
import { generateBase32Id } from '@notecove/shared';
import type { ProjectCache } from '../../database/project-repository';
import type { SqliteDatabase } from '../../database';
import { permanentlyDeleteTask } from './task-handlers';
import { emitLocalEvent } from '../../events/emit-local-event';
import { isHeadlessTestRun } from '../../headless';
import { addTabbedWindowWhenShown } from '../../tab-grouping';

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
  ipcMain.handle('project:purge', handlePurgeProject(ctx));

  // Project queries
  ipcMain.handle('project:list', handleListProjects(ctx));
  ipcMain.handle('project:listBySd', handleListProjectsBySd(ctx));
  ipcMain.handle('project:reorder', handleReorderProjects(ctx));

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

  // Field visibility configuration
  ipcMain.handle('project:getFieldVisibility', handleGetFieldVisibility(ctx));
  ipcMain.handle('project:setFieldVisibility', handleSetFieldVisibility(ctx));

  // Project window management
  ipcMain.handle('project:openWindow', handleOpenProjectWindow(ctx));
  ipcMain.handle('project:openWindowWithTask', handleOpenProjectWindowWithTask(ctx));
  ipcMain.handle('project:closeWindow', handleCloseProjectWindow(ctx));
  ipcMain.handle('project:getViewMode', handleGetViewMode(ctx));
  ipcMain.handle('project:setViewMode', handleSetViewMode(ctx));
  ipcMain.handle('project:getSelectedBoardId', handleGetSelectedBoardId(ctx));
  ipcMain.handle('project:setSelectedBoardId', handleSetSelectedBoardId(ctx));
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
  ipcMain.removeHandler('project:purge');
  ipcMain.removeHandler('project:list');
  ipcMain.removeHandler('project:listBySd');
  ipcMain.removeHandler('project:reorder');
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
  ipcMain.removeHandler('project:getFieldVisibility');
  ipcMain.removeHandler('project:setFieldVisibility');
  ipcMain.removeHandler('project:openWindow');
  ipcMain.removeHandler('project:openWindowWithTask');
  ipcMain.removeHandler('project:closeWindow');
  ipcMain.removeHandler('project:getViewMode');
  ipcMain.removeHandler('project:setViewMode');
  ipcMain.removeHandler('project:getSelectedBoardId');
  ipcMain.removeHandler('project:setSelectedBoardId');
}

// =============================================================================
// Project CRUD Handlers
// =============================================================================

function handleCreateProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: CreateProjectInput): Promise<ProjectCache> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Validate slug uniqueness in SQLite cache (case-insensitive)
    const slugAvailable = await projectRepo.isSlugPrefixAvailable(input.sdId, input.slugPrefix);
    if (!slugAvailable) {
      throw new Error(`Slug prefix "${input.slugPrefix}" is already in use`);
    }

    // Load ProjectsDoc for the SD (CRDT source of truth)
    const projectsDoc = await crdtManager.loadProjectsDoc(input.sdId);

    // Also check CRDT for slug conflicts (cache may be stale)
    const existingProjects = projectsDoc.extractAllProjects();
    const crdtConflict = existingProjects.some(
      (p) =>
        !p.deleted && !p.purged && p.slugPrefix.toLowerCase() === input.slugPrefix.toLowerCase()
    );
    if (crdtConflict) {
      throw new Error(`Slug prefix "${input.slugPrefix}" is already in use`);
    }

    // Create project in CRDT
    const project = projectsDoc.createProject(input);

    // Sync to SQLite cache immediately (before reading)
    await crdtManager.syncProjectsToCache(input.sdId);

    // Auto-create default Kanban board based on project states
    const states = projectsDoc.extractStates(project.id);

    if (states.length > 0) {
      const defaultBoard: KanbanBoardConfig = {
        id: generateBase32Id(),
        name: 'Main Board',
        boardType: 'state-based',
        columns: states.map((state: StateConfig, index: number) => ({
          id: generateBase32Id(),
          name: state.name,
          stateId: state.id,
          color: state.color,
          order: index,
        })),
      };

      // Add board to CRDT
      projectsDoc.addBoard(project.id, defaultBoard);

      // Sync to SQLite cache (board was added to CRDT)
      await crdtManager.syncProjectsToCache(input.sdId);

      // Broadcast board creation event
      broadcastToAll('project:boardAdded', {
        projectId: project.id,
        board: defaultBoard,
      });
    }

    broadcastToAll('project.created', {
      project,
      sdId: project.sdId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.created',
      { type: 'project', id: project.id, slug: project.slugPrefix },
      { sdId: project.sdId, name: project.name }
    );

    // Return cached data from SQLite (CRDT auto-syncs to cache)
    const cachedProject = await projectRepo.getProject(project.id);
    if (!cachedProject) {
      // Most likely cause: another project already holds this slug_prefix in SQLite
      // (CRDT/cache desync — the pre-check passed but sync hit a UNIQUE constraint)
      const slugConflict = !(await projectRepo.isSlugPrefixAvailable(input.sdId, input.slugPrefix));
      if (slugConflict) {
        throw new Error(`Slug prefix "${input.slugPrefix}" is already in use`);
      }
      throw new Error(
        `Project was created but could not be verified. Please check your project list.`
      );
    }
    return cachedProject;
  };
}

function handleGetProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<ProjectCache | null> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getProject(projectId);
  };
}

function handleGetProjectBySlug(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: EntityId,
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
    projectId: EntityId,
    updates: UpdateProjectInput
  ): Promise<ProjectCache> => {
    const { broadcastToAll, crdtManager, projectWindowManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const currentProject = await projectRepo.getProject(projectId);
    if (!currentProject) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(currentProject.sdId);

    // Update in CRDT and sync to SQLite cache
    projectsDoc.updateProject(projectId, updates);
    await crdtManager.syncProjectsToCache(currentProject.sdId);

    // Read from cache
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Failed to update project: ${projectId}`);
    }

    // If project name changed and window is open, update window title
    if (updates.name && projectWindowManager && projectWindowManager.hasProjectWindow(projectId)) {
      projectWindowManager.updateProjectWindowTitle(projectId, updates.name);
    }

    broadcastToAll('project.modified', {
      project,
      sdId: project.sdId,
      updates,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.modified',
      { type: 'project', id: project.id, slug: project.slugPrefix },
      { sdId: project.sdId, updates }
    );

    return project;
  };
}

function handleDeleteProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<void> => {
    const { broadcastToAll, crdtManager, projectWindowManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project info before deletion for broadcast
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Close any open project window before deleting
    if (projectWindowManager && projectWindowManager.hasProjectWindow(projectId)) {
      const window = projectWindowManager.getProjectWindow(projectId);
      if (window && !window.isDestroyed()) {
        window.close();
      }
      projectWindowManager.closeProjectWindow(projectId);
      console.log(`[ProjectHandler] Closed project window for deleted project: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Delete in CRDT and sync to SQLite cache
    projectsDoc.deleteProject(projectId);
    await crdtManager.syncProjectsToCache(project.sdId);

    broadcastToAll('project.deleted', {
      projectId,
      sdId: project.sdId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.deleted',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId }
    );
  };
}

function handleRestoreProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<ProjectCache> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD (it's deleted but still in SQLite cache)
    const currentProject = await projectRepo.getProject(projectId);
    if (!currentProject) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(currentProject.sdId);

    // Restore in CRDT and sync to SQLite cache
    projectsDoc.restoreProject(projectId);
    await crdtManager.syncProjectsToCache(currentProject.sdId);

    // Read from cache
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Failed to restore project: ${projectId}`);
    }

    broadcastToAll('project:restored', {
      project,
      sdId: project.sdId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.restored',
      { type: 'project', id: project.id, slug: project.slugPrefix },
      { sdId: project.sdId }
    );

    return project;
  };
}

/**
 * Purge a project — permanently delete all tasks and hard-delete the project from SQLite.
 * The project must be archived (deleted=true) first.
 * Sets purged=true in CRDT for cross-instance sync.
 */
function handlePurgeProject(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<number> => {
    const { broadcastToAll, crdtManager, projectWindowManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project info
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    if (!project.deleted) {
      throw new Error('Project must be archived before it can be purged');
    }

    if (project.purged) {
      throw new Error('Project has already been purged');
    }

    // Close any open project window
    if (projectWindowManager && projectWindowManager.hasProjectWindow(projectId)) {
      const window = projectWindowManager.getProjectWindow(projectId);
      if (window && !window.isDestroyed()) {
        window.close();
      }
      projectWindowManager.closeProjectWindow(projectId);
      console.log(`[PurgeProject] Closed project window for purged project: ${projectId}`);
    }

    // Enumerate all tasks for this project
    const taskIds = await projectRepo.getTaskIdsForProject(projectId);
    console.log(
      `[PurgeProject] Found ${taskIds.length} tasks to permanently delete for project ${projectId}`
    );

    let deletedCount = 0;

    // Permanently delete each task (tombstone + file deletion + DB hard delete)
    for (const taskId of taskIds) {
      try {
        await permanentlyDeleteTask(ctx, taskId, true); // skipDeletedCheck=true
        deletedCount++;
      } catch (err) {
        ctx.logger.error(
          `[PurgeProject] Failed to permanently delete task ${taskId}`,
          err instanceof Error ? err : undefined
        );
        // Continue with other tasks even if one fails
      }
    }

    console.log(`[PurgeProject] Permanently deleted ${deletedCount}/${taskIds.length} tasks`);

    // Set purged=true in CRDT (for cross-instance sync) and sync
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);
    projectsDoc.purgeProject(projectId);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Hard-delete project from SQLite (frees slug for reuse)
    await projectRepo.hardDeleteProject(projectId);

    broadcastToAll('project:purged', {
      projectId,
      sdId: project.sdId,
      deletedTaskCount: deletedCount,
    });

    return deletedCount;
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
    sdId: EntityId,
    includeDeleted?: boolean
  ): Promise<ProjectCache[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.listProjects(sdId, includeDeleted ?? false);
  };
}

function handleReorderProjects(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: EntityId,
    projectIds: string[]
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(sdId);

    // Capture state vector before mutation so we can write only the incremental update.
    const stateVectorBefore = Y.encodeStateVector(projectsDoc.doc);
    projectsDoc.reorderProjects(projectIds);
    // Await the write so the order survives a crash/restart (update-listener is fire-and-forget).
    await crdtManager.persistProjectsToDisk(sdId, stateVectorBefore);
    await crdtManager.syncProjectsToCache(sdId);

    broadcastToAll('project:reordered', {
      sdId,
      projectIds,
    });
  };
}

// =============================================================================
// State Configuration Handlers
// =============================================================================

function handleGetStates(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<StateConfig[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getStates(projectId);
  };
}

function handleAddState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    state: Omit<StateConfig, 'order'>
  ): Promise<StateConfig> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Add state to CRDT and sync to SQLite cache
    projectsDoc.addState(projectId, state as StateConfig);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read from cache
    const states = await projectRepo.getStates(projectId);
    const newState = states.find((s) => s.id === state.id);
    if (!newState) {
      throw new Error(`Failed to add state: ${state.id}`);
    }

    broadcastToAll('project:stateAdded', {
      projectId,
      state: newState,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.state_added',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, stateId: newState.id, name: newState.name }
    );

    return newState;
  };
}

function handleUpdateState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    stateId: string,
    updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
  ): Promise<StateConfig> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Update state in CRDT and sync to SQLite cache
    projectsDoc.updateState(projectId, stateId, updates);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read from cache
    const states = await projectRepo.getStates(projectId);
    const state = states.find((s) => s.id === stateId);
    if (!state) {
      throw new Error(`State not found: ${stateId}`);
    }

    broadcastToAll('project:stateUpdated', {
      projectId,
      state,
      updates,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.state_updated',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, stateId, updates }
    );

    return state;
  };
}

function handleRemoveState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    stateId: string
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Remove state from CRDT and sync to SQLite cache
    // Note: This will fail if tasks are using the state (CRDT validation)
    projectsDoc.removeState(projectId, stateId);
    await crdtManager.syncProjectsToCache(project.sdId);

    broadcastToAll('project:stateRemoved', {
      projectId,
      stateId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.state_removed',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, stateId }
    );
  };
}

function handleReorderStates(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    stateIds: string[]
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Reorder states in CRDT and sync to SQLite cache
    const states = projectsDoc.extractStates(projectId);
    for (let i = 0; i < stateIds.length; i++) {
      const stateId = stateIds[i];
      if (!stateId) continue;
      const state = states.find((s) => s.id === stateId);
      if (state) {
        projectsDoc.updateState(projectId, stateId, { ...state, order: i });
      }
    }
    await crdtManager.syncProjectsToCache(project.sdId);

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
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<TypeConfig[]> => {
    // Get project repo from context
    const projectRepo = getProjectRepo(ctx);

    return projectRepo.getTypes(projectId);
  };
}

function handleAddType(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    type: Omit<TypeConfig, 'order'>
  ): Promise<TypeConfig> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Add type to CRDT and sync to SQLite cache
    projectsDoc.addType(projectId, type as TypeConfig);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read from cache
    const types = await projectRepo.getTypes(projectId);
    const newType = types.find((t) => t.id === type.id);
    if (!newType) {
      throw new Error(`Failed to add type: ${type.id}`);
    }

    broadcastToAll('project:typeAdded', {
      projectId,
      type: newType,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.type_added',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, typeId: newType.id, name: newType.name }
    );

    return newType;
  };
}

function handleUpdateType(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    typeId: string,
    updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>
  ): Promise<TypeConfig> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Update type in CRDT and sync to SQLite cache
    projectsDoc.updateType(projectId, typeId, updates);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read from cache
    const types = await projectRepo.getTypes(projectId);
    const type = types.find((t) => t.id === typeId);
    if (!type) {
      throw new Error(`Type not found: ${typeId}`);
    }

    broadcastToAll('project:typeUpdated', {
      projectId,
      type,
      updates,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.type_updated',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, typeId, updates }
    );

    return type;
  };
}

function handleRemoveType(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId, typeId: string): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Remove type from CRDT and sync to SQLite cache
    projectsDoc.removeType(projectId, typeId);
    await crdtManager.syncProjectsToCache(project.sdId);

    broadcastToAll('project:typeRemoved', {
      projectId,
      typeId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.type_removed',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, typeId }
    );
  };
}

function handleReorderTypes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    typeIds: string[]
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Reorder types in CRDT and sync to SQLite cache
    const types = projectsDoc.extractTypes(projectId);
    for (let i = 0; i < typeIds.length; i++) {
      const typeId = typeIds[i];
      if (!typeId) continue;
      const type = types.find((t) => t.id === typeId);
      if (type) {
        projectsDoc.updateType(projectId, typeId, { ...type, order: i });
      }
    }
    await crdtManager.syncProjectsToCache(project.sdId);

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
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<KanbanBoardConfig[]> => {
    const boardRepo = getBoardRepo(ctx);
    return boardRepo.getBoards(projectId);
  };
}

function handleGetBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    boardId: string
  ): Promise<KanbanBoardConfig | null> => {
    const boardRepo = getBoardRepo(ctx);
    return boardRepo.getBoard(projectId, boardId);
  };
}

function handleAddBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    board: KanbanBoardConfig
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Add board to CRDT and sync to SQLite cache
    projectsDoc.addBoard(projectId, board);
    await crdtManager.syncProjectsToCache(project.sdId);

    broadcastToAll('project:boardAdded', {
      projectId,
      board,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.board_added',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, boardId: board.id, name: board.name }
    );
  };
}

function handleUpdateBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id'>>
  ): Promise<KanbanBoardConfig> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);
    const boardRepo = getBoardRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Update board metadata in CRDT (name, boardType — excludes columns)
    projectsDoc.updateBoard(projectId, boardId, updates);

    // Update columns if provided
    if (updates.columns) {
      const existingBoard = projectsDoc.extractBoards(projectId).find((b) => b.id === boardId);
      const existingColumns = existingBoard?.columns ?? [];
      const existingColumnIds = new Set(existingColumns.map((c) => c.id));
      const newColumnIds = new Set(updates.columns.map((c) => c.id));

      // Remove columns that no longer exist
      for (const col of existingColumns) {
        if (!newColumnIds.has(col.id)) {
          projectsDoc.removeColumn(projectId, boardId, col.id);
        }
      }

      // Add new columns and update existing ones
      for (const col of updates.columns) {
        if (existingColumnIds.has(col.id)) {
          projectsDoc.updateColumn(projectId, boardId, col.id, {
            name: col.name,
            order: col.order,
            ...(col.stateId !== undefined && { stateId: col.stateId }),
            ...(col.filter !== undefined && { filter: col.filter }),
            ...(col.color !== undefined && { color: col.color }),
            // '' clears the sort (the doc cannot unset a key through an undefined value)
            ...(col.sort !== undefined && { sort: col.sort }),
          });
        } else {
          projectsDoc.addColumn(projectId, boardId, col);
        }
      }
    }

    // Sync to SQLite cache immediately (CRDT → SQLite sync is async, so we must wait for it)
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read from cache
    const updatedBoard = await boardRepo.getBoard(projectId, boardId);
    if (!updatedBoard) {
      throw new Error(`Board not found after update: ${boardId}`);
    }

    broadcastToAll('project:boardUpdated', {
      projectId,
      board: updatedBoard,
      updates,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.board_updated',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, boardId, updates }
    );

    return updatedBoard;
  };
}

function handleDeleteBoard(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    boardId: string
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Remove board from CRDT and sync to SQLite cache
    projectsDoc.removeBoard(projectId, boardId);
    await crdtManager.syncProjectsToCache(project.sdId);

    broadcastToAll('project:boardDeleted', {
      projectId,
      boardId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'project.board_deleted',
      { type: 'project', id: projectId, slug: project.slugPrefix },
      { sdId: project.sdId, boardId }
    );
  };
}

// =============================================================================
// Field Visibility Configuration Handlers
// =============================================================================

function handleGetFieldVisibility(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId
  ): Promise<Required<TaskFieldVisibilityConfig>> => {
    const projectRepo = getProjectRepo(ctx);

    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    return project.fieldVisibility;
  };
}

function handleSetFieldVisibility(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    field: keyof TaskFieldVisibilityConfig,
    visible: boolean
  ): Promise<Required<TaskFieldVisibilityConfig>> => {
    const { broadcastToAll, crdtManager } = ctx;
    const projectRepo = getProjectRepo(ctx);

    // Get project to find its SD
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Load ProjectsDoc for the SD
    const projectsDoc = await crdtManager.loadProjectsDoc(project.sdId);

    // Update field visibility in CRDT and sync to SQLite cache
    projectsDoc.setFieldVisibility(projectId, field, visible);
    await crdtManager.syncProjectsToCache(project.sdId);

    // Read updated config from cache
    const updatedProject = await projectRepo.getProject(projectId);
    if (!updatedProject) {
      throw new Error(`Failed to read project after field visibility update: ${projectId}`);
    }

    broadcastToAll('project:fieldVisibilityChanged', {
      projectId,
      fieldVisibility: updatedProject.fieldVisibility,
    });

    return updatedProject.fieldVisibility;
  };
}

// =============================================================================
// Project Window Management Handlers
// =============================================================================

// Serializes "open or focus the window for this project" so that two
// concurrent IPC calls for the same projectId can't both pass the
// getProjectWindow() check, race through project lookup + createWindow, and
// end up creating two windows (the second one never registered with
// ProjectWindowManager, and thus leaked). A second call waits for the first
// to fully finish (including registration) before re-checking, so it sees
// the now-registered window and focuses it instead of creating a duplicate.
const projectWindowOpenLocks = new Map<EntityId, Promise<unknown>>();

async function withProjectWindowOpenLock<T>(projectId: EntityId, fn: () => Promise<T>): Promise<T> {
  const inFlight = projectWindowOpenLocks.get(projectId);
  if (inFlight) await inFlight.catch(() => {});

  const task = fn();
  projectWindowOpenLocks.set(projectId, task);
  try {
    return await task;
  } finally {
    if (projectWindowOpenLocks.get(projectId) === task) {
      projectWindowOpenLocks.delete(projectId);
    }
  }
}

function handleOpenProjectWindow(ctx: HandlerContext) {
  return async (event: IpcMainInvokeEvent, projectId: EntityId): Promise<void> => {
    const { projectWindowManager, createWindow } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    await withProjectWindowOpenLock(projectId, async () => {
      // Check if window already exists
      const existingWindow = projectWindowManager.getProjectWindow(projectId);
      if (existingWindow) {
        // Focus existing window (brings the tab to front if it's a tab)
        if (!isHeadlessTestRun()) existingWindow.focus();
        return;
      }

      // Get project details for window title
      const projectRepo = getProjectRepo(ctx);
      const project = await projectRepo.getProject(projectId);
      if (!project) {
        throw new Error(`Project not found: ${projectId}`);
      }

      // Create new project window
      const projectWin = createWindow({
        projectWindow: projectId,
        projectName: project.name,
      });

      // Register with ProjectWindowManager
      projectWindowManager.openProjectWindow(projectId, projectWin);

      // On macOS, group the new project window as a native tab of the sender window
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow) {
        await addTabbedWindowWhenShown(senderWindow, projectWin);
      }

      // Notify all windows that a project window was opened
      ctx.broadcastToAll('project:windowOpened', { projectId });
    });
  };
}

/**
 * Find or create a project's window and focus it on a specific task, without
 * requiring an IPC `event` (so it can also be called from main-process code with
 * no renderer sender, e.g. notification-click navigation).
 */
export async function openOrFocusProjectWindowForTask(
  ctx: HandlerContext,
  projectId: EntityId,
  taskId: EntityId
): Promise<{ window: BrowserWindow; isNewWindow: boolean }> {
  const { projectWindowManager, createWindow } = ctx;

  if (!projectWindowManager) {
    throw new Error('ProjectWindowManager not available');
  }

  const result = await withProjectWindowOpenLock(projectId, async () => {
    const existingWindow = projectWindowManager.getProjectWindow(projectId);
    if (existingWindow) {
      // Focus existing window
      if (!isHeadlessTestRun()) existingWindow.focus();
      return { window: existingWindow, isNewWindow: false };
    }

    // Get project details for window title
    const projectRepo = getProjectRepo(ctx);
    const project = await projectRepo.getProject(projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }

    // Create new project window, passing taskId so the renderer can select
    // it on first mount via `window:configure`.
    const newWindow = createWindow({
      projectWindow: projectId,
      projectName: project.name,
      taskId,
    });

    // Register with ProjectWindowManager
    projectWindowManager.openProjectWindow(projectId, newWindow);

    // Notify all windows that a project window was opened
    ctx.broadcastToAll('project:windowOpened', { projectId });

    return { window: newWindow, isNewWindow: true };
  });

  // Send task selection event to already-open project windows. A brand-new
  // window already received taskId directly via the `taskId` param passed to
  // createWindow above (consumed on first mount through window:configure), so
  // no IPC send is needed here for that case.
  if (!result.isNewWindow && !result.window.isDestroyed()) {
    result.window.webContents.send('project:selectTask', { projectId, taskId });
  }

  return result;
}

/**
 * Open a project window and select a specific task
 */
function handleOpenProjectWindowWithTask(ctx: HandlerContext) {
  return async (
    event: IpcMainInvokeEvent,
    projectId: EntityId,
    taskId: EntityId
  ): Promise<void> => {
    const { window, isNewWindow } = await openOrFocusProjectWindowForTask(ctx, projectId, taskId);

    // On macOS, group a brand-new project window as a native tab of the sender window
    if (isNewWindow) {
      const senderWindow = BrowserWindow.fromWebContents(event.sender);
      if (senderWindow) {
        await addTabbedWindowWhenShown(senderWindow, window);
      }
    }
  };
}

function handleCloseProjectWindow(ctx: HandlerContext) {
  return (_event: IpcMainInvokeEvent, projectId: EntityId): void => {
    const { projectWindowManager } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    const window = projectWindowManager.getProjectWindow(projectId);
    if (window && !window.isDestroyed()) {
      window.close();
    }

    // Cleanup is handled automatically by ProjectWindowManager's close handler
    // Notify all windows that a project window was closed
    ctx.broadcastToAll('project:windowClosed', { projectId });
  };
}

function handleGetViewMode(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<'kanban' | 'list'> => {
    const { projectWindowManager } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    return await projectWindowManager.getViewMode(projectId);
  };
}

function handleSetViewMode(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    viewMode: 'kanban' | 'list'
  ): Promise<void> => {
    const { projectWindowManager } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    await projectWindowManager.setViewMode(projectId, viewMode);

    // Notify all windows of view mode change
    ctx.broadcastToAll('project:viewModeChanged', { projectId, viewMode });
  };
}

function handleGetSelectedBoardId(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, projectId: EntityId): Promise<EntityId | undefined> => {
    const { projectWindowManager } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    return await projectWindowManager.getSelectedBoardId(projectId);
  };
}

function handleSetSelectedBoardId(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: EntityId,
    boardId: EntityId
  ): Promise<void> => {
    const { projectWindowManager } = ctx;

    if (!projectWindowManager) {
      throw new Error('ProjectWindowManager not available');
    }

    const board = await getBoardRepo(ctx).getBoard(projectId, boardId);
    if (!board) {
      throw new Error(`Board not found: ${boardId}`);
    }

    await projectWindowManager.setSelectedBoardId(projectId, boardId);

    // Notify all windows of selected board change
    ctx.broadcastToAll('project:selectedBoardChanged', { projectId, boardId });
  };
}
