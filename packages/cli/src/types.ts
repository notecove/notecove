/**
 * CLI-specific types for API responses
 */

export interface TaskSlug {
  short: string;
  full: string;
}

export interface TaskResponse {
  id: string;
  title: string;
  slug: TaskSlug;
  projectId: string;
  projectName?: string;
  stateId: string;
  stateName?: string;
  stateColor?: string;
  priority?: number;
  typeId?: string;
  typeName?: string;
  folderId?: string;
  folderPath?: string;
  parentTaskId?: string;
  description?: string;
  created: number;
  modified: number;
  deleted: boolean;
  childCount?: number;
  blockerCount?: number;
}

export interface CreateTaskOptions {
  type?: string;
  priority?: number;
  folder?: string;
  description?: string;
}

export interface ListTaskOptions {
  state?: string;
  priority?: number;
  limit?: number;
  json?: boolean;
}

export interface ShowTaskOptions {
  json?: boolean;
}
