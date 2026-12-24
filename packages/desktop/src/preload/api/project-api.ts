/**
 * Project-related API: project CRUD, state/type configuration
 */

import { ipcRenderer } from 'electron';
import type {
  EntityId,
  CreateProjectInput,
  UpdateProjectInput,
  StateConfig,
  TypeConfig,
  KanbanBoardConfig,
  TaskFieldVisibilityConfig,
} from '@notecove/shared';

// Re-export types for convenience
interface ProjectCache {
  id: EntityId;
  name: string;
  description: string | null;
  slugPrefix: string;
  sdId: EntityId;
  defaultFolderId: EntityId | null;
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

  get: (projectId: EntityId): Promise<ProjectCache | null> =>
    ipcRenderer.invoke('project:get', projectId) as Promise<ProjectCache | null>,

  getBySlug: (sdId: EntityId, slugPrefix: string): Promise<ProjectCache | null> =>
    ipcRenderer.invoke('project:getBySlug', sdId, slugPrefix) as Promise<ProjectCache | null>,

  update: (projectId: EntityId, updates: UpdateProjectInput): Promise<ProjectCache> =>
    ipcRenderer.invoke('project:update', projectId, updates) as Promise<ProjectCache>,

  delete: (projectId: EntityId): Promise<void> =>
    ipcRenderer.invoke('project:delete', projectId) as Promise<void>,

  restore: (projectId: EntityId): Promise<ProjectCache> =>
    ipcRenderer.invoke('project:restore', projectId) as Promise<ProjectCache>,

  purge: (projectId: EntityId): Promise<number> =>
    ipcRenderer.invoke('project:purge', projectId) as Promise<number>,

  // Query operations
  list: (includeDeleted?: boolean): Promise<ProjectCache[]> =>
    ipcRenderer.invoke('project:list', includeDeleted) as Promise<ProjectCache[]>,

  listBySd: (sdId: EntityId, includeDeleted?: boolean): Promise<ProjectCache[]> =>
    ipcRenderer.invoke('project:listBySd', sdId, includeDeleted) as Promise<ProjectCache[]>,

