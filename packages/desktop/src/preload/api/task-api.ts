/**
 * Task-related API: task CRUD, state management, relationships
 */

import { ipcRenderer } from 'electron';
import type {
  EntityId,
  CreateTaskInput,
  UpdateTaskInput,
  TaskPriority,
  FormattedSlug,
  SlugResolutionResult,
} from '@notecove/shared';

// Re-export types from task-repository for convenience
interface TaskCache {
  id: EntityId;
  title: string;
  sdId: EntityId;
  folderId: EntityId | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  projectId: EntityId;
  stateId: string;
  priority: TaskPriority;
  typeId: string | null;
  color: string | null;
  parentTaskId: EntityId | null;
  position: number | null;
  contentPreview: string;
  stateName: string;
  stateColor: string;
  isTerminal: boolean;
  typeNames: string[];
  childCount: number;
  hasGrandchildren: boolean;
  hasGreatGrandchildren: boolean;
  hasUncompletedBlockers: boolean;
  projectSlugPrefix: string;
  slug: FormattedSlug;
}

interface TaskFilter {
  projectId?: EntityId;
  stateId?: string;
  stateIds?: string[];
  folderId?: EntityId | null;
  includeFolderDescendants?: boolean;
  parentTaskId?: EntityId | null;
  priority?: TaskPriority;
  minPriority?: TaskPriority;
  typeId?: string | null;
  isTerminal?: boolean;
  hasBlockers?: boolean;
  createdAfter?: number;
  createdBefore?: number;
  modifiedAfter?: number;
  modifiedBefore?: number;
  deleted?: boolean;
  sdId?: EntityId;
  limit?: number;
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] };
}

