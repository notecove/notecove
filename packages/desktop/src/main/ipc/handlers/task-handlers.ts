/**
 * Task IPC Handlers
 *
 * Handles all task-related IPC operations including CRUD, state management,
 * and relationship management.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import type { HandlerContext } from './types';
import type { UUID, CreateTaskInput, UpdateTaskInput, TaskPriority } from '@notecove/shared';
import { SyncDirectoryStructure } from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter.js';
import type { TaskCache, TaskFilter } from '../../database/task-repository';
import type { SqliteDatabase } from '../../database';

// Helper to get task repository from database
function getTaskRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getTaskRepository();
}

// Helper to get task board position repository from database
function getTaskBoardPositionRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getTaskBoardPositionRepository();
}

/**
 * Register all task IPC handlers
 */
export function registerTaskHandlers(ctx: HandlerContext): void {
  // Task CRUD
  ipcMain.handle('task:create', handleCreateTask(ctx));
  ipcMain.handle('task:get', handleGetTask(ctx));
  ipcMain.handle('task:getBySlug', handleGetTaskBySlug(ctx));
  ipcMain.handle('task:update', handleUpdateTask(ctx));
  ipcMain.handle('task:delete', handleDeleteTask(ctx));

  // Task queries
  ipcMain.handle('task:list', handleListTasks(ctx));
  ipcMain.handle('task:listByProject', handleListTasksByProject(ctx));
  ipcMain.handle('task:search', handleSearchTasks(ctx));
  ipcMain.handle('task:ready', handleGetReadyTasks(ctx));
  ipcMain.handle('task:children', handleGetChildTasks(ctx));
  ipcMain.handle('task:parent', handleGetParentTask(ctx));

  // Task state management
  ipcMain.handle('task:updateState', handleUpdateTaskState(ctx));
  ipcMain.handle('task:updatePriority', handleUpdateTaskPriority(ctx));

  // Task relationships
  ipcMain.handle('task:addBlocker', handleAddBlocker(ctx));
  ipcMain.handle('task:removeBlocker', handleRemoveBlocker(ctx));
  ipcMain.handle('task:getBlockers', handleGetBlockers(ctx));
  ipcMain.handle('task:getBlockedBy', handleGetBlockedBy(ctx));
  ipcMain.handle('task:addDiscoveredFrom', handleAddDiscoveredFrom(ctx));
  ipcMain.handle('task:removeDiscoveredFrom', handleRemoveDiscoveredFrom(ctx));
  ipcMain.handle('task:getDiscoveredFrom', handleGetDiscoveredFrom(ctx));

  // Board positions (for custom Kanban boards)
  ipcMain.handle('task:setBoardPosition', handleSetBoardPosition(ctx));
  ipcMain.handle('task:removeBoardPosition', handleRemoveBoardPosition(ctx));
  ipcMain.handle('task:getBoardPositions', handleGetBoardPositions(ctx));
}

/**
 * Unregister all task IPC handlers
 */
export function unregisterTaskHandlers(): void {
  ipcMain.removeHandler('task:create');
  ipcMain.removeHandler('task:get');
  ipcMain.removeHandler('task:getBySlug');
  ipcMain.removeHandler('task:update');
  ipcMain.removeHandler('task:delete');
  ipcMain.removeHandler('task:list');
  ipcMain.removeHandler('task:listByProject');
  ipcMain.removeHandler('task:search');
  ipcMain.removeHandler('task:ready');
  ipcMain.removeHandler('task:children');
  ipcMain.removeHandler('task:parent');
  ipcMain.removeHandler('task:updateState');
  ipcMain.removeHandler('task:updatePriority');
  ipcMain.removeHandler('task:addBlocker');
  ipcMain.removeHandler('task:removeBlocker');
  ipcMain.removeHandler('task:getBlockers');
  ipcMain.removeHandler('task:getBlockedBy');
  ipcMain.removeHandler('task:addDiscoveredFrom');
  ipcMain.removeHandler('task:removeDiscoveredFrom');
  ipcMain.removeHandler('task:getDiscoveredFrom');
  ipcMain.removeHandler('task:setBoardPosition');
  ipcMain.removeHandler('task:removeBoardPosition');
  ipcMain.removeHandler('task:getBoardPositions');
}

