/**
 * Task-related Electron API Types
 */

/** Task cache data from repository */
export interface TaskCache {
  id: string;
  title: string;
  sdId: string;
  folderId: string | null;
  created: number;
  modified: number;
  deleted: boolean;
  pinned: boolean;
  projectId: string;
  stateId: string;
  priority: 1 | 2 | 3 | 4 | 5;
  typeId: string | null;
  typeIds: string[];
  parentTaskId: string | null;
  position: string | null;
  listPosition: string | null;
  folderListPosition: string | null;
  contentPreview: string;
  stateName: string;
  stateColor: string;
  isTerminal: boolean;
  typeNames: string[];
  childCount: number;
  hasGrandchildren: boolean;
  hasGreatGrandchildren: boolean;
  hasUncompletedBlockers: boolean;
  blockerCount: number;
  discoveredFromCount: number;
  commentCount: number;
  projectSlugPrefix: string;
  assigneeId: string | null;
  slug: {
    full: string;
    short: string;
    uniquePrefix: string;
    rest: string;
  };
}

/** Task filter options */
export interface TaskFilter {
  projectId?: string;
  stateId?: string;
  stateIds?: string[];
  folderId?: string | null;
  includeFolderDescendants?: boolean;
  parentTaskId?: string | null;
  priority?: 1 | 2 | 3 | 4 | 5;
  minPriority?: 1 | 2 | 3 | 4 | 5;
  typeId?: string | null;
  isTerminal?: boolean;
  hasBlockers?: boolean;
  createdAfter?: number;
  createdBefore?: number;
  modifiedAfter?: number;
  modifiedBefore?: number;
  deleted?: boolean;
  sdId?: string;
  limit?: number;
  tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] } | undefined;
}

/** Task API operations */
export interface TaskAPI {
  create: (input: {
    title: string;
    projectId: string;
    id?: string;
    folderId?: string | null;
    priority?: 1 | 2 | 3 | 4 | 5;
    typeId?: string | null;
    parentTaskId?: string | null;
  }) => Promise<TaskCache>;
  get: (taskId: string) => Promise<TaskCache | null>;
  getBySlug: (
    projectSlugPrefix: string,
    partialId: string
  ) => Promise<{ task: TaskCache; exactMatch: boolean } | null>;
  update: (
    taskId: string,
    updates: {
      title?: string;
      folderId?: string | null;
      stateId?: string;
      priority?: 1 | 2 | 3 | 4 | 5;
      typeId?: string | null;
      typeIds?: string[];
      projectId?: string;
      parentTaskId?: string | null;
      position?: string | null;
      listPosition?: string | null;
      assigneeId?: string | null;
    }
  ) => Promise<TaskCache>;
  delete: (taskId: string) => Promise<void>;
  list: (filter?: TaskFilter) => Promise<TaskCache[]>;
  listByProject: (
    projectId: string,
    filter?: Omit<TaskFilter, 'projectId'>
  ) => Promise<TaskCache[]>;
  search: (query: string, filter?: TaskFilter) => Promise<TaskCache[]>;
  getReadyTasks: (filter?: TaskFilter) => Promise<TaskCache[]>;
  getChildren: (parentTaskId: string) => Promise<TaskCache[]>;
  getParent: (taskId: string) => Promise<TaskCache | null>;
  updateState: (taskId: string, stateId: string) => Promise<TaskCache>;
  updatePriority: (taskId: string, priority: 1 | 2 | 3 | 4 | 5) => Promise<TaskCache>;
  addBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
  removeBlocker: (taskId: string, blockerTaskId: string) => Promise<void>;
  getBlockers: (taskId: string) => Promise<TaskCache[]>;
  getBlockedBy: (taskId: string) => Promise<TaskCache[]>;
  addDiscoveredFrom: (taskId: string, sourceTaskId: string) => Promise<void>;
  removeDiscoveredFrom: (taskId: string, sourceTaskId: string) => Promise<void>;
  getDiscoveredFrom: (taskId: string) => Promise<TaskCache[]>;
  getExposed: (sourceTaskId: string) => Promise<TaskCache[]>;
  setBoardPosition: (input: {
    taskId: string;
    projectId: string;
    boardId: string;
    columnId: string;
    position: number;
  }) => Promise<void>;
  removeBoardPosition: (taskId: string, boardId: string) => Promise<void>;
  getBoardPositions: (
    projectId: string,
    boardId: string
  ) => Promise<Array<{ taskId: string; columnId: string | null; position: number }>>;
  onCreated: (
    callback: (data: { task: TaskCache; projectId: string; folderId: string | null }) => void
  ) => () => void;
  onSynced: (callback: (data: { task: TaskCache }) => void) => () => void;
  onUpdated: (
    callback: (data: {
      task: TaskCache;
      projectId: string;
      updates: {
        title?: string;
        folderId?: string | null;
        stateId?: string;
        priority?: 1 | 2 | 3 | 4 | 5;
        typeId?: string | null;
        projectId?: string;
        parentTaskId?: string | null;
      };
    }) => void
  ) => () => void;
  onDeleted: (
    callback: (data: { taskId: string; projectId: string; folderId: string | null }) => void
  ) => () => void;
  onStateChanged: (
    callback: (data: { task: TaskCache; projectId: string; newStateId: string }) => void
  ) => () => void;
  onPriorityChanged: (
    callback: (data: { task: TaskCache; projectId: string; newPriority: 1 | 2 | 3 | 4 | 5 }) => void
  ) => () => void;
  onBlockerAdded: (
    callback: (data: { taskId: string; blockerTaskId: string; task: TaskCache }) => void
  ) => () => void;
  onBlockerRemoved: (
    callback: (data: { taskId: string; blockerTaskId: string; task: TaskCache }) => void
  ) => () => void;
  onDiscoveredFromAdded: (
    callback: (data: { taskId: string; sourceTaskId: string }) => void
  ) => () => void;
  onDiscoveredFromRemoved: (
    callback: (data: { taskId: string; sourceTaskId: string }) => void
  ) => () => void;
  togglePin: (taskId: string) => Promise<void>;
  onPinned: (callback: (data: { taskId: string; pinned: boolean }) => void) => () => void;
}