export const taskApi = {
  // CRUD operations
  create: (input: CreateTaskInput): Promise<TaskCache> =>
    ipcRenderer.invoke('task:create', input) as Promise<TaskCache>,

  /**
   * Duplicate a task. Returns the newly created TaskCache.
   *
   * The duplicate is placed as a sibling (same folder, project, parent task).
   * Title: "Copy of X" for normal tasks; strips "TEMPLATE: " prefix for template tasks.
   * Relationships (blockers, discovered-from) are NOT copied.
   */
  duplicate: (taskId: EntityId): Promise<TaskCache> =>
    ipcRenderer.invoke('task:duplicate', taskId) as Promise<TaskCache>,

  get: (taskId: EntityId): Promise<TaskCache | null> =>
    ipcRenderer.invoke('task:get', taskId) as Promise<TaskCache | null>,

  getBySlug: (
    projectSlugPrefix: string,
    partialId: string
  ): Promise<{ task: TaskCache; exactMatch: boolean } | null> =>
    ipcRenderer.invoke('task:getBySlug', projectSlugPrefix, partialId) as Promise<{
      task: TaskCache;
      exactMatch: boolean;
    } | null>,

  findByIdPrefix: (partialId: string, limit?: number): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:findByIdPrefix', partialId, limit) as Promise<TaskCache[]>,

  /**
   * Resolve a bare "PROJECT-partialId" ticket-slug candidate (gh#130 ticket autolink) against
   * real tasks. Unlike getBySlug above, returns every matching task - not just the first - so
   * callers can distinguish none/exact/ambiguous and, for ambiguous, offer every candidate.
   */
  resolveSlugPrefix: (
    projectSlugPrefix: string,
    partialId: string
  ): Promise<SlugResolutionResult> =>
    ipcRenderer.invoke(
      'task:resolveSlugPrefix',
      projectSlugPrefix,
      partialId
    ) as Promise<SlugResolutionResult>,

  update: (taskId: EntityId, updates: UpdateTaskInput): Promise<TaskCache> =>
    ipcRenderer.invoke('task:update', taskId, updates) as Promise<TaskCache>,

  delete: (taskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:delete', taskId) as Promise<void>,

  move: (taskId: EntityId, newFolderId: string | null): Promise<void> =>
    ipcRenderer.invoke('task:move', taskId, newFolderId) as Promise<void>,

  moveToProject: (
    taskId: EntityId,
    targetProjectId: EntityId,
    overrides?: { stateId?: string; typeId?: string | null }
  ): Promise<TaskCache> =>
    ipcRenderer.invoke(
      'task:moveToProject',
      taskId,
      targetProjectId,
      overrides
    ) as Promise<TaskCache>,

  permanentDelete: (taskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:permanentDelete', taskId) as Promise<void>,

  emptyTrash: (sdId: EntityId): Promise<number> =>
    ipcRenderer.invoke('task:emptyTrash', sdId) as Promise<number>,

  getDeletedTaskCount: (sdId: EntityId): Promise<number> =>
    ipcRenderer.invoke('task:getDeletedTaskCount', sdId) as Promise<number>,

  // Query operations
  list: (filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:list', filter) as Promise<TaskCache[]>,

  listByProject: (
    projectId: EntityId,
    filter?: Omit<TaskFilter, 'projectId'>
  ): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:listByProject', projectId, filter) as Promise<TaskCache[]>,

  search: (query: string, filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:search', query, filter) as Promise<TaskCache[]>,

  getReadyTasks: (filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:ready', filter) as Promise<TaskCache[]>,

  getChildren: (parentTaskId: EntityId): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:children', parentTaskId) as Promise<TaskCache[]>,

  getParent: (taskId: EntityId): Promise<TaskCache | null> =>
    ipcRenderer.invoke('task:parent', taskId) as Promise<TaskCache | null>,

  // State management
  updateState: (taskId: EntityId, stateId: string): Promise<TaskCache> =>
    ipcRenderer.invoke('task:updateState', taskId, stateId) as Promise<TaskCache>,

  updatePriority: (taskId: EntityId, priority: TaskPriority): Promise<TaskCache> =>
    ipcRenderer.invoke('task:updatePriority', taskId, priority) as Promise<TaskCache>,

  togglePin: (taskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:togglePin', taskId) as Promise<void>,

  // Relationships - Blockers
  addBlocker: (taskId: EntityId, blockerTaskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:addBlocker', taskId, blockerTaskId) as Promise<void>,

  removeBlocker: (taskId: EntityId, blockerTaskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:removeBlocker', taskId, blockerTaskId) as Promise<void>,

  getBlockers: (taskId: EntityId): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getBlockers', taskId) as Promise<TaskCache[]>,

  getBlockedBy: (taskId: EntityId): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getBlockedBy', taskId) as Promise<TaskCache[]>,

  // Relationships - Discovery
  addDiscoveredFrom: (taskId: EntityId, sourceTaskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:addDiscoveredFrom', taskId, sourceTaskId) as Promise<void>,

  removeDiscoveredFrom: (taskId: EntityId, sourceTaskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('task:removeDiscoveredFrom', taskId, sourceTaskId) as Promise<void>,

  getDiscoveredFrom: (taskId: EntityId): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getDiscoveredFrom', taskId) as Promise<TaskCache[]>,

  getExposed: (sourceTaskId: EntityId): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getExposed', sourceTaskId) as Promise<TaskCache[]>,

  // Board positions (for custom Kanban boards)
  setBoardPosition: (input: {
    taskId: EntityId;
    projectId: EntityId;
    boardId: string;
    columnId: string;
    position: number;
  }): Promise<void> => ipcRenderer.invoke('task:setBoardPosition', input) as Promise<void>,

  removeBoardPosition: (taskId: EntityId, boardId: string): Promise<void> =>
    ipcRenderer.invoke('task:removeBoardPosition', taskId, boardId) as Promise<void>,

  getBoardPositions: (
    projectId: EntityId,
    boardId: string
  ): Promise<{ taskId: string; columnId: string | null; position: number }[]> =>
    ipcRenderer.invoke('task:getBoardPositions', projectId, boardId) as Promise<
      { taskId: string; columnId: string | null; position: number }[]
    >,

  // Event listeners
  onCreated: (
    callback: (data: { task: TaskCache; projectId: EntityId; folderId: EntityId | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: EntityId; folderId: EntityId | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task.created', listener);
    return () => {
      ipcRenderer.removeListener('task.created', listener);
    };
  },

  onUpdated: (
    callback: (data: { task: TaskCache; projectId: EntityId; updates: UpdateTaskInput }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: EntityId; updates: UpdateTaskInput }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:updated', listener);
    return () => {
      ipcRenderer.removeListener('task:updated', listener);
    };
  },

  onSynced: (callback: (data: { task: TaskCache }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { task: TaskCache }): void => {
      callback(data);
    };
    ipcRenderer.on('task.modified', listener);
    return () => {
      ipcRenderer.removeListener('task.modified', listener);
    };
  },

  onDeleted: (
    callback: (data: { taskId: EntityId; projectId: EntityId; folderId: EntityId | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; projectId: EntityId; folderId: EntityId | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task.deleted', listener);
    return () => {
      ipcRenderer.removeListener('task.deleted', listener);
    };
  },

  onMoved: (
    callback: (data: {
      taskId: EntityId;
      oldFolderId: EntityId | null;
      newFolderId: EntityId | null;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; oldFolderId: EntityId | null; newFolderId: EntityId | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:moved', listener);
    return () => {
      ipcRenderer.removeListener('task:moved', listener);
    };
  },

  onPermanentDeleted: (callback: (taskId: EntityId) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, taskId: EntityId): void => {
      callback(taskId);
    };
    ipcRenderer.on('task:permanentDeleted', listener);
    return () => {
      ipcRenderer.removeListener('task:permanentDeleted', listener);
    };
  },

  onStateChanged: (
    callback: (data: { task: TaskCache; projectId: EntityId; newStateId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: EntityId; newStateId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:stateChanged', listener);
    return () => {
      ipcRenderer.removeListener('task:stateChanged', listener);
    };
  },

  onPriorityChanged: (
    callback: (data: { task: TaskCache; projectId: EntityId; newPriority: TaskPriority }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: EntityId; newPriority: TaskPriority }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:priorityChanged', listener);
    return () => {
      ipcRenderer.removeListener('task:priorityChanged', listener);
    };
  },

  onBlockerAdded: (
    callback: (data: { taskId: EntityId; blockerTaskId: EntityId; task: TaskCache }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; blockerTaskId: EntityId; task: TaskCache }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:blockerAdded', listener);
    return () => {
      ipcRenderer.removeListener('task:blockerAdded', listener);
    };
  },

  onBlockerRemoved: (
    callback: (data: { taskId: EntityId; blockerTaskId: EntityId; task: TaskCache }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; blockerTaskId: EntityId; task: TaskCache }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:blockerRemoved', listener);
    return () => {
      ipcRenderer.removeListener('task:blockerRemoved', listener);
    };
  },

  onDiscoveredFromAdded: (
    callback: (data: { taskId: EntityId; sourceTaskId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; sourceTaskId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:discoveredFromAdded', listener);
    return () => {
      ipcRenderer.removeListener('task:discoveredFromAdded', listener);
    };
  },

  onDiscoveredFromRemoved: (
    callback: (data: { taskId: EntityId; sourceTaskId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; sourceTaskId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:discoveredFromRemoved', listener);
    return () => {
      ipcRenderer.removeListener('task:discoveredFromRemoved', listener);
    };
  },

  onPinned: (callback: (data: { taskId: EntityId; pinned: boolean }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; pinned: boolean }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:pinned', listener);
    return () => {
      ipcRenderer.removeListener('task:pinned', listener);
    };
  },

  onMovedToProject: (
    callback: (data: { task: TaskCache; oldProjectId: EntityId; newProjectId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; oldProjectId: EntityId; newProjectId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:movedToProject', listener);
    return () => {
      ipcRenderer.removeListener('task:movedToProject', listener);
    };
  },

  onBoardPositionChanged: (
    callback: (data: {
      taskId: EntityId;
      projectId: EntityId;
      boardId: string;
      columnId: string;
      position: number;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        taskId: EntityId;
        projectId: EntityId;
        boardId: string;
        columnId: string;
        position: number;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:boardPositionChanged', listener);
    return () => {
      ipcRenderer.removeListener('task:boardPositionChanged', listener);
    };
  },

  onBoardPositionRemoved: (
    callback: (data: { taskId: EntityId; boardId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: EntityId; boardId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:boardPositionRemoved', listener);
    return () => {
      ipcRenderer.removeListener('task:boardPositionRemoved', listener);
    };
  },

  /** Fire-and-forget signal that a task was opened in the UI. Drives task.opened event. */
  signalOpened: (taskId: string): void => {
    ipcRenderer.send('task:opened', taskId);
  },
};