// =============================================================================
// Task CRUD Handlers
// =============================================================================

function handleCreateTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: CreateTaskInput): Promise<TaskCache> => {
    const { broadcastToAll, crdtManager } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Create task records in database
    const task = await taskRepo.createTask(input);

    // Create all task subdirectories upfront to prevent iCloud sync conflicts
    const sd = await ctx.database.getStorageDir(task.sdId);
    if (sd) {
      const fsAdapter = new NodeFileSystemAdapter();
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
      });
      await sdStructure.initializeTask(task.id);
    }

    // Load the note through CRDT manager to initialize CRDT
    // Tasks share the same note ID for their content storage
    // Pass isTask=true to ensure correct storage path
    await crdtManager.loadNote(task.id, task.sdId, true);

    const noteDoc = crdtManager.getNoteDoc(task.id);
    const doc = crdtManager.getDocument(task.id);
    if (noteDoc && doc) {
      noteDoc.initializeNote({
        id: task.id,
        created: task.created,
        modified: task.modified,
        sdId: task.sdId,
        folderId: task.folderId,
        deleted: false,
        pinned: false,
        // Task fields
        isTask: true,
        projectId: task.projectId,
        stateId: task.stateId,
        priority: task.priority,
        typeId: task.typeId,
        color: task.color,
        parentTaskId: task.parentTaskId,
        boardPositions: null,
      });

      // Add the task title to the CRDT content so it can be extracted later
      // Tasks don't have a UI editor, so we set the title programmatically
      // CRITICAL: Wrap in transaction to ensure proper Y.js parent references
      doc.transact(() => {
        const content = doc.getXmlFragment('content');
        if (content.length > 0 && task.title) {
          const firstElement = content.get(0);
          if (firstElement instanceof Y.XmlElement) {
            const textNode = new Y.XmlText();
            textNode.insert(0, task.title);
            firstElement.insert(0, [textNode]);
          }
        }
      });
    } else {
      console.error(`[Task] Failed to get NoteDoc/Document for ${task.id} after loading`);
    }

    // Unload the note since we're done initializing
    await crdtManager.unloadNote(task.id);

    broadcastToAll('task:created', {
      task,
      projectId: task.projectId,
      folderId: task.folderId,
    });

    // If this task has a parent, broadcast update for parent (childCount changed)
    if (task.parentTaskId) {
      const parentTask = await taskRepo.getTask(task.parentTaskId);
      if (parentTask) {
        broadcastToAll('task:updated', { task: parentTask });
      }
    }

    return task;
  };
}

function handleGetTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<TaskCache | null> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getTask(taskId);
  };
}

function handleGetTaskBySlug(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectSlugPrefix: string,
    partialId: string
  ): Promise<{ task: TaskCache; exactMatch: boolean } | null> => {
    const taskRepo = getTaskRepo(ctx);

    const result = await taskRepo.getTaskBySlug(projectSlugPrefix, partialId);

    const firstMatch = result.matches[0];
    if (result.type === 'not_found' || !firstMatch) {
      return null;
    }

    const task = await taskRepo.getTask(firstMatch.taskId);
    if (!task) return null;

    return {
      task,
      exactMatch: result.type === 'exact',
    };
  };
}

function handleUpdateTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: UUID,
    updates: UpdateTaskInput
  ): Promise<TaskCache> => {
    const { crdtManager, broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.updateTask(taskId, updates);

    // Update CRDT document to propagate changes to other instances
    try {
      await crdtManager.loadNote(taskId, task.sdId, true);
      const noteDoc = crdtManager.getNoteDoc(taskId);
      const doc = crdtManager.getDocument(taskId);

      if (noteDoc && doc) {
        // Update metadata fields in CRDT
        noteDoc.updateMetadata({
          modified: task.modified,
          ...(updates.stateId !== undefined && { stateId: updates.stateId }),
          ...(updates.priority !== undefined && { priority: updates.priority }),
          ...(updates.typeId !== undefined && { typeId: updates.typeId }),
          ...(updates.color !== undefined && { color: updates.color }),
          ...(updates.parentTaskId !== undefined && { parentTaskId: updates.parentTaskId }),
          ...(updates.folderId !== undefined && { folderId: updates.folderId }),
        });

        // Update title in ProseMirror content
        if (updates.title !== undefined) {
          doc.transact(() => {
            const content = doc.getXmlFragment('content');
            if (content.length > 0) {
              const firstElement = content.get(0);
              if (firstElement instanceof Y.XmlElement) {
                // Clear existing content in first paragraph
                while (firstElement.length > 0) {
                  firstElement.delete(0, 1);
                }
                // Insert new title text
                const textNode = new Y.XmlText();
                textNode.insert(0, updates.title!);
                firstElement.insert(0, [textNode]);
              }
            }
          });
        }
      }

      await crdtManager.unloadNote(taskId);
    } catch (error) {
      console.error(`[Task] Failed to update CRDT for task ${taskId}:`, error);
      // Continue with broadcast even if CRDT update fails
    }

    broadcastToAll('task:updated', {
      task,
      projectId: task.projectId,
      updates,
    });

    return task;
  };
}

function handleDeleteTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<void> => {
    const { crdtManager, broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Get task info before deletion for broadcast
    const task = await taskRepo.getTask(taskId);
    if (!task) {
      throw new Error(`Task not found: ${taskId}`);
    }

    const parentTaskId = task.parentTaskId;

    // Update CRDT document to propagate deletion to other instances
    // (mirrors handleDeleteNote which calls noteDoc.markDeleted())
    try {
      await crdtManager.loadNote(taskId, task.sdId, true);
      const noteDoc = crdtManager.getNoteDoc(taskId);
      if (noteDoc) {
        noteDoc.markDeleted();
      }
      await crdtManager.unloadNote(taskId);
    } catch (error) {
      console.error(`[Task] Failed to update CRDT for task deletion ${taskId}:`, error);
      // Continue with local deletion even if CRDT update fails
    }

    await taskRepo.deleteTask(taskId);

    broadcastToAll('task:deleted', {
      taskId,
      projectId: task.projectId,
      folderId: task.folderId,
    });

    // If this task had a parent, broadcast update for parent (childCount changed)
    if (parentTaskId) {
      const parentTask = await taskRepo.getTask(parentTaskId);
      if (parentTask) {
        broadcastToAll('task:updated', { task: parentTask });
      }
    }
  };
}

// =============================================================================
// Task Query Handlers
// =============================================================================

function handleListTasks(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, filter?: TaskFilter): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.listTasks(filter);
  };
}

function handleListTasksByProject(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    filter?: Omit<TaskFilter, 'projectId'>
  ): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.listTasks({ ...filter, projectId });
  };
}

function handleSearchTasks(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    query: string,
    filter?: TaskFilter
  ): Promise<TaskCache[]> => {
    const taskRepo = getTaskRepo(ctx);
    return taskRepo.searchTasks(query, filter);
  };
}

function handleGetReadyTasks(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, filter?: TaskFilter): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getReadyTasks(filter);
  };
}

function handleGetChildTasks(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, parentTaskId: UUID): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getChildTasks(parentTaskId);
  };
}

function handleGetParentTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<TaskCache | null> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getParentTask(taskId);
  };
}

// =============================================================================
// Task State Management Handlers
// =============================================================================

function handleUpdateTaskState(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, stateId: string): Promise<TaskCache> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.updateTaskState(taskId, stateId);

    broadcastToAll('task:stateChanged', {
      task,
      projectId: task.projectId,
      newStateId: stateId,
    });

    return task;
  };
}

function handleUpdateTaskPriority(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: UUID,
    priority: TaskPriority
  ): Promise<TaskCache> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.updateTask(taskId, { priority });

    broadcastToAll('task:priorityChanged', {
      task,
      projectId: task.projectId,
      newPriority: priority,
    });

    return task;
  };
}

// =============================================================================
// Task Relationship Handlers
// =============================================================================

