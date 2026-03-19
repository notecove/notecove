/**
 * Project-related Electron API Types
 */

/** Per-project configurable field visibility */
export interface TaskFieldVisibilityConfig {
  slug?: boolean;
  typeBadge?: boolean;
  tags?: boolean;
  folderPath?: boolean;
  priority?: boolean;
  modifiedTime?: boolean;
  relationships?: boolean;
  discussion?: boolean;
}

/** Project cache data from repository */
export interface ProjectCache {
  id: string;
  name: string;
  description: string | null;
  slugPrefix: string;
  sdId: string;
  defaultFolderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
  taskCount: number;
  openTaskCount: number;
  fieldVisibility: Required<TaskFieldVisibilityConfig>;
}

/** Project state configuration */
export interface StateConfig {
  id: string;
  name: string;
  color: string;
  order: number;
  isTerminal: boolean;
}

/** Project type configuration */
export interface TypeConfig {
  id: string;
  name: string;
  icon?: string;
  order: number;
}

/** Kanban column configuration */
export interface KanbanColumnConfig {
  id: string;
  name: string;
  stateId?: string;
  filter?: string;
  color?: string;
  order: number;
}

/** Kanban board configuration */
export interface KanbanBoardConfig {
  id: string;
  name: string;
  boardType: 'state-based' | 'custom';
  columns: KanbanColumnConfig[];
}

/** Project API operations */
export interface ProjectAPI {
  create: (input: {
    name: string;
    slugPrefix: string;
    sdId: string;
    description?: string | null;
    defaultFolderId?: string | null;
  }) => Promise<ProjectCache>;
  get: (projectId: string) => Promise<ProjectCache | null>;
  getBySlug: (sdId: string, slugPrefix: string) => Promise<ProjectCache | null>;
  update: (
    projectId: string,
    updates: {
      name?: string;
      description?: string | null;
      defaultFolderId?: string | null;
    }
  ) => Promise<ProjectCache>;
  delete: (projectId: string) => Promise<void>;
  restore: (projectId: string) => Promise<ProjectCache>;
  purge: (projectId: string) => Promise<number>;
  list: (includeDeleted?: boolean) => Promise<ProjectCache[]>;
  listBySd: (sdId: string, includeDeleted?: boolean) => Promise<ProjectCache[]>;
  reorder: (sdId: string, projectIds: string[]) => Promise<void>;
  getStates: (projectId: string) => Promise<StateConfig[]>;
  addState: (
    projectId: string,
    state: { id: string; name: string; color: string; isTerminal: boolean }
  ) => Promise<StateConfig>;
  updateState: (
    projectId: string,
    stateId: string,
    updates: { name?: string; color?: string; isTerminal?: boolean }
  ) => Promise<StateConfig>;
  removeState: (projectId: string, stateId: string) => Promise<void>;
  reorderStates: (projectId: string, stateIds: string[]) => Promise<void>;
  getTypes: (projectId: string) => Promise<TypeConfig[]>;
  addType: (
    projectId: string,
    type: { id: string; name: string; icon?: string }
  ) => Promise<TypeConfig>;
  updateType: (
    projectId: string,
    typeId: string,
    updates: { name?: string; icon?: string }
  ) => Promise<TypeConfig>;
  removeType: (projectId: string, typeId: string) => Promise<void>;
  reorderTypes: (projectId: string, typeIds: string[]) => Promise<void>;
  // Board configuration
  getBoards: (projectId: string) => Promise<KanbanBoardConfig[]>;
  getBoard: (projectId: string, boardId: string) => Promise<KanbanBoardConfig | null>;
  addBoard: (projectId: string, board: KanbanBoardConfig) => Promise<void>;
  updateBoard: (
    projectId: string,
    boardId: string,
    updates: Partial<Omit<KanbanBoardConfig, 'id'>>
  ) => Promise<KanbanBoardConfig>;
  deleteBoard: (projectId: string, boardId: string) => Promise<void>;
  // Field visibility configuration
  getFieldVisibility: (projectId: string) => Promise<Required<TaskFieldVisibilityConfig>>;
  setFieldVisibility: (
    projectId: string,
    field: keyof TaskFieldVisibilityConfig,
    visible: boolean
  ) => Promise<Required<TaskFieldVisibilityConfig>>;
  onFieldVisibilityChanged: (
    callback: (data: {
      projectId: string;
      fieldVisibility: Required<TaskFieldVisibilityConfig>;
    }) => void
  ) => () => void;
  onCreated: (callback: (data: { project: ProjectCache; sdId: string }) => void) => () => void;
  onUpdated: (
    callback: (data: {
      project: ProjectCache;
      sdId: string;
      updates: {
        name?: string;
        description?: string | null;
        defaultFolderId?: string | null;
      };
    }) => void
  ) => () => void;
  onDeleted: (callback: (data: { projectId: string; sdId: string }) => void) => () => void;
  onRestored: (callback: (data: { project: ProjectCache; sdId: string }) => void) => () => void;
  onPurged: (
    callback: (data: { projectId: string; sdId: string; deletedTaskCount: number }) => void
  ) => () => void;
  onReordered: (callback: (data: { sdId: string; projectIds: string[] }) => void) => () => void;
  onStateAdded: (callback: (data: { projectId: string; state: StateConfig }) => void) => () => void;
  onStateUpdated: (
    callback: (data: {
      projectId: string;
      state: StateConfig;
      updates: { name?: string; color?: string; isTerminal?: boolean };
    }) => void
  ) => () => void;
  onStateRemoved: (callback: (data: { projectId: string; stateId: string }) => void) => () => void;
  onStatesReordered: (
    callback: (data: { projectId: string; stateIds: string[] }) => void
  ) => () => void;
  onTypeAdded: (callback: (data: { projectId: string; type: TypeConfig }) => void) => () => void;
  onTypeUpdated: (
    callback: (data: {
      projectId: string;
      type: TypeConfig;
      updates: { name?: string; icon?: string };
    }) => void
  ) => () => void;
  onTypeRemoved: (callback: (data: { projectId: string; typeId: string }) => void) => () => void;
  onTypesReordered: (
    callback: (data: { projectId: string; typeIds: string[] }) => void
  ) => () => void;
  // Board events
  onBoardAdded: (
    callback: (data: { projectId: string; board: KanbanBoardConfig }) => void
  ) => () => void;
  onBoardUpdated: (
    callback: (data: {
      projectId: string;
      board: KanbanBoardConfig;
      updates: Partial<Omit<KanbanBoardConfig, 'id'>>;
    }) => void
  ) => () => void;
  onBoardDeleted: (callback: (data: { projectId: string; boardId: string }) => void) => () => void;
}
