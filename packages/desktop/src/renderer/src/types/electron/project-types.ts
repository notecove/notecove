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
  assignee?: boolean;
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
  /** Card sort (JSON, see ColumnSort in @notecove/shared); '' clears it on update */
  sort?: string;
  order: number;
}

/** Kanban board configuration */
export interface KanbanBoardConfig {
  id: string;
  name: string;
  boardType: 'state-based' | 'custom';
  columns: KanbanColumnConfig[];
}