function handleAddBlocker(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, blockerTaskId: UUID): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    await taskRepo.addBlockingTask(taskId, blockerTaskId);

    // Refresh task to get updated hasUncompletedBlockers
    const task = await taskRepo.getTask(taskId);

    broadcastToAll('task:blockerAdded', {
      taskId,
      blockerTaskId,
      task,
    });

    // Also broadcast task:updated so hooks that only listen to that event get the update
    if (task) {
      broadcastToAll('task:updated', { task });
    }
  };
}

function handleRemoveBlocker(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, blockerTaskId: UUID): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    await taskRepo.removeBlockingTask(taskId, blockerTaskId);

    // Refresh task to get updated hasUncompletedBlockers
    const task = await taskRepo.getTask(taskId);

    broadcastToAll('task:blockerRemoved', {
      taskId,
      blockerTaskId,
      task,
    });

    // Also broadcast task:updated so hooks that only listen to that event get the update
    if (task) {
      broadcastToAll('task:updated', { task });
    }
  };
}

function handleGetBlockers(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getBlockingTasks(taskId);
  };
}

function handleGetBlockedBy(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getBlockedByTasks(taskId);
  };
}

function handleAddDiscoveredFrom(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, sourceTaskId: UUID): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    await taskRepo.addDiscoveredFrom(taskId, sourceTaskId);

    broadcastToAll('task:discoveredFromAdded', {
      taskId,
      sourceTaskId,
    });
  };
}

function handleRemoveDiscoveredFrom(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, sourceTaskId: UUID): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    await taskRepo.removeDiscoveredFrom(taskId, sourceTaskId);

    broadcastToAll('task:discoveredFromRemoved', {
      taskId,
      sourceTaskId,
    });
  };
}

function handleGetDiscoveredFrom(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getDiscoveredFromTasks(taskId);
  };
}

// =============================================================================
// Board Position Handlers
// =============================================================================

interface BoardPositionInput {
  taskId: UUID;
  projectId: UUID;
  boardId: string;
  columnId: string;
  position: number;
}

function handleSetBoardPosition(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: BoardPositionInput): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const positionRepo = getTaskBoardPositionRepo(ctx);
    const taskRepo = getTaskRepo(ctx);

    // Get task to find sdId
    const task = await taskRepo.getTask(input.taskId);
    if (!task) {
      console.error(`[Task] Task not found: ${input.taskId}`);
      return;
    }

    // Save to SQLite cache
    await positionRepo.setTaskPosition(
      input.taskId,
      input.projectId,
      input.boardId,
      input.columnId,
      input.position
    );

    // Update CRDT for sync - load if needed, then get NoteDoc
    await crdtManager.loadNote(input.taskId, task.sdId);
    const noteDoc = crdtManager.getNoteDoc(input.taskId);
    if (noteDoc) {
      noteDoc.updateBoardPosition(input.boardId, {
        columnId: input.columnId,
        position: input.position,
      });
    }

    // Broadcast change
    broadcastToAll('task:boardPositionChanged', {
      taskId: input.taskId,
      projectId: input.projectId,
      boardId: input.boardId,
      columnId: input.columnId,
      position: input.position,
    });
  };
}

function handleRemoveBoardPosition(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: UUID, boardId: string): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const positionRepo = getTaskBoardPositionRepo(ctx);

    // Remove from SQLite cache
    await positionRepo.removeTaskPosition(taskId, boardId);

    // Update CRDT for sync
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (noteDoc) {
      noteDoc.updateBoardPosition(boardId, null);
    }

    // Broadcast change
    broadcastToAll('task:boardPositionRemoved', {
      taskId,
      boardId,
    });
  };
}

interface TaskBoardPositionResult {
  taskId: string;
  columnId: string | null;
  position: number;
}

function handleGetBoardPositions(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectId: UUID,
    boardId: string
  ): Promise<TaskBoardPositionResult[]> => {
    const positionRepo = getTaskBoardPositionRepo(ctx);
    return positionRepo.getPositionsForBoard(projectId, boardId);
  };
}
