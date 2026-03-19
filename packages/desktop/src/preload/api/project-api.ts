/**
 * Project-related API: project CRUD, state/type configuration
 */

import { ipcRenderer } from 'electron';
import type {
  UUID,
  CreateProjectInput,
  UpdateProjectInput,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
} from '@notecove/shared';

// Re-export types for convenience
export interface ProjectCache {
  id: UUID;
  name: string;
  description: string | null;
  slugPrefix: string;
  sdId: UUID;
  defaultFolderId: UUID | null;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
  taskCount: number;
  openTaskCount: number;
  fieldVisibility: Required<TaskFieldVisibilityConfig>;
}

export const projectApi = {
  // CRUD operations
  create: (input: CreateProjectInput): Promise<ProjectCache> =>
    ipcRenderer.invoke('project:create', input) as Promise<ProjectCache>,

  get: (projectId: UUID): Promise<ProjectCache | null> =>
    ipcRenderer.invoke('project:get', projectId) as Promise<ProjectCache | null>,

  getBySlug: (sdId: UUID, slugPrefix: string): Promise<ProjectCache | null> =>
    ipcRenderer.invoke('project:getBySlug', sdId, slugPrefix) as Promise<ProjectCache | null>,

  update: (projectId: UUID, updates: UpdateProjectInput): Promise<ProjectCache> =>
    ipcRenderer.invoke('project:update', projectId, updates) as Promise<ProjectCache>,

  delete: (projectId: UUID): Promise<void> =>
    ipcRenderer.invoke('project:delete', projectId) as Promise<void>,

  restore: (projectId: UUID): Promise<ProjectCache> =>
    ipcRenderer.invoke('project:restore', projectId) as Promise<ProjectCache>,

  purge: (projectId: UUID): Promise<number> =>
    ipcRenderer.invoke('project:purge', projectId) as Promise<number>,

  // Query operations
  list: (includeDeleted?: boolean): Promise<ProjectCache[]> =>
    ipcRenderer.invoke('project:list', includeDeleted) as Promise<ProjectCache[]>,

  listBySd: (sdId: UUID, includeDeleted?: boolean): Promise<ProjectCache[]> =>
    ipcRenderer.invoke('project:listBySd', sdId, includeDeleted) as Promise<ProjectCache[]>,

  reorder: (sdId: UUID, projectIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorder', sdId, projectIds) as Promise<void>,

  // State configuration
  getStates: (projectId: UUID): Promise<StateConfig[]> =>
    ipcRenderer.invoke('project:getStates', projectId) as Promise<StateConfig[]>,

  addState: (projectId: UUID, state: Omit<StateConfig, 'order'>): Promise<StateConfig> =>
    ipcRenderer.invoke('project:addState', projectId, state) as Promise<StateConfig>,

  updateState: (
    projectId: UUID,
    stateId: string,
    updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
  ): Promise<StateConfig> =>
    ipcRenderer.invoke('project:updateState', projectId, stateId, updates) as Promise<StateConfig>,

  removeState: (projectId: UUID, stateId: string): Promise<void> =>
    ipcRenderer.invoke('project:removeState', projectId, stateId) as Promise<void>,

  reorderStates: (projectId: UUID, stateIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorderStates', projectId, stateIds) as Promise<void>,

  // Type configuration
  getTypes: (projectId: UUID): Promise<TypeConfig[]> =>
    ipcRenderer.invoke('project:getTypes', projectId) as Promise<TypeConfig[]>,

  addType: (projectId: UUID, type: Omit<TypeConfig, 'order'>): Promise<TypeConfig> =>
    ipcRenderer.invoke('project:addType', projectId, type) as Promise<TypeConfig>,

  updateType: (
    projectId: UUID,
    typeId: string,
    updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>
  ): Promise<TypeConfig> =>
    ipcRenderer.invoke('project:updateType', projectId, typeId, updates) as Promise<TypeConfig>,

  removeType: (projectId: UUID, typeId: string): Promise<void> =>
    ipcRenderer.invoke('project:removeType', projectId, typeId) as Promise<void>,

  reorderTypes: (projectId: UUID, typeIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorderTypes', projectId, typeIds) as Promise<void>,

  // Board configuration
  getBoards: (projectId: UUID): Promise<KanbanBoardConfig[]> =>
    ipcRenderer.invoke('project:getBoards', projectId) as Promise<KanbanBoardConfig[]>,

  getBoard: (projectId: UUID, boardId: string): Promise<KanbanBoardConfig | null> =>
    ipcRenderer.invoke('project:getBoard', projectId, boardId) as Promise<KanbanBoardConfig | null>,

  addBoard: (projectId: UUID, board: KanbanBoardConfig): Promise<void> =>
    ipcRenderer.invoke('project:addBoard', projectId, board) as Promise<void>,

  updateBoard: (
    projectId: UUID,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id'>>
  ): Promise<KanbanBoardConfig> =>
    ipcRenderer.invoke(
      'project:updateBoard',
      projectId,
      boardId,
      updates
    ) as Promise<KanbanBoardConfig>,

  deleteBoard: (projectId: UUID, boardId: string): Promise<void> =>
    ipcRenderer.invoke('project:deleteBoard', projectId, boardId) as Promise<void>,

  // Field visibility configuration
  getFieldVisibility: (projectId: UUID): Promise<Required<TaskFieldVisibilityConfig>> =>
    ipcRenderer.invoke(
      'project:getFieldVisibility',
      projectId
    ) as Promise<Required<TaskFieldVisibilityConfig>>,

  setFieldVisibility: (
    projectId: UUID,
    field: keyof TaskFieldVisibilityConfig,
    visible: boolean
  ): Promise<Required<TaskFieldVisibilityConfig>> =>
    ipcRenderer.invoke(
      'project:setFieldVisibility',
      projectId,
      field,
      visible
    ) as Promise<Required<TaskFieldVisibilityConfig>>,

  // Window management
  openWindow: (projectId: UUID): Promise<void> =>
    ipcRenderer.invoke('project:openWindow', projectId) as Promise<void>,

  openWindowWithTask: (projectId: UUID, taskId: UUID): Promise<void> =>
    ipcRenderer.invoke('project:openWindowWithTask', projectId, taskId) as Promise<void>,

  closeWindow: (projectId: UUID): Promise<void> =>
    ipcRenderer.invoke('project:closeWindow', projectId) as Promise<void>,

  getViewMode: (projectId: UUID): Promise<'kanban' | 'list'> =>
    ipcRenderer.invoke('project:getViewMode', projectId) as Promise<'kanban' | 'list'>,

  setViewMode: (projectId: UUID, viewMode: 'kanban' | 'list'): Promise<void> =>
    ipcRenderer.invoke('project:setViewMode', projectId, viewMode) as Promise<void>,

  // Event listeners
  onCreated: (callback: (data: { project: ProjectCache; sdId: UUID }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project: ProjectCache; sdId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:created', listener);
    return () => {
      ipcRenderer.removeListener('project:created', listener);
    };
  },

  onUpdated: (
    callback: (data: { project: ProjectCache; sdId: UUID; updates: UpdateProjectInput }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project: ProjectCache; sdId: UUID; updates: UpdateProjectInput }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:updated', listener);
    return () => {
      ipcRenderer.removeListener('project:updated', listener);
    };
  },

  onDeleted: (callback: (data: { projectId: UUID; sdId: UUID }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; sdId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:deleted', listener);
    return () => {
      ipcRenderer.removeListener('project:deleted', listener);
    };
  },

  onRestored: (callback: (data: { project: ProjectCache; sdId: UUID }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project: ProjectCache; sdId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:restored', listener);
    return () => {
      ipcRenderer.removeListener('project:restored', listener);
    };
  },

  onPurged: (
    callback: (data: { projectId: UUID; sdId: UUID; deletedTaskCount: number }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; sdId: UUID; deletedTaskCount: number }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:purged', listener);
    return () => {
      ipcRenderer.removeListener('project:purged', listener);
    };
  },

  onReordered: (callback: (data: { sdId: UUID; projectIds: string[] }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: UUID; projectIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:reordered', listener);
    return () => {
      ipcRenderer.removeListener('project:reordered', listener);
    };
  },

  onStateAdded: (
    callback: (data: { projectId: UUID; state: StateConfig }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; state: StateConfig }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:stateAdded', listener);
    return () => {
      ipcRenderer.removeListener('project:stateAdded', listener);
    };
  },

  onStateUpdated: (
    callback: (data: {
      projectId: UUID;
      state: StateConfig;
      updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: UUID;
        state: StateConfig;
        updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:stateUpdated', listener);
    return () => {
      ipcRenderer.removeListener('project:stateUpdated', listener);
    };
  },

  onStateRemoved: (
    callback: (data: { projectId: UUID; stateId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; stateId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:stateRemoved', listener);
    return () => {
      ipcRenderer.removeListener('project:stateRemoved', listener);
    };
  },

  onStatesReordered: (
    callback: (data: { projectId: UUID; stateIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; stateIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:statesReordered', listener);
    return () => {
      ipcRenderer.removeListener('project:statesReordered', listener);
    };
  },

  onTypeAdded: (callback: (data: { projectId: UUID; type: TypeConfig }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; type: TypeConfig }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typeAdded', listener);
    return () => {
      ipcRenderer.removeListener('project:typeAdded', listener);
    };
  },

  onTypeUpdated: (
    callback: (data: {
      projectId: UUID;
      type: TypeConfig;
      updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: UUID;
        type: TypeConfig;
        updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typeUpdated', listener);
    return () => {
      ipcRenderer.removeListener('project:typeUpdated', listener);
    };
  },

  onTypeRemoved: (callback: (data: { projectId: UUID; typeId: string }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; typeId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typeRemoved', listener);
    return () => {
      ipcRenderer.removeListener('project:typeRemoved', listener);
    };
  },

  onTypesReordered: (
    callback: (data: { projectId: UUID; typeIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; typeIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typesReordered', listener);
    return () => {
      ipcRenderer.removeListener('project:typesReordered', listener);
    };
  },

  onBoardAdded: (
    callback: (data: { projectId: UUID; board: KanbanBoardConfig }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; board: KanbanBoardConfig }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:boardAdded', listener);
    return () => {
      ipcRenderer.removeListener('project:boardAdded', listener);
    };
  },

  onBoardUpdated: (
    callback: (data: {
      projectId: UUID;
      board: KanbanBoardConfig;
      updates: Partial<Omit<KanbanBoardConfig, 'id'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: UUID;
        board: KanbanBoardConfig;
        updates: Partial<Omit<KanbanBoardConfig, 'id'>>;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:boardUpdated', listener);
    return () => {
      ipcRenderer.removeListener('project:boardUpdated', listener);
    };
  },

  onBoardDeleted: (
    callback: (data: { projectId: UUID; boardId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; boardId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:boardDeleted', listener);
    return () => {
      ipcRenderer.removeListener('project:boardDeleted', listener);
    };
  },

  onFieldVisibilityChanged: (
    callback: (data: {
      projectId: UUID;
      fieldVisibility: Required<TaskFieldVisibilityConfig>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; fieldVisibility: Required<TaskFieldVisibilityConfig> }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:fieldVisibilityChanged', listener);
    return () => {
      ipcRenderer.removeListener('project:fieldVisibilityChanged', listener);
    };
  },

  onWindowOpened: (callback: (data: { projectId: UUID }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { projectId: UUID }): void => {
      callback(data);
    };
    ipcRenderer.on('project:windowOpened', listener);
    return () => {
      ipcRenderer.removeListener('project:windowOpened', listener);
    };
  },

  onWindowClosed: (callback: (data: { projectId: UUID }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { projectId: UUID }): void => {
      callback(data);
    };
    ipcRenderer.on('project:windowClosed', listener);
    return () => {
      ipcRenderer.removeListener('project:windowClosed', listener);
    };
  },

  onViewModeChanged: (
    callback: (data: { projectId: UUID; viewMode: 'kanban' | 'list' }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; viewMode: 'kanban' | 'list' }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:viewModeChanged', listener);
    return () => {
      ipcRenderer.removeListener('project:viewModeChanged', listener);
    };
  },

  onSelectTask: (callback: (data: { projectId: UUID; taskId: UUID }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: UUID; taskId: UUID }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:selectTask', listener);
    return () => {
      ipcRenderer.removeListener('project:selectTask', listener);
    };
  },
};
