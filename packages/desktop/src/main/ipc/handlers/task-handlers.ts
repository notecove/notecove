/**
 * Task IPC Handlers
 *
 * Handles all task-related IPC operations including CRUD, state management,
 * and relationship management.
 */

import { migrateWithPlaintextConfirmation } from '../../storage/plaintext-move-confirmation';
import { askPlaintextMoveConfirmation } from '../../storage/plaintext-move-dialog';
// Not a top-level value import: see cli-server.ts's import comment for why a top-level
// `import ... from 'electron'` crashes the packaged headless daemon at module load. This module
// is reachable from the daemon (cli-server.ts imports a few of its pure helper exports), but
// `ipcMain` itself is only used inside registerTaskHandlers/unregisterTaskHandlers below, which
// are GUI-only IPC wiring that headless mode never calls. `ipcMain` is required lazily there.
import type { IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type {
  EntityId,
  CreateTaskInput,
  UpdateTaskInput,
  TaskPriority,
  NoteMetadata,
  Task,
  SlugResolutionResult,
} from '@notecove/shared';
import type { NoteDoc } from '@shared/crdt';
import { SyncDirectoryStructure, generateBase32Id } from '@notecove/shared';
import { getSdFileSystem } from '../../storage/sd-file-system.js';
import { copySdDir, writeSdTextFile } from '../../storage/sd-copy.js';
import { resolveLiveDocForEdit } from './stale-doc-guard.js';
import * as Y from 'yjs';
import type {
  TaskCache,
  TaskFilter,
  PreparedTaskCreation,
  TaskRepository,
} from '../../database/task-repository';
import type { SqliteDatabase } from '../../database';
import { getShardedPath, pageWidthStateKey } from '@notecove/shared';
import { TaskDeletionService } from '../../services/task-deletion-service.js';
import { CrdtMigrationService } from '../../services/crdt-migration-service.js';
import { rewriteTaskReferencesForMove } from '../../utils/task-reference-rewriter.js';
import { rewriteTaskLinksInFragment } from '../../utils/wikilink-rewriter.js';
import { syncNoteIndexes } from '../../sync-note-indexes.js';
import { extractTextAndSnippet } from '@notecove/shared';
import { emitLocalEvent } from '../../events/emit-local-event.js';

/**
 * After a task is created or deleted, check if other tasks in the project
 * need their slugs updated (because prefix lengths may have changed).
 * Broadcasts 'task:updated' for each affected task.
 */
async function broadcastSlugChanges(
  taskRepo: TaskRepository,
  projectId: string,
  excludeTaskId: string | null,
  broadcastToAll: (channel: string, data: unknown) => void
): Promise<void> {
  try {
    // Re-fetch all tasks in the project (with fresh per-task slugs)
    const tasks = await taskRepo.listTasks({ projectId });

    // Check each task: if its current slug differs from what mapTaskRow's default would give,
    // it means the per-task prefix computation changed something. Broadcast all tasks
    // so the renderer gets up-to-date slugs.
    // Since we can't easily diff, just broadcast all tasks except the one that triggered this.
    // This is safe because the renderer will just re-render with updated slug data.
    for (const task of tasks) {
      if (task.id !== excludeTaskId) {
        broadcastToAll('task:updated', { task });
      }
    }
  } catch (error) {
    console.error('[TaskHandlers] Failed to broadcast slug changes:', error);
  }
}

// Helper to get task repository from database
function getTaskRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getTaskRepository();
}

// Helper to get task board position repository from database
function getTaskBoardPositionRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getTaskBoardPositionRepository();
}

/**
 * Build NoteMetadata for lazy CRDT init from a SQL Task record.
 * Used when a task's CRDT document has no metadata yet (legacy tasks).
 */
function taskToNoteMetadata(task: Task): NoteMetadata {
  return {
    id: task.id,
    created: task.created,
    modified: task.modified,
    sdId: task.sdId,
    folderId: task.folderId,
    deleted: task.deleted,
    pinned: task.pinned,
    isTask: true,
    title: task.title,
    projectId: task.projectId,
    stateId: task.stateId,
    priority: task.priority,
    typeId: task.typeId,
    typeIds: [],
    parentTaskId: task.parentTaskId,
    boardPositions: null,
    listPosition: task.listPosition,
    folderListPosition: task.folderListPosition,
    assigneeId: task.assigneeId,
  };
}

/**
 * Load a task's CRDT, run a callback, then unload. Handles:
 * - Ref-counted load/unload (safe if editor already has it open)
 * - Lazy init for legacy tasks with no CRDT metadata
 * - Throw on null noteDoc (prevents silent CRDT/SQL divergence)
 * - try/catch on unload with descriptive error
 *
 * `cliOriginated` distinguishes a CLI/MCP HTTP mutation from one made via the renderer's
 * own IPC handlers (both run through this same function). CLI route handlers pass
 * `request.cliOriginated`; IPC handlers never pass it, so it defaults to false. Phase 4
 * (notification rule evaluation) reads the value forwarded to `fn` to skip notifying on
 * changes the user made themselves in the UI.
 */
