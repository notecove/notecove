/**
 * Task-related API: task CRUD, state management, relationships
 */

import { ipcRenderer } from 'electron';
import type {
  UUID,
  CreateTaskInput,
  UpdateTaskInput,
  TaskPriority,
  FormattedSlug,
} from '@notecove/shared';

// Re-export types from task-repository for convenience
interface TaskCache {
  id: UUID;
  title: string;
  sdId: UUID;
  folderId: UUID | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  projectId: UUID;
  stateId: string;
  priority: TaskPriority;
  typeId: string | null;
  color: string | null;
  parentTaskId: UUID | null;
  position: number | null;
  contentPreview: string;
  stateName: string;
  stateColor: string;
  isTerminal: boolean;
  typeName: string | null;
  childCount: number;
  hasGrandchildren: boolean;
  hasGreatGrandchildren: boolean;
  hasUncompletedBlockers: boolean;
  projectSlugPrefix: string;
  slug: FormattedSlug;
}

interface TaskFilter {
  projectId?: UUID;
  stateId?: string;
  stateIds?: string[];
  folderId?: UUID | null;
  includeFolderDescendants?: boolean;
  parentTaskId?: UUID | null;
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
  sdId?: UUID;
  limit?: number;
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] };
}

export const taskApi = {
  // CRUD operations
  create: (input: CreateTaskInput): Promise<TaskCache> =>
    ipcRenderer.invoke('task:create', input) as Promise<TaskCache>,

  get: (taskId: UUID): Promise<TaskCache | null> =>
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

  update: (taskId: UUID, updates: UpdateTaskInput): Promise<TaskCache> =>
    ipcRenderer.invoke('task:update', taskId, updates) as Promise<TaskCache>,

  delete: (taskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:delete', taskId) as Promise<void>,

  move: (taskId: UUID, newFolderId: string | null): Promise<void> =>
    ipcRenderer.invoke('task:move', taskId, newFolderId) as Promise<void>,

  moveToProject: (
    taskId: UUID,
    targetProjectId: UUID,
    overrides?: { stateId?: string; typeId?: string | null }
  ): Promise<TaskCache> =>
    ipcRenderer.invoke(
      'task:moveToProject',
      taskId,
      targetProjectId,
      overrides
    ) as Promise<TaskCache>,

  permanentDelete: (taskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:permanentDelete', taskId) as Promise<void>,

  emptyTrash: (sdId: UUID): Promise<number> =>
    ipcRenderer.invoke('task:emptyTrash', sdId) as Promise<number>,

  getDeletedTaskCount: (sdId: UUID): Promise<number> =>
    ipcRenderer.invoke('task:getDeletedTaskCount', sdId) as Promise<number>,

  // Query operations
  list: (filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:list', filter) as Promise<TaskCache[]>,

  listByProject: (projectId: UUID, filter?: Omit<TaskFilter, 'projectId'>): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:listByProject', projectId, filter) as Promise<TaskCache[]>,

  search: (query: string, filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:search', query, filter) as Promise<TaskCache[]>,

  getReadyTasks: (filter?: TaskFilter): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:ready', filter) as Promise<TaskCache[]>,

  getChildren: (parentTaskId: UUID): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:children', parentTaskId) as Promise<TaskCache[]>,

  getParent: (taskId: UUID): Promise<TaskCache | null> =>
    ipcRenderer.invoke('task:parent', taskId) as Promise<TaskCache | null>,

  // State management
  updateState: (taskId: UUID, stateId: string): Promise<TaskCache> =>
    ipcRenderer.invoke('task:updateState', taskId, stateId) as Promise<TaskCache>,

  updatePriority: (taskId: UUID, priority: TaskPriority): Promise<TaskCache> =>
    ipcRenderer.invoke('task:updatePriority', taskId, priority) as Promise<TaskCache>,

  togglePin: (taskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:togglePin', taskId) as Promise<void>,

  // Relationships - Blockers
  addBlocker: (taskId: UUID, blockerTaskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:addBlocker', taskId, blockerTaskId) as Promise<void>,

  removeBlocker: (taskId: UUID, blockerTaskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:removeBlocker', taskId, blockerTaskId) as Promise<void>,

  getBlockers: (taskId: UUID): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getBlockers', taskId) as Promise<TaskCache[]>,

  getBlockedBy: (taskId: UUID): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getBlockedBy', taskId) as Promise<TaskCache[]>,

  // Relationships - Discovery
  addDiscoveredFrom: (taskId: UUID, sourceTaskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:addDiscoveredFrom', taskId, sourceTaskId) as Promise<void>,

  removeDiscoveredFrom: (taskId: UUID, sourceTaskId: UUID): Promise<void> =>
    ipcRenderer.invoke('task:removeDiscoveredFrom', taskId, sourceTaskId) as Promise<void>,

  getDiscoveredFrom: (taskId: UUID): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getDiscoveredFrom', taskId) as Promise<TaskCache[]>,

  getExposed: (sourceTaskId: UUID): Promise<TaskCache[]> =>
    ipcRenderer.invoke('task:getExposed', sourceTaskId) as Promise<TaskCache[]>,

  // Board positions (for custom Kanban boards)
  setBoardPosition: (input: {
    taskId: UUID;
    projectId: UUID;
    boardId: string;
    columnId: string;
    position: number;
  }): Promise<void> => ipcRenderer.invoke('task:setBoardPosition', input) as Promise<void>,

  removeBoardPosition: (taskId: UUID, boardId: string): Promise<void> =>
    ipcRenderer.invoke('task:removeBoardPosition', taskId, boardId) as Promise<void>,

  getBoardPositions: (
    projectId: UUID,
    boardId: string
  ): Promise<{ taskId: string; columnId: string | null; position: number }[]> =>
    ipcRenderer.invoke('task:getBoardPositions', projectId, boardId) as Promise<
      { taskId: string; columnId: string | null; position: number }[]
    >,

  // Event listeners
  onCreated: (
    callback: (data: { task: TaskCache; projectId: UUID; folderId: UUID | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: UUID; folderId: UUID | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:created', listener);
    return () => {
      ipcRenderer.removeListener('task:created', listener);
    };
  },

  onUpdated: (
    callback: (data: { task: TaskCache; projectId: UUID; updates: UpdateTaskInput }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: UUID; updates: UpdateTaskInput }
    ): void => {
      callback(data);
    };
    console.log('[task-api] Subscribing to task:updated events');
    ipcRenderer.on('task:updated', listener);
    return () => {
      console.log('[task-api] Unsubscribing from task:updated events');
      ipcRenderer.removeListener('task:updated', listener);
    };
  },

  onDeleted: (
    callback: (data: { taskId: UUID; projectId: UUID; folderId: UUID | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; projectId: UUID; folderId: UUID | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:deleted', listener);
    return () => {
      ipcRenderer.removeListener('task:deleted', listener);
    };
  },

  onMoved: (
    callback: (data: { taskId: UUID; oldFolderId: UUID | null; newFolderId: UUID | null }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; oldFolderId: UUID | null; newFolderId: UUID | null }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:moved', listener);
    return () => {
      ipcRenderer.removeListener('task:moved', listener);
    };
  },

  onPermanentDeleted: (callback: (taskId: UUID) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, taskId: UUID): void => {
      callback(taskId);
    };
    ipcRenderer.on('task:permanentDeleted', listener);
    return () => {
      ipcRenderer.removeListener('task:permanentDeleted', listener);
    };
  },

  onStateChanged: (
    callback: (data: { task: TaskCache; projectId: UUID; newStateId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: UUID; newStateId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:stateChanged', listener);
    return () => {
      ipcRenderer.removeListener('task:stateChanged', listener);
    };
  },

  onPriorityChanged: (
    callback: (data: { task: TaskCache; projectId: UUID; newPriority: TaskPriority }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { task: TaskCache; projectId: UUID; newPriority: TaskPriority }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:priorityChanged', listener);
    return () => {
      ipcRenderer.removeListener('task:priorityChanged', listener);
    };
  },

  onBlockerAdded: (
    callback: (data: { taskId: UUID; blockerTaskId: UUID; task: TaskCache }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; blockerTaskId: UUID; task: TaskCache }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:blockerAdded', listener);
    return () => {
      ipcRenderer.removeListener('task:blockerAdded', listener);
    };
  },

  onBlockerRemoved: (
    callback: (data: { taskId: UUID; blockerTaskId: UUID; task: TaskCache }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; blockerTaskId: UUID; task: TaskCache }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:blockerRemoved', listener);
    return () => {
      ipcRenderer.removeListener('task:blockerRemoved', listener);
    };
  },

  onDiscoveredFromAdded: (
    callback: (data: { taskId: UUID; sourceTaskId: UUID }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; sourceTaskId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:discoveredFromAdded', listener);
    return () => {
      ipcRenderer.removeListener('task:discoveredFromAdded', listener);
    };
  },

  onDiscoveredFromRemoved: (
    callback: (data: { taskId: UUID; sourceTaskId: UUID }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; sourceTaskId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:discoveredFromRemoved', listener);
    return () => {
      ipcRenderer.removeListener('task:discoveredFromRemoved', listener);
    };
  },

  onPinned: (callback: (data: { taskId: UUID; pinned: boolean }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { taskId: UUID; pinned: boolean }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('task:pinned', listener);
    return () => {
      ipcRenderer.removeListener('task:pinned', listener);
    };
  },
};