  reorder: (sdId: EntityId, projectIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorder', sdId, projectIds) as Promise<void>,

  // State configuration
  getStates: (projectId: EntityId): Promise<StateConfig[]> =>
    ipcRenderer.invoke('project:getStates', projectId) as Promise<StateConfig[]>,

  addState: (projectId: EntityId, state: Omit<StateConfig, 'order'>): Promise<StateConfig> =>
    ipcRenderer.invoke('project:addState', projectId, state) as Promise<StateConfig>,

  updateState: (
    projectId: EntityId,
    stateId: string,
    updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>
  ): Promise<StateConfig> =>
    ipcRenderer.invoke('project:updateState', projectId, stateId, updates) as Promise<StateConfig>,

  removeState: (projectId: EntityId, stateId: string): Promise<void> =>
    ipcRenderer.invoke('project:removeState', projectId, stateId) as Promise<void>,

  reorderStates: (projectId: EntityId, stateIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorderStates', projectId, stateIds) as Promise<void>,

  // Type configuration
  getTypes: (projectId: EntityId): Promise<TypeConfig[]> =>
    ipcRenderer.invoke('project:getTypes', projectId) as Promise<TypeConfig[]>,

  addType: (projectId: EntityId, type: Omit<TypeConfig, 'order'>): Promise<TypeConfig> =>
    ipcRenderer.invoke('project:addType', projectId, type) as Promise<TypeConfig>,

  updateType: (
    projectId: EntityId,
    typeId: string,
    updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>
  ): Promise<TypeConfig> =>
    ipcRenderer.invoke('project:updateType', projectId, typeId, updates) as Promise<TypeConfig>,

  removeType: (projectId: EntityId, typeId: string): Promise<void> =>
    ipcRenderer.invoke('project:removeType', projectId, typeId) as Promise<void>,

  reorderTypes: (projectId: EntityId, typeIds: string[]): Promise<void> =>
    ipcRenderer.invoke('project:reorderTypes', projectId, typeIds) as Promise<void>,

  // Board configuration
  getBoards: (projectId: EntityId): Promise<KanbanBoardConfig[]> =>
    ipcRenderer.invoke('project:getBoards', projectId) as Promise<KanbanBoardConfig[]>,

  getBoard: (projectId: EntityId, boardId: string): Promise<KanbanBoardConfig | null> =>
    ipcRenderer.invoke('project:getBoard', projectId, boardId) as Promise<KanbanBoardConfig | null>,

  addBoard: (projectId: EntityId, board: KanbanBoardConfig): Promise<void> =>
    ipcRenderer.invoke('project:addBoard', projectId, board) as Promise<void>,

  updateBoard: (
    projectId: EntityId,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id'>>
  ): Promise<KanbanBoardConfig> =>
    ipcRenderer.invoke(
      'project:updateBoard',
      projectId,
      boardId,
      updates
    ) as Promise<KanbanBoardConfig>,

  deleteBoard: (projectId: EntityId, boardId: string): Promise<void> =>
    ipcRenderer.invoke('project:deleteBoard', projectId, boardId) as Promise<void>,

  // Field visibility configuration
  getFieldVisibility: (projectId: EntityId): Promise<Required<TaskFieldVisibilityConfig>> =>
    ipcRenderer.invoke('project:getFieldVisibility', projectId) as Promise<
      Required<TaskFieldVisibilityConfig>
    >,

  setFieldVisibility: (
    projectId: EntityId,
    field: keyof TaskFieldVisibilityConfig,
    visible: boolean
  ): Promise<Required<TaskFieldVisibilityConfig>> =>
    ipcRenderer.invoke('project:setFieldVisibility', projectId, field, visible) as Promise<
      Required<TaskFieldVisibilityConfig>
    >,

  // Window management
  openWindow: (projectId: EntityId): Promise<void> =>
    ipcRenderer.invoke('project:openWindow', projectId) as Promise<void>,

  openWindowWithTask: (projectId: EntityId, taskId: EntityId): Promise<void> =>
    ipcRenderer.invoke('project:openWindowWithTask', projectId, taskId) as Promise<void>,

  closeWindow: (projectId: EntityId): Promise<void> =>
    ipcRenderer.invoke('project:closeWindow', projectId) as Promise<void>,

  getViewMode: (projectId: EntityId): Promise<'kanban' | 'list'> =>
    ipcRenderer.invoke('project:getViewMode', projectId) as Promise<'kanban' | 'list'>,

  setViewMode: (projectId: EntityId, viewMode: 'kanban' | 'list'): Promise<void> =>
    ipcRenderer.invoke('project:setViewMode', projectId, viewMode) as Promise<void>,

  getSelectedBoardId: (projectId: EntityId): Promise<EntityId | undefined> =>
    ipcRenderer.invoke('project:getSelectedBoardId', projectId) as Promise<EntityId | undefined>,

  setSelectedBoardId: (projectId: EntityId, boardId: EntityId): Promise<void> =>
    ipcRenderer.invoke('project:setSelectedBoardId', projectId, boardId) as Promise<void>,

  // Event listeners
  onCreated: (
    callback: (data: { project: ProjectCache; sdId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project: ProjectCache; sdId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project.created', listener);
    return () => {
      ipcRenderer.removeListener('project.created', listener);
    };
  },

  onUpdated: (
    // CLI-server and remote-sync broadcasts omit project/updates
    callback: (data: {
      project?: ProjectCache;
      sdId: EntityId;
      updates?: UpdateProjectInput;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project?: ProjectCache; sdId: EntityId; updates?: UpdateProjectInput }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project.modified', listener);
    return () => {
      ipcRenderer.removeListener('project.modified', listener);
    };
  },

  onDeleted: (callback: (data: { projectId: EntityId; sdId: EntityId }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; sdId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project.deleted', listener);
    return () => {
      ipcRenderer.removeListener('project.deleted', listener);
    };
  },

  onRestored: (
    callback: (data: { project: ProjectCache; sdId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { project: ProjectCache; sdId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:restored', listener);
    return () => {
      ipcRenderer.removeListener('project:restored', listener);
    };
  },

  onPurged: (
    callback: (data: { projectId: EntityId; sdId: EntityId; deletedTaskCount: number }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; sdId: EntityId; deletedTaskCount: number }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:purged', listener);
    return () => {
      ipcRenderer.removeListener('project:purged', listener);
    };
  },

  onReordered: (
    callback: (data: { sdId: EntityId; projectIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: EntityId; projectIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:reordered', listener);
    return () => {
      ipcRenderer.removeListener('project:reordered', listener);
    };
  },

  onStateAdded: (
    callback: (data: { projectId: EntityId; state: StateConfig }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; state: StateConfig }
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
      projectId: EntityId;
      state: StateConfig;
      updates: Partial<Pick<StateConfig, 'name' | 'color' | 'isTerminal'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: EntityId;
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
    callback: (data: { projectId: EntityId; stateId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; stateId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:stateRemoved', listener);
    return () => {
      ipcRenderer.removeListener('project:stateRemoved', listener);
    };
  },

  onStatesReordered: (
    callback: (data: { projectId: EntityId; stateIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; stateIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:statesReordered', listener);
    return () => {
      ipcRenderer.removeListener('project:statesReordered', listener);
    };
  },

  onTypeAdded: (
    callback: (data: { projectId: EntityId; type: TypeConfig }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; type: TypeConfig }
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
      projectId: EntityId;
      type: TypeConfig;
      updates: Partial<Pick<TypeConfig, 'name' | 'icon'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: EntityId;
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

  onTypeRemoved: (
    callback: (data: { projectId: EntityId; typeId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; typeId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typeRemoved', listener);
    return () => {
      ipcRenderer.removeListener('project:typeRemoved', listener);
    };
  },

  onTypesReordered: (
    callback: (data: { projectId: EntityId; typeIds: string[] }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; typeIds: string[] }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:typesReordered', listener);
    return () => {
      ipcRenderer.removeListener('project:typesReordered', listener);
    };
  },

  onBoardAdded: (
    callback: (data: { projectId: EntityId; board: KanbanBoardConfig }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; board: KanbanBoardConfig }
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
      projectId: EntityId;
      board: KanbanBoardConfig;
      updates: Partial<Omit<KanbanBoardConfig, 'id'>>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        projectId: EntityId;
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
    callback: (data: { projectId: EntityId; boardId: string }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; boardId: string }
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
      projectId: EntityId;
      fieldVisibility: Required<TaskFieldVisibilityConfig>;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; fieldVisibility: Required<TaskFieldVisibilityConfig> }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:fieldVisibilityChanged', listener);
    return () => {
      ipcRenderer.removeListener('project:fieldVisibilityChanged', listener);
    };
  },

  onWindowOpened: (callback: (data: { projectId: EntityId }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { projectId: EntityId }): void => {
      callback(data);
    };
    ipcRenderer.on('project:windowOpened', listener);
    return () => {
      ipcRenderer.removeListener('project:windowOpened', listener);
    };
  },

  onWindowClosed: (callback: (data: { projectId: EntityId }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { projectId: EntityId }): void => {
      callback(data);
    };
    ipcRenderer.on('project:windowClosed', listener);
    return () => {
      ipcRenderer.removeListener('project:windowClosed', listener);
    };
  },

  onViewModeChanged: (
    callback: (data: { projectId: EntityId; viewMode: 'kanban' | 'list' }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; viewMode: 'kanban' | 'list' }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:viewModeChanged', listener);
    return () => {
      ipcRenderer.removeListener('project:viewModeChanged', listener);
    };
  },

  onSelectedBoardChanged: (
    callback: (data: { projectId: EntityId; boardId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; boardId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:selectedBoardChanged', listener);
    return () => {
      ipcRenderer.removeListener('project:selectedBoardChanged', listener);
    };
  },

  onSelectTask: (
    callback: (data: { projectId: EntityId; taskId: EntityId }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { projectId: EntityId; taskId: EntityId }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('project:selectTask', listener);
    return () => {
      ipcRenderer.removeListener('project:selectTask', listener);
    };
  },
};