export async function withTaskCrdt(
  ctx: HandlerContext,
  task: Task,
  fn: (noteDoc: NoteDoc, cliOriginated: boolean) => void,
  cliOriginated = false
): Promise<void> {
  const { crdtManager } = ctx;

  await crdtManager.loadNote(task.id, task.sdId, true);
  const noteDoc = crdtManager.getNoteDoc(task.id);
  if (!noteDoc) {
    ctx.logger.error(`[Task] Failed to get NoteDoc for ${task.id.substring(0, 8)}`);
    throw new Error(`Failed to load task CRDT: ${task.id}`);
  }

  // Lazy init for legacy tasks that predate CRDT metadata
  if (!noteDoc.hasMetadata()) {
    ctx.logger.warn(
      `[Task] Task ${task.id.substring(0, 8)} has no CRDT metadata - initializing from SQL (lazy init)`
    );
    noteDoc.initializeNote(taskToNoteMetadata(task));
  }

  fn(noteDoc, cliOriginated);

  try {
    await crdtManager.unloadNote(task.id);
  } catch (error) {
    ctx.logger.error(
      `[Task] CRDT save failed for ${task.id.substring(0, 8)}`,
      error instanceof Error ? error : undefined
    );
    throw new Error(
      `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
}

// =============================================================================
// Task Duplicate Helpers
// =============================================================================

/**
 * Compute the title for a duplicated task.
 *
 * Rules:
 *   - If the original starts with "TEMPLATE: ", strip that prefix (template use case).
 *   - If the result already starts with "Copy of ", return it as-is (no double-prefix).
 *   - Otherwise, prepend "Copy of ".
 */
export function computeDuplicateTitle(originalTitle: string): string {
  const TEMPLATE_PREFIX = 'TEMPLATE: ';
  if (originalTitle.startsWith(TEMPLATE_PREFIX)) {
    return originalTitle.slice(TEMPLATE_PREFIX.length);
  }
  if (originalTitle.startsWith('Copy of ')) {
    return originalTitle;
  }
  return `Copy of ${originalTitle}`;
}

/**
 * Register all task IPC handlers
 */
export function registerTaskHandlers(ctx: HandlerContext): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { ipcMain } = require('electron') as typeof import('electron');
  // Task CRUD
  ipcMain.handle('task:create', handleCreateTask(ctx));
  ipcMain.handle('task:duplicate', handleDuplicateTask(ctx));
  ipcMain.handle('task:get', handleGetTask(ctx));
  ipcMain.handle('task:getBySlug', handleGetTaskBySlug(ctx));
  ipcMain.handle('task:resolveSlugPrefix', handleResolveSlugPrefix(ctx));
  ipcMain.handle('task:update', handleUpdateTask(ctx));
  ipcMain.handle('task:delete', handleDeleteTask(ctx));
  ipcMain.handle('task:move', handleMoveTask(ctx));
  ipcMain.handle('task:moveToProject', handleMoveTaskToProject(ctx));
  ipcMain.handle('task:permanentDelete', handlePermanentDeleteTask(ctx));
  ipcMain.handle('task:emptyTrash', handleEmptyTaskTrash(ctx));

  // Task queries
  ipcMain.handle('task:findByIdPrefix', handleFindTaskByIdPrefix(ctx));
  ipcMain.handle('task:list', handleListTasks(ctx));
  ipcMain.handle('task:listByProject', handleListTasksByProject(ctx));
  ipcMain.handle('task:search', handleSearchTasks(ctx));
  ipcMain.handle('task:ready', handleGetReadyTasks(ctx));
  ipcMain.handle('task:children', handleGetChildTasks(ctx));
  ipcMain.handle('task:parent', handleGetParentTask(ctx));
  ipcMain.handle('task:getDeletedTaskCount', handleGetDeletedTaskCount(ctx));

  // Task state management
  ipcMain.handle('task:updateState', handleUpdateTaskState(ctx));
  ipcMain.handle('task:updatePriority', handleUpdateTaskPriority(ctx));
  ipcMain.handle('task:togglePin', handleTogglePinTask(ctx));

  // Task relationships
  ipcMain.handle('task:addBlocker', handleAddBlocker(ctx));
  ipcMain.handle('task:removeBlocker', handleRemoveBlocker(ctx));
  ipcMain.handle('task:getBlockers', handleGetBlockers(ctx));
  ipcMain.handle('task:getBlockedBy', handleGetBlockedBy(ctx));
  ipcMain.handle('task:addDiscoveredFrom', handleAddDiscoveredFrom(ctx));
  ipcMain.handle('task:removeDiscoveredFrom', handleRemoveDiscoveredFrom(ctx));
  ipcMain.handle('task:getDiscoveredFrom', handleGetDiscoveredFrom(ctx));
  ipcMain.handle('task:getExposed', handleGetExposed(ctx));

  // Board positions (for custom Kanban boards)
  ipcMain.handle('task:setBoardPosition', handleSetBoardPosition(ctx));
  ipcMain.handle('task:removeBoardPosition', handleRemoveBoardPosition(ctx));
  ipcMain.handle('task:getBoardPositions', handleGetBoardPositions(ctx));

  ipcMain.on('task:opened', (_event, taskId: string) => {
    if (!taskId || !ctx.openedEventDebouncer.shouldEmit('task', taskId)) return;
    emitLocalEvent(ctx.eventBus, 'task.opened', { type: 'task', id: taskId }, { openSource: 'ui' });
  });
}

/**
 * Unregister all task IPC handlers
 */
export function unregisterTaskHandlers(): void {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { ipcMain } = require('electron') as typeof import('electron');
  ipcMain.removeHandler('task:create');
  ipcMain.removeHandler('task:duplicate');
  ipcMain.removeHandler('task:get');
  ipcMain.removeHandler('task:getBySlug');
  ipcMain.removeHandler('task:resolveSlugPrefix');
  ipcMain.removeHandler('task:update');
  ipcMain.removeHandler('task:delete');
  ipcMain.removeHandler('task:move');
  ipcMain.removeHandler('task:moveToProject');
  ipcMain.removeHandler('task:permanentDelete');
  ipcMain.removeHandler('task:emptyTrash');
  ipcMain.removeHandler('task:findByIdPrefix');
  ipcMain.removeHandler('task:list');
  ipcMain.removeHandler('task:listByProject');
  ipcMain.removeHandler('task:search');
  ipcMain.removeHandler('task:ready');
  ipcMain.removeHandler('task:children');
  ipcMain.removeHandler('task:parent');
  ipcMain.removeHandler('task:getDeletedTaskCount');
  ipcMain.removeHandler('task:updateState');
  ipcMain.removeHandler('task:updatePriority');
  ipcMain.removeHandler('task:togglePin');
  ipcMain.removeHandler('task:addBlocker');
  ipcMain.removeHandler('task:removeBlocker');
  ipcMain.removeHandler('task:getBlockers');
  ipcMain.removeHandler('task:getBlockedBy');
  ipcMain.removeHandler('task:addDiscoveredFrom');
  ipcMain.removeHandler('task:removeDiscoveredFrom');
  ipcMain.removeHandler('task:getDiscoveredFrom');
  ipcMain.removeHandler('task:getExposed');
  ipcMain.removeHandler('task:setBoardPosition');
  ipcMain.removeHandler('task:removeBoardPosition');
  ipcMain.removeHandler('task:getBoardPositions');
  ipcMain.removeAllListeners('task:opened');
}

// =============================================================================
// Task CRUD Handlers
// =============================================================================

function handleCreateTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: CreateTaskInput): Promise<TaskCache> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Phase 1: Validate input and resolve all defaults (no DB writes yet)
    const prepared = await taskRepo.prepareTaskCreation(input);

    // Phase 2: Create task subdirectories upfront to prevent iCloud sync conflicts
    const sd = await ctx.database.getStorageDir(prepared.sdId);
    if (sd) {
      const fsAdapter = getSdFileSystem();
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
      });
      await sdStructure.initializeTask(prepared.id);
    }

    // Phase 3: Initialize CRDT before SQL (CRDT is source of truth for sync)
    await initializeTaskCrdt(ctx, prepared);

    // Phase 4: Write SQL record — CRDT is already on disk at this point
    const task = await taskRepo.insertPreparedTask(prepared);

    broadcastToAll('task.created', {
      task,
      projectId: task.projectId,
      folderId: task.folderId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'task.created',
      { type: 'task', id: task.id, slug: task.slug?.full },
      { title: task.title, projectId: task.projectId, folderId: task.folderId }
    );

    // If this task has a parent, broadcast update for parent (childCount changed)
    if (task.parentTaskId) {
      const parentTask = await taskRepo.getTask(task.parentTaskId);
      if (parentTask) {
        broadcastToAll('task:updated', { task: parentTask });
      }
    }

    // Broadcast slug updates for other tasks in the project whose slugs may have changed
    await broadcastSlugChanges(taskRepo, task.projectId, task.id, broadcastToAll);

    return task;
  };
}

/**
 * Duplicate an existing task.
 *
 * Creates a new task that is a copy of the source, placed as a sibling
 * (same folder, project, and parent task). The CRDT content (description)
 * is copied from the source via a filesystem copy, then metadata is
 * re-initialized with the new task's identity.
 *
 * Title rules:
 *   - "TEMPLATE: Foo" → "Foo"  (template use case: strip prefix)
 *   - "Foo"           → "Copy of Foo"
 *   - "Copy of Foo"   → "Copy of Foo"  (no double-prefix)
 *
 * Relationships (blockers, discovered-from) are NOT copied — the duplicate
 * starts fresh. Board positions are also cleared.
 */
function handleDuplicateTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sourceTaskId: EntityId): Promise<TaskCache> => {
    const { crdtManager, broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // 1. Load source task
    const sourceTask = await taskRepo.getTask(sourceTaskId);
    if (!sourceTask) {
      throw new Error(`Task not found: ${sourceTaskId}`);
    }

    // 2. Compute title
    const newTitle = computeDuplicateTitle(sourceTask.title);

    // 3. Prepare new task creation (generates new ID, resolves position, validates project)
    const input: CreateTaskInput = {
      title: newTitle,
      projectId: sourceTask.projectId,
      stateId: sourceTask.stateId,
      priority: sourceTask.priority,
      typeIds: sourceTask.typeIds ?? [],
      ...(sourceTask.folderId != null ? { folderId: sourceTask.folderId } : {}),
      ...(sourceTask.typeId != null ? { typeId: sourceTask.typeId } : {}),
      ...(sourceTask.parentTaskId != null ? { parentTaskId: sourceTask.parentTaskId } : {}),
      ...(sourceTask.assigneeId != null ? { assigneeId: sourceTask.assigneeId } : {}),
      // content deliberately omitted — description body comes from CRDT copy below
    };
    const prepared = await taskRepo.prepareTaskCreation(input);

    // 4. Create task subdirectories on the filesystem
    const sd = await ctx.database.getStorageDir(prepared.sdId);
    if (sd) {
      const fsAdapter = getSdFileSystem();
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
      });
      await sdStructure.initializeTask(prepared.id);
    }

    // 5. Capture the source's current state (the live doc if it is open in an
    //    editor). The copy starts with a fresh history seeded from this state as a
    //    single update in its own log, instead of copying the source's log files
    //    verbatim: inherited logs carry the source's instance/profile ids, sequence
    //    numbers and timestamps, which later made cache-assisted loads of the copy
    //    skip newer records (issue #12).
    const sourceDoc = await crdtManager.loadNote(sourceTaskId, sourceTask.sdId, true);
    let sourceState: Uint8Array;
    try {
      sourceState = Y.encodeStateAsUpdate(sourceDoc);
    } finally {
      await crdtManager.unloadNote(sourceTaskId);
    }

    // 6. Load new CRDT and re-initialize metadata (overlays correct identity on top of
    //    the copied state — LWW semantics ensure new values win).
    const newDoc = await crdtManager.loadNote(prepared.id, prepared.sdId, true);
    // Seed the copy; the doc's update listener persists it to the new task's log.
    Y.applyUpdate(newDoc, sourceState);
    const noteDoc = crdtManager.getNoteDoc(prepared.id);
    if (noteDoc) {
      const now = Date.now();
      noteDoc.initializeNote({
        id: prepared.id,
        created: prepared.created,
        modified: now,
        sdId: prepared.sdId,
        folderId: prepared.folderId,
        deleted: false,
        pinned: false,
        isTask: true,
        title: prepared.title,
        projectId: prepared.projectId,
        stateId: prepared.stateId,
        priority: prepared.priority,
        typeId: prepared.typeId,
        typeIds: prepared.typeIds,
        parentTaskId: prepared.parentTaskId,
        boardPositions: null,
        listPosition: prepared.listPosition,
        folderListPosition: null,
        assigneeId: prepared.assigneeId,
      });
    } else {
      ctx.logger.error(`[Task:duplicate] Failed to get NoteDoc for ${prepared.id.substring(0, 8)}`);
    }

    try {
      await crdtManager.unloadNote(prepared.id);
    } catch (error) {
      ctx.logger.error(
        `[Task:duplicate] CRDT save failed for ${prepared.id.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      throw new Error(
        `Failed to save duplicated task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // 7. Write SQL record (CRDT is already on disk at this point)
    const newTask = await taskRepo.insertPreparedTask(prepared);

    // 8. Broadcast creation event
    broadcastToAll('task.created', {
      task: newTask,
      projectId: newTask.projectId,
      folderId: newTask.folderId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'task.created',
      { type: 'task', id: newTask.id, slug: newTask.slug?.full },
      { title: newTask.title, projectId: newTask.projectId, folderId: newTask.folderId }
    );

    // 9. If this task has a parent, broadcast update for parent (childCount changed)
    if (newTask.parentTaskId) {
      const parentTask = await taskRepo.getTask(newTask.parentTaskId);
      if (parentTask) {
        broadcastToAll('task:updated', { task: parentTask });
      }
    }

    // 10. Broadcast slug updates for other tasks in the project
    await broadcastSlugChanges(taskRepo, newTask.projectId, newTask.id, broadcastToAll);

    return newTask;
  };
}

/**
 * Initialize a task's CRDT document from prepared creation data.
 * Shared between the IPC handler and CLI server task creation endpoint.
 */
export async function initializeTaskCrdt(
  ctx: Pick<HandlerContext, 'crdtManager' | 'logger'>,
  prepared: PreparedTaskCreation
): Promise<void> {
  const { crdtManager } = ctx;

  await crdtManager.loadNote(prepared.id, prepared.sdId, true);

  const noteDoc = crdtManager.getNoteDoc(prepared.id);
  const doc = crdtManager.getDocument(prepared.id);
  if (noteDoc && doc) {
    noteDoc.initializeNote({
      id: prepared.id,
      created: prepared.created,
      modified: prepared.modified,
      sdId: prepared.sdId,
      folderId: prepared.folderId,
      deleted: false,
      pinned: false,
      isTask: true,
      title: prepared.title,
      projectId: prepared.projectId,
      stateId: prepared.stateId,
      priority: prepared.priority,
      typeId: prepared.typeId,
      typeIds: prepared.typeIds,
      parentTaskId: prepared.parentTaskId,
      boardPositions: null,
      listPosition: prepared.listPosition,
      folderListPosition: null,
      assigneeId: prepared.assigneeId,
    });

    // If content was provided, add it to the CRDT content.
    // Title is stored as metadata, NOT in the content fragment — this prevents
    // title duplication when viewing tasks.
    if (prepared.content) {
      doc.transact(() => {
        const content = doc.getXmlFragment('content');
        if (content.length > 0) {
          const firstElement = content.get(0);
          if (firstElement instanceof Y.XmlElement) {
            const textNode = new Y.XmlText();
            textNode.insert(0, prepared.content!);
            firstElement.insert(0, [textNode]);
          }
        }
      }, 'user');
    }
  } else {
    ctx.logger.error(`[Task] Failed to get NoteDoc/Document for ${prepared.id} after loading`);
  }

  await crdtManager.unloadNote(prepared.id);
}

function handleGetTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<TaskCache | null> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getTask(taskId);
  };
}

function handleFindTaskByIdPrefix(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    partialId: string,
    limit?: number
  ): Promise<TaskCache[]> => {
    const taskRepo = getTaskRepo(ctx);
    return taskRepo.findByIdPrefix(partialId, limit);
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

function handleResolveSlugPrefix(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    projectSlugPrefix: string,
    partialId: string
  ): Promise<SlugResolutionResult> => {
    const taskRepo = getTaskRepo(ctx);
    return taskRepo.getTaskBySlug(projectSlugPrefix, partialId);
  };
}

export function handleUpdateTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    updates: UpdateTaskInput
  ): Promise<TaskCache> => {
    const { crdtManager, broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    console.log(`[Task] updateTask(${taskId.substring(0, 8)}...) - Starting update`, updates);

    // Get existing task for CRDT initialization if needed
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    // Load task CRDT to update metadata
    console.log(`[Task] Loading CRDT for task ${taskId.substring(0, 8)}...`);
    await crdtManager.loadNote(taskId, existingTask.sdId, true);

    let noteDoc = crdtManager.getNoteDoc(taskId);
    const doc = crdtManager.getDocument(taskId);
    if (!noteDoc || !doc) {
      ctx.logger.error(`[Task] Failed to get NoteDoc for ${taskId.substring(0, 8)}`);
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // updateMetadata() below overwrites existing metadata fields, so a stale
    // live doc must be merged before proceeding (gh#92; gh#131 code review
    // Finding - Concurrency, applied project-wide).
    const resolved = await resolveLiveDocForEdit(ctx, taskId, existingTask.sdId, 'task', doc);
    if (!resolved.ok) {
      throw new Error(resolved.message);
    }
    noteDoc = crdtManager.getNoteDoc(taskId);
    if (!noteDoc) {
      ctx.logger.error(`[Task] Failed to get NoteDoc for ${taskId.substring(0, 8)}`);
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // Check if task has CRDT metadata (handle legacy tasks with lazy initialization)
    if (!noteDoc.hasMetadata()) {
      ctx.logger.warn(
        `[Task] Task ${taskId.substring(0, 8)} has no CRDT metadata - initializing from SQL (lazy init)`
      );
      noteDoc.initializeNote(taskToNoteMetadata(existingTask));
    }

    // Prepare CRDT metadata updates
    const crdtUpdates: Parameters<typeof noteDoc.updateMetadata>[0] = {
      modified: Date.now(),
    };

    // Map SQL updates to CRDT metadata fields
    if (updates.folderId !== undefined) {
      crdtUpdates.folderId = updates.folderId;
    }
    if (updates.stateId !== undefined) {
      crdtUpdates.stateId = updates.stateId;
    }
    if (updates.priority !== undefined) {
      crdtUpdates.priority = updates.priority;
    }
    if (updates.typeId !== undefined) {
      crdtUpdates.typeId = updates.typeId;
    }
    if (updates.typeIds !== undefined) {
      crdtUpdates.typeIds = updates.typeIds;
    }
    if (updates.parentTaskId !== undefined) {
      crdtUpdates.parentTaskId = updates.parentTaskId;
    }
    if (updates.title !== undefined) {
      crdtUpdates.title = updates.title;
    }
    if (updates.listPosition !== undefined) {
      crdtUpdates.listPosition = updates.listPosition;
    }
    if (updates.folderListPosition !== undefined) {
      crdtUpdates.folderListPosition = updates.folderListPosition;
    }
    if (updates.assigneeId !== undefined) {
      crdtUpdates.assigneeId = updates.assigneeId;
    }
    if (updates.position !== undefined) {
      // Note: position is stored separately in boardPositions, not as a flat field
      // This is for backward compatibility with the flat position field
      // TODO: Consider deprecating flat position in favor of boardPositions
    }

    // Update CRDT metadata
    console.log(`[Task] Updating CRDT metadata for ${taskId.substring(0, 8)}`);
    noteDoc.updateMetadata(crdtUpdates);

    // Note: Title is stored in metadata for tasks, not in content
    // Content is for task description only

    // Save CRDT update (this will fail if disk is full, etc.)
    try {
      console.log(`[Task] Saving CRDT update to disk for ${taskId.substring(0, 8)}`);
      // Note: crdtManager.unloadNote will automatically save the changes
      await crdtManager.unloadNote(taskId);
      console.log(`[Task] CRDT update saved successfully for ${taskId.substring(0, 8)}`);
    } catch (error) {
      ctx.logger.error(
        `[Task] CRDT save failed for ${taskId.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      // Note: We don't rollback SQL here because the CRDT update is in memory
      // and will be lost when we unload. The SQL update is the source of truth
      // until CRDT save succeeds.
      throw new Error(
        `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // Update SQL database (after CRDT save succeeds)
    console.log(`[Task] Updating SQL database for ${taskId.substring(0, 8)}`);
    const task = await taskRepo.updateTask(taskId, updates);
    console.log(`[Task] SQL update complete for ${taskId.substring(0, 8)}`);

    broadcastToAll('task:updated', {
      task,
      projectId: task.projectId,
      updates,
    });
    emitLocalEvent(
      ctx.eventBus,
      'task.modified',
      { type: 'task', id: task.id, slug: task.slug?.full },
      { title: updates.title, projectId: task.projectId, folderId: updates.folderId }
    );

    // When stateId changes, tasks blocked by this task may update their
    // hasUncompletedBlockers value. Re-fetch and broadcast each so renderers
    // don't show stale blocked indicators.
    if (updates.stateId !== undefined) {
      const blockedTasks = await taskRepo.getBlockedByTasks(taskId);
      for (const blockedTask of blockedTasks) {
        broadcastToAll('task:updated', { task: blockedTask });
      }
    }

    return task;
  };
}

function handleDeleteTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<void> => {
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
      ctx.logger.error(
        `[Task] Failed to update CRDT for task deletion ${taskId}`,
        error instanceof Error ? error : undefined
      );
      // Continue with local deletion even if CRDT update fails
    }

    await taskRepo.deleteTask(taskId);

    // Mark attachments for deletion (soft delete for undo support)
    const fs = getSdFileSystem();
    const deletionService = new TaskDeletionService(ctx.database, fs);
    await deletionService.markTaskAttachmentsDeleted(taskId, task.sdId);

    broadcastToAll('task.deleted', {
      taskId,
      projectId: task.projectId,
      folderId: task.folderId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'task.deleted',
      { type: 'task', id: taskId, slug: task.slug?.full },
      { projectId: task.projectId, folderId: task.folderId }
    );

    // If this task had a parent, broadcast update for parent (childCount changed)
    if (parentTaskId) {
      const parentTask = await taskRepo.getTask(parentTaskId);
      if (parentTask) {
        broadcastToAll('task:updated', { task: parentTask });
      }
    }

    // Broadcast slug updates for remaining tasks in the project whose slugs may have changed
    await broadcastSlugChanges(taskRepo, task.projectId, null, broadcastToAll);
  };
}

/**
 * Move a task to a different folder.
 * Updates both CRDT metadata and SQL database, then broadcasts the change.
 * If the task is deleted, moving it will restore it (undelete).
 * Mirrors handleMoveNote implementation.
 */
function handleMoveTask(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    newFolderId: string | null
  ): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    const oldFolderId = task.folderId;
    const wasDeleted = task.deleted;

    // Update CRDT metadata (including restoring if deleted)
    await withTaskCrdt(ctx, task, (noteDoc) => {
      const updates: Parameters<typeof noteDoc.updateMetadata>[0] = {
        folderId: newFolderId,
        modified: Date.now(),
      };
      if (wasDeleted) {
        updates.deleted = false;
      }
      noteDoc.updateMetadata(updates);
    });

    // Update SQL database (restore if deleted, then update folder)
    if (wasDeleted) {
      // Restore the task by updating the notes table directly
      // Tasks use contentPreview, not contentText for cache
      await ctx.database.upsertNote({
        ...task,
        deleted: false,
        modified: Date.now(),
        contentText: '', // Tasks don't use contentText in cache, only contentPreview
      });

      // Restore attachments (unmark deleted_at)
      const fs = getSdFileSystem();
      const deletionService = new TaskDeletionService(ctx.database, fs);
      await deletionService.unmarkTaskAttachmentsDeleted(taskId, task.sdId);
    }
    await taskRepo.updateTask(taskId, { folderId: newFolderId });

    // Get updated task to broadcast
    const updatedTask = await taskRepo.getTask(taskId);
    if (!updatedTask) {
      throw new Error('Failed to get updated task');
    }

    broadcastToAll('task:moved', { taskId, oldFolderId, newFolderId });
    broadcastToAll('task:updated', { task: updatedTask });
  };
}

/**
 * Move a task to a different project.
 * Updates CRDT metadata (projectId, stateId, typeId, parentTaskId, boardPositions)
 * and SQL database, then broadcasts changes.
 */
function handleMoveTaskToProject(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    targetProjectId: EntityId,
    overrides?: { stateId?: string; typeId?: string | null }
  ): Promise<TaskCache> => {
    const { crdtManager, broadcastToAll, getDeletionLogger } = ctx;
    const taskRepo = getTaskRepo(ctx);
    const database = ctx.database as import('../../database').SqliteDatabase;

    // Get existing task before move
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    // Get target project's SD to detect cross-SD move
    const targetProject = await database.getProjectRepository().getProject(targetProjectId);
    if (!targetProject) {
      throw new Error(`Target project not found: ${targetProjectId}`);
    }

    const oldProjectId = existingTask.projectId;
    const isCrossSD = existingTask.sdId !== targetProject.sdId;

    if (isCrossSD) {
      return handleMoveTaskToProjectCrossSD({
        ctx,
        taskRepo,
        database,
        crdtManager,
        broadcastToAll,
        getDeletionLogger,
        existingTask,
        oldProjectId,
        targetProjectId,
        targetSdId: targetProject.sdId,
        overrides,
      });
    }

    // Same-SD move: existing in-place update
    const { task: movedTask, affectedChildIds } = await taskRepo.moveTaskToProject(
      taskId,
      targetProjectId,
      overrides
    );

    // Update CRDT metadata
    try {
      await crdtManager.loadNote(taskId, existingTask.sdId, true);
      const noteDoc = crdtManager.getNoteDoc(taskId);

      if (noteDoc) {
        if (!noteDoc.hasMetadata()) {
          noteDoc.initializeNote({
            id: existingTask.id,
            created: existingTask.created,
            modified: Date.now(),
            sdId: existingTask.sdId,
            folderId: movedTask.folderId,
            deleted: existingTask.deleted,
            pinned: existingTask.pinned,
            isTask: true,
            title: existingTask.title,
            projectId: targetProjectId,
            stateId: movedTask.stateId,
            priority: existingTask.priority,
            typeId: movedTask.typeId,
            typeIds: [],
            parentTaskId: null,
            boardPositions: null,
            listPosition: null,
            folderListPosition: null,

            assigneeId: null,
          });
        } else {
          noteDoc.updateMetadata({
            projectId: targetProjectId,
            stateId: movedTask.stateId,
            typeId: movedTask.typeId,
            parentTaskId: null,
            boardPositions: null,
            listPosition: null,
            folderListPosition: null,

            assigneeId: null,
            folderId: movedTask.folderId,
            modified: Date.now(),
          });
        }
      }

      await crdtManager.unloadNote(taskId);
    } catch (error) {
      ctx.logger.error(
        `[Task] Failed to update CRDT for moveToProject ${taskId}`,
        error instanceof Error ? error : undefined
      );
      // SQL already updated, CRDT will catch up on next sync
    }

    broadcastToAll('task:movedToProject', {
      task: movedTask,
      oldProjectId,
      newProjectId: targetProjectId,
    });
    broadcastToAll('task:updated', { task: movedTask });

    // Broadcast updates for child tasks whose parentTaskId was cleared
    const childTasks = await taskRepo.getTasks(affectedChildIds);
    for (const childTask of childTasks) {
      broadcastToAll('task:updated', { task: childTask });
    }

    return movedTask;
  };
}

/**
 * Collect all notes and task bodies that contain [[T:taskId|...]] links, for
 * CRDT rewriting after a cross-SD task move.
 *
 * MUST be called BEFORE rewriteTaskReferencesForMove: that call updates
 * note_task_links to point to the new task ID, so querying by oldTaskId
 * afterwards would return nothing.
 *
 * Uses two sources:
 * 1. note_task_links index — accurate when syncNoteIndexes has been called
 * 2. LIKE query on task bodies — belt-and-suspenders for unindexed task bodies
 */
export async function collectCrdtLinkItems(
  taskId: string,
  database: import('../../database').SqliteDatabase
): Promise<Array<{ id: string; sdId: string; isTask: boolean }>> {
  const items = new Map<string, { id: string; sdId: string; isTask: boolean }>();
  const adapter = database.getAdapter();

  // 1. From note_task_links index (covers notes and indexed task bodies)
  const linkingIds = await database.getNotesLinkingToTask(taskId);
  for (const id of linkingIds) {
    const note = await database.getNote(id);
    if (!note) continue;
    // NoteCache doesn't include isTask; check tasks table directly
    const taskRow = await adapter.get<{ note_id: string }>(
      'SELECT note_id FROM tasks WHERE note_id = ?',
      [id]
    );
    items.set(id, { id, sdId: note.sdId, isTask: !!taskRow });
  }

  // 2. Belt-and-suspenders: task bodies via LIKE query
  // Catches task bodies whose content wasn't indexed via syncNoteIndexes
  const taskBodyRows = await adapter.all<{ id: string }>(
    `SELECT n.id FROM notes n INNER JOIN tasks t ON t.note_id = n.id
     WHERE n.content_text LIKE ? AND n.deleted = 0`,
    [`%${taskId}%`]
  );
  for (const row of taskBodyRows) {
    if (items.has(row.id)) continue; // already covered by note_task_links
    const note = await database.getNote(row.id);
    if (!note) continue;
    items.set(row.id, { id: row.id, sdId: note.sdId, isTask: true });
  }

  return Array.from(items.values());
}

/**
 * Rewrite [[T:oldTaskId|...]] links in CRDT content for all given items.
 *
 * Each item carries isTask so crdtManager.loadNote uses the correct storage
 * directory (notes/ for notes, tasks/ for task bodies).
 */
export async function rewriteTaskLinksInCrdts(
  items: Array<{ id: string; sdId: string; isTask: boolean }>,
  oldTaskId: string,
  newTaskId: string,
  crdtManager: HandlerContext['crdtManager'],
  logger: HandlerContext['logger'],
  database?: HandlerContext['database']
): Promise<void> {
  for (const item of items) {
    try {
      await crdtManager.loadNote(item.id, item.sdId, item.isTask);
      const noteDoc = crdtManager.getNoteDoc(item.id);

      if (noteDoc) {
        noteDoc.doc.transact(() => {
          rewriteTaskLinksInFragment(noteDoc.content, oldTaskId, newTaskId);
        }, 'task-ref-rewrite');

        // Re-index task links so note_task_links reflects the rewritten IDs.
        // This is necessary because task bodies may not have been indexed at
        // creation time, so rewriteTaskReferencesForMove can't update them.
        // Only re-index when CRDT content is non-empty: notes whose content lives
        // only in the SQL cache (empty CRDT) must not have their SQL links cleared.
        // For those notes, rewriteTaskReferencesForMove already handles the SQL update.
        if (database) {
          const doc = crdtManager.getDocument(item.id);
          if (doc) {
            const content = doc.getXmlFragment('content');
            const { contentText } = extractTextAndSnippet(content, 200, !item.isTask);
            if (contentText) {
              await syncNoteIndexes(database, item.id, contentText);
            }
          }
        }
      }

      await crdtManager.unloadNote(item.id);
    } catch (err) {
      logger.error(
        `[Task] Failed to rewrite task links in CRDT ${item.id}:`,
        err instanceof Error ? err : undefined
      );
    }
  }
}

/**
 * Cross-SD task migration handler.
 * Called when task:moveToProject targets a project in a different Storage Directory.
 *
 * Protocol (see ADR/architecture/cross-sd-migration-protocol.md):
 *   1. CrdtMigrationService copies CRDT files to target SD under new ID (Y)
 *   2. moveTaskToProjectCrossSD creates SQL record for Y and soft-deletes X
 *   3. Broadcasts task:movedToProject (with Y) and task:deleted (for X)
 */
async function handleMoveTaskToProjectCrossSD(args: {
  ctx: HandlerContext;
  taskRepo: import('../../database/task-repository').TaskRepository;
  database: import('../../database').SqliteDatabase;
  crdtManager: HandlerContext['crdtManager'];
  broadcastToAll: HandlerContext['broadcastToAll'];
  getDeletionLogger: HandlerContext['getDeletionLogger'];
  existingTask: TaskCache;
  oldProjectId: string;
  targetProjectId: string;
  targetSdId: string;
  overrides: { stateId?: string; typeId?: string | null } | undefined;
}): Promise<TaskCache> {
  const {
    ctx,
    taskRepo,
    database,
    crdtManager,
    broadcastToAll,
    getDeletionLogger,
    existingTask,
    oldProjectId,
    targetProjectId,
    targetSdId,
    overrides,
  } = args;

  const fs = await import('fs/promises');

  const migrationService = new CrdtMigrationService(
    // copyDir
    copySdDir,
    // writeTextFile (creates parent dirs)
    writeSdTextFile,
    // dirExists
    (path) =>
      fs.access(path).then(
        () => true,
        () => false
      ),
    // sdDirProvider
    async (sdId) => {
      const sd = await database.getStorageDir(sdId);
      return sd?.path ?? null;
    },
    crdtManager,
    // deletionLoggerProvider
    (sdId) => (getDeletionLogger ? getDeletionLogger(sdId) : undefined)
  );

  const newTaskId = generateBase32Id();

  // Step 1-4: CRDT file migration (copy Y, update metadata, tombstone X, write mapping)
  await migrateWithPlaintextConfirmation(
    (input) => migrationService.migrate(input),
    {
      itemType: 'task' as const,
      itemId: existingTask.id,
      newItemId: newTaskId,
      sourceSdId: existingTask.sdId,
      targetSdId,
      targetFolderId: null, // moveTaskToProjectCrossSD uses project's default_folder_id
      projectId: targetProjectId, // Update Y's CRDT so other instances can import it correctly
    },
    async (sourceId, targetId) => {
      const [src, dst] = await Promise.all([
        database.getStorageDir(sourceId),
        database.getStorageDir(targetId),
      ]);
      return askPlaintextMoveConfirmation(src?.name ?? sourceId, dst?.name ?? targetId);
    }
  );

  // SQL: create Y, soft-delete X
  const newTask = await taskRepo.moveTaskToProjectCrossSD(
    existingTask.id,
    newTaskId,
    targetProjectId,
    overrides
  );

  ctx.logger.info(
    `[Task] Cross-SD migration complete: ${existingTask.id} → ${newTaskId} (${existingTask.sdId} → ${targetSdId})`
  );

  // Update X's title to "[Moved] <title>" on the local instance so it appears
  // correctly in Recently Deleted without waiting for the tombstone watcher.
  const movedTitle = `[Moved] ${existingTask.title}`;
  const existingNote = await database.getNote(existingTask.id);
  if (existingNote) {
    await database.upsertNote({
      ...existingNote,
      title: movedTitle,
      deleted: true,
      modified: Date.now(),
    });
  }

  // Collect CRDT link items BEFORE SQL rewrite: rewriteTaskReferencesForMove
  // updates note_task_links to point to newTaskId, so querying by oldTaskId
  // afterwards would return nothing.
  const crdtLinkItems = await collectCrdtLinkItems(existingTask.id, database);

  // Rewrite all SQL-layer references from X to Y (note links, task body links,
  // task_relationships, parent_task_id).
  await rewriteTaskReferencesForMove(existingTask.id, newTaskId, database);

  // Rewrite CRDT content for notes and task bodies that link to the old task ID.
  // Pass database so note_task_links gets re-indexed after each rewrite.
  await rewriteTaskLinksInCrdts(
    crdtLinkItems,
    existingTask.id,
    newTaskId,
    crdtManager,
    ctx.logger,
    database
  );

  // Notify UI: old task is deleted, new task arrived in target project
  broadcastToAll('task.deleted', { taskId: existingTask.id });
  broadcastToAll('task:movedToProject', {
    task: newTask,
    oldProjectId,
    newProjectId: targetProjectId,
    crossSD: true,
    oldTaskId: existingTask.id,
  });
  broadcastToAll('task:updated', { task: newTask });

  return newTask;
}

/**
 * Permanently delete a task from disk and database.
 * Similar to permanentlyDeleteNote but handles task-specific cleanup.
 */
export async function permanentlyDeleteTask(
  ctx: HandlerContext,
  taskId: EntityId,
  skipDeletedCheck = false
): Promise<void> {
  const { crdtManager, database, getDeletionLogger, broadcastToAll } = ctx;
  const taskRepo = getTaskRepo(ctx);

  const logMsg = (msg: string) => {
    console.log(msg);
  };

  try {
    logMsg(`[permanentlyDeleteTask] Starting permanent delete for task ${taskId}`);

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    logMsg(`[permanentlyDeleteTask] Found task ${taskId} in SD ${task.sdId}`);

    if (!skipDeletedCheck && !task.deleted) {
      throw new Error(`Task ${taskId} must be soft-deleted before permanent delete`);
    }

    // Get vector clock before unloading
    const detailedVectorClock = crdtManager.getVectorClock(taskId) || {};
    const vectorClock: Record<string, number> = {};
    for (const [instanceId, entry] of Object.entries(detailedVectorClock)) {
      vectorClock[instanceId] = entry.sequence;
    }
    logMsg(
      `[permanentlyDeleteTask] Retrieved vector clock for task ${taskId}: ${JSON.stringify(vectorClock)}`
    );

    // Deliberately not calling crdtManager.unloadNote() here: it never
    // balanced that with its own loadNote() (getVectorClock() above is a
    // read-only peek that does not acquire a ref-count), so doing so would
    // silently steal a ref-count decrement from whichever other consumer
    // (e.g. an open editor window) actually loaded the note, potentially
    // destroying their doc out from under them while they still believe
    // they hold a reference to it (gh#131 code review Finding - Concurrency,
    // same bug as permanentlyDeleteChannel, fixed project-wide here). The
    // note's files are about to be deleted from disk below regardless, and
    // unlike channels, notes have no in-doc "purged" flag to flip for local
    // consistency, so there is nothing else to do here.

    // Record deletion in deletion log
    if (getDeletionLogger) {
      const deletionLogger = getDeletionLogger(task.sdId);
      if (deletionLogger) {
        await deletionLogger.recordDeletionWithVectorClock('task', taskId, Date.now(), vectorClock);
        logMsg(
          `[permanentlyDeleteTask] Recorded task deletion in deletion log for SD ${task.sdId}`
        );
      } else {
        logMsg(`[permanentlyDeleteTask] WARNING: No deletion logger found for SD ${task.sdId}`);
      }
    }

    // Delete CRDT directory from disk
    const sd = await database.getStorageDir(task.sdId);
    if (!sd) {
      logMsg(
        `[permanentlyDeleteTask] WARNING: Storage directory ${task.sdId} not found, skipping file deletion`
      );
    } else {
      const path = await import('path');
      const fs = await import('fs/promises');
      // Tasks use sharded directory structure: tasks/{first}/{second}/{taskId}/
      const shardedRelativePath = getShardedPath('tasks', taskId);
      // Remove trailing slash
      const taskDir = path.join(sd.path, shardedRelativePath.slice(0, -1));
      logMsg(`[permanentlyDeleteTask] Deleting task directory: ${taskDir}`);

      try {
        await fs.rm(taskDir, { recursive: true, force: true });
        logMsg(`[permanentlyDeleteTask] Successfully deleted task directory: ${taskDir}`);
      } catch (err) {
        logMsg(
          `[permanentlyDeleteTask] ERROR: Failed to delete task directory: ${taskDir}, error: ${String(err)}`
        );
      }
    }

    // Hard delete from database (also cleans up relationships)
    await taskRepo.hardDeleteTask(taskId);
    // Drop the local-only per-task page width choice (wide page mode)
    await database.deleteState(pageWidthStateKey(taskId));
    logMsg(`[permanentlyDeleteTask] Hard deleted task ${taskId} from database`);

    broadcastToAll('task:permanentDeleted', taskId);
    logMsg(`[permanentlyDeleteTask] Broadcast permanentDeleted event for task ${taskId}`);
  } catch (err) {
    logMsg(`[permanentlyDeleteTask] ERROR permanently deleting task ${taskId}: ${String(err)}`);
    throw err;
  }
}

function handlePermanentDeleteTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<void> => {
    await permanentlyDeleteTask(ctx, taskId, false);
  };
}

/**
 * Empty trash - permanently delete all tasks in the trash for a specific SD
 * @returns The number of tasks that were permanently deleted
 */
function handleEmptyTaskTrash(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: EntityId): Promise<number> => {
    const taskRepo = getTaskRepo(ctx);

    // Get all deleted tasks for this SD
    const deletedTasks = await taskRepo.getDeletedTasks(sdId);

    if (deletedTasks.length === 0) {
      return 0;
    }

    let deletedCount = 0;

    // Permanently delete each task
    for (const task of deletedTasks) {
      try {
        await permanentlyDeleteTask(ctx, task.id, true); // Skip deleted check since we know they're deleted
        deletedCount++;
      } catch (err) {
        ctx.logger.error(
          `[EmptyTaskTrash] Failed to permanently delete task ${task.id}`,
          err instanceof Error ? err : undefined
        );
        // Continue with other tasks even if one fails
      }
    }

    return deletedCount;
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
    projectId: EntityId,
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
  return async (_event: IpcMainInvokeEvent, parentTaskId: EntityId): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getChildTasks(parentTaskId);
  };
}

function handleGetParentTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<TaskCache | null> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getParentTask(taskId);
  };
}

function handleGetDeletedTaskCount(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId?: EntityId): Promise<number> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getDeletedTaskCount(sdId);
  };
}

// =============================================================================
// Task State Management Handlers
// =============================================================================

function handleUpdateTaskState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    stateId: string
  ): Promise<TaskCache> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);
    const now = Date.now();

    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    await withTaskCrdt(ctx, existingTask, (noteDoc) => {
      noteDoc.updateMetadata({ stateId, modified: now });
    });

    const task = await taskRepo.updateTaskState(taskId, stateId);

    broadcastToAll('task:stateChanged', {
      task,
      projectId: task.projectId,
      newStateId: stateId,
    });
    emitLocalEvent(
      ctx.eventBus,
      'task.state_changed',
      { type: 'task', id: task.id, slug: task.slug?.full },
      { from: existingTask.stateId ?? null, to: stateId, projectId: task.projectId }
    );

    // When a task transitions state, tasks it blocks may change their
    // hasUncompletedBlockers value. Re-fetch and broadcast each affected task
    // so renderers update without a full reload.
    const blockedTasks = await taskRepo.getBlockedByTasks(taskId);
    for (const blockedTask of blockedTasks) {
      broadcastToAll('task:updated', { task: blockedTask });
    }

    return task;
  };
}

function handleUpdateTaskPriority(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    priority: TaskPriority
  ): Promise<TaskCache> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);
    const now = Date.now();

    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    await withTaskCrdt(ctx, existingTask, (noteDoc) => {
      noteDoc.updateMetadata({ priority, modified: now });
    });

    const task = await taskRepo.updateTask(taskId, { priority });

    broadcastToAll('task:priorityChanged', {
      task,
      projectId: task.projectId,
      newPriority: priority,
    });

    return task;
  };
}

function handleTogglePinTask(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<void> => {
    const { broadcastToAll } = ctx;
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    const newPinned = !task.pinned;
    const now = Date.now();

    await withTaskCrdt(ctx, task, (noteDoc) => {
      noteDoc.updateMetadata({ pinned: newPinned, modified: now });
    });

    // Update database cache (pinned is on the notes table)
    await ctx.database
      .getAdapter()
      .exec('UPDATE notes SET pinned = ?, modified = ? WHERE id = ?', [
        newPinned ? 1 : 0,
        now,
        taskId,
      ]);

    broadcastToAll('task:pinned', { taskId, pinned: newPinned });
  };
}

// =============================================================================
// Task Relationship Handlers
// =============================================================================

function handleAddBlocker(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    blockerTaskId: EntityId
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Get existing task for CRDT update
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    console.log(
      `[Task] addBlocker(${taskId.substring(0, 8)}..., ${blockerTaskId.substring(0, 8)}...) - Loading CRDT`
    );

    // Load task CRDT to update relationships
    await crdtManager.loadNote(taskId, existingTask.sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (!noteDoc) {
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // Update CRDT relationships
    console.log(`[Task] Adding blocker ${blockerTaskId.substring(0, 8)}... to CRDT`);
    noteDoc.addBlocker(blockerTaskId);
    noteDoc.updateMetadata({ modified: Date.now() });

    // Save CRDT update
    try {
      console.log(`[Task] Saving CRDT update for ${taskId.substring(0, 8)}`);
      await crdtManager.unloadNote(taskId);
      console.log(`[Task] CRDT update saved successfully`);
    } catch (error) {
      ctx.logger.error(
        `[Task] CRDT save failed for ${taskId.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      throw new Error(
        `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // Update SQL database (after CRDT save succeeds)
    console.log(`[Task] Updating SQL for addBlocker`);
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
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    blockerTaskId: EntityId
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Get existing task for CRDT update
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    console.log(
      `[Task] removeBlocker(${taskId.substring(0, 8)}..., ${blockerTaskId.substring(0, 8)}...) - Loading CRDT`
    );

    // Load task CRDT to update relationships
    await crdtManager.loadNote(taskId, existingTask.sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (!noteDoc) {
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // Update CRDT relationships
    console.log(`[Task] Removing blocker ${blockerTaskId.substring(0, 8)}... from CRDT`);
    noteDoc.removeBlocker(blockerTaskId);
    noteDoc.updateMetadata({ modified: Date.now() });

    // Save CRDT update
    try {
      console.log(`[Task] Saving CRDT update for ${taskId.substring(0, 8)}`);
      await crdtManager.unloadNote(taskId);
      console.log(`[Task] CRDT update saved successfully`);
    } catch (error) {
      ctx.logger.error(
        `[Task] CRDT save failed for ${taskId.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      throw new Error(
        `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // Update SQL database (after CRDT save succeeds)
    console.log(`[Task] Updating SQL for removeBlocker`);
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
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getBlockingTasks(taskId);
  };
}

function handleGetBlockedBy(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getBlockedByTasks(taskId);
  };
}

function handleAddDiscoveredFrom(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    sourceTaskId: EntityId
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Get existing task for CRDT update
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    console.log(
      `[Task] addDiscoveredFrom(${taskId.substring(0, 8)}..., ${sourceTaskId.substring(0, 8)}...) - Loading CRDT`
    );

    // Load task CRDT to update relationships
    await crdtManager.loadNote(taskId, existingTask.sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (!noteDoc) {
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // Update CRDT relationships
    console.log(`[Task] Adding discoveredFrom ${sourceTaskId.substring(0, 8)}... to CRDT`);
    noteDoc.addDiscoveredFrom(sourceTaskId);
    noteDoc.updateMetadata({ modified: Date.now() });

    // Save CRDT update
    try {
      console.log(`[Task] Saving CRDT update for ${taskId.substring(0, 8)}`);
      await crdtManager.unloadNote(taskId);
      console.log(`[Task] CRDT update saved successfully`);
    } catch (error) {
      ctx.logger.error(
        `[Task] CRDT save failed for ${taskId.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      throw new Error(
        `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // Update SQL database (after CRDT save succeeds)
    console.log(`[Task] Updating SQL for addDiscoveredFrom`);
    await taskRepo.addDiscoveredFrom(taskId, sourceTaskId);

    broadcastToAll('task:discoveredFromAdded', {
      taskId,
      sourceTaskId,
    });
  };
}

function handleRemoveDiscoveredFrom(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    taskId: EntityId,
    sourceTaskId: EntityId
  ): Promise<void> => {
    const { broadcastToAll, crdtManager } = ctx;
    const taskRepo = getTaskRepo(ctx);

    // Get existing task for CRDT update
    const existingTask = await taskRepo.getTask(taskId);
    if (!existingTask) {
      throw new Error(`Task not found: ${taskId}`);
    }

    console.log(
      `[Task] removeDiscoveredFrom(${taskId.substring(0, 8)}..., ${sourceTaskId.substring(0, 8)}...) - Loading CRDT`
    );

    // Load task CRDT to update relationships
    await crdtManager.loadNote(taskId, existingTask.sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (!noteDoc) {
      throw new Error(`Failed to load task CRDT: ${taskId}`);
    }

    // Update CRDT relationships
    console.log(`[Task] Removing discoveredFrom ${sourceTaskId.substring(0, 8)}... from CRDT`);
    noteDoc.removeDiscoveredFrom(sourceTaskId);
    noteDoc.updateMetadata({ modified: Date.now() });

    // Save CRDT update
    try {
      console.log(`[Task] Saving CRDT update for ${taskId.substring(0, 8)}`);
      await crdtManager.unloadNote(taskId);
      console.log(`[Task] CRDT update saved successfully`);
    } catch (error) {
      ctx.logger.error(
        `[Task] CRDT save failed for ${taskId.substring(0, 8)}`,
        error instanceof Error ? error : undefined
      );
      throw new Error(
        `Failed to save task CRDT: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }

    // Update SQL database (after CRDT save succeeds)
    console.log(`[Task] Updating SQL for removeDiscoveredFrom`);
    await taskRepo.removeDiscoveredFrom(taskId, sourceTaskId);

    broadcastToAll('task:discoveredFromRemoved', {
      taskId,
      sourceTaskId,
    });
  };
}

function handleGetDiscoveredFrom(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: EntityId): Promise<TaskCache[]> => {
    // Get task repo from context
    const taskRepo = getTaskRepo(ctx);

    return taskRepo.getDiscoveredFromTasks(taskId);
  };
}

function handleGetExposed(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sourceTaskId: EntityId): Promise<TaskCache[]> => {
    const taskRepo = getTaskRepo(ctx);
    return taskRepo.getExposedTasks(sourceTaskId);
  };
}

// =============================================================================
// Board Position Handlers
// =============================================================================

interface BoardPositionInput {
  taskId: EntityId;
  projectId: EntityId;
  boardId: string;
  columnId: string;
  position: number;
}

function handleSetBoardPosition(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, input: BoardPositionInput): Promise<void> => {
    const { broadcastToAll } = ctx;
    const positionRepo = getTaskBoardPositionRepo(ctx);
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.getTask(input.taskId);
    if (!task) {
      ctx.logger.error(`[Task] Task not found: ${input.taskId}`);
      return;
    }

    await withTaskCrdt(ctx, task, (noteDoc) => {
      noteDoc.updateBoardPosition(input.boardId, {
        columnId: input.columnId,
        position: input.position,
      });
    });

    // Save to SQLite cache
    await positionRepo.setTaskPosition(
      input.taskId,
      input.projectId,
      input.boardId,
      input.columnId,
      input.position
    );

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
  return async (_event: IpcMainInvokeEvent, taskId: EntityId, boardId: string): Promise<void> => {
    const { broadcastToAll } = ctx;
    const positionRepo = getTaskBoardPositionRepo(ctx);
    const taskRepo = getTaskRepo(ctx);

    const task = await taskRepo.getTask(taskId);
    if (!task) {
      ctx.logger.error(`[Task] Task not found: ${taskId}`);
      return;
    }

    await withTaskCrdt(ctx, task, (noteDoc) => {
      noteDoc.updateBoardPosition(boardId, null);
    });

    // Remove from SQLite cache
    await positionRepo.removeTaskPosition(taskId, boardId);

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
    projectId: EntityId,
    boardId: string
  ): Promise<TaskBoardPositionResult[]> => {
    const positionRepo = getTaskBoardPositionRepo(ctx);
    return positionRepo.getPositionsForBoard(projectId, boardId);
  };
}
