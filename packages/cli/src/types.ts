/**
 * CLI-specific types for API responses
 */

export interface TaskSlug {
  short: string;
  full: string;
}

export interface TaskState {
  id: string;
  name: string;
  color: string;
  isTerminal: boolean;
}

export interface TaskResponse {
  id: string;
  title: string;
  slug: TaskSlug;
  projectId: string;
  projectName?: string;
  sdId?: string;
  stateId: string;
  stateName?: string;
  stateColor?: string;
  state?: TaskState;
  priority?: number;
  typeId?: string;
  typeIds?: string[];
  typeName?: string;
  folderId?: string;
  folderPath?: string;
  parentTaskId?: string;
  assigneeId?: string | null;
  description?: string;
  contentJson?: unknown;
  created: number;
  modified: number;
  deleted: boolean;
  childCount?: number;
  blockerCount?: number;
  discoveredFromCount?: number;
}

export interface CreateTaskOptions {
  project?: string;
  state?: string;
  type?: string[];
  priority?: number;
  folder?: string;
  parent?: string;
  block?: string[];
  discoveredFrom?: string;
  content?: string;
  contentFile?: string;
  contentFormat?: 'text' | 'markdown' | 'json';
  assignee?: string;
  json?: boolean;
}

export interface ListTaskOptions {
  project?: string;
  state?: string;
  priority?: number;
  type?: string;
  folder?: string;
  parent?: string;
  limit?: number;
  offset?: number;
  assignee?: string[];
  unassigned?: boolean;
  json?: boolean;
}

export interface ShowTaskOptions {
  json?: boolean;
}

export interface CommentReplyResponse {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  created: number;
  modified: number;
}

export interface CommentThreadResponse {
  id: string;
  noteId: string;
  originalText: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: number | null;
  replies: CommentReplyResponse[];
}

export interface StateConfig {
  id: string;
  name: string;
  color: string;
  isTerminal: boolean;
  order: number;
}

export interface TypeConfig {
  id: string;
  name: string;
  icon?: string;
  order: number;
}

export interface ProjectResponse {
  id: string;
  name: string;
  slugPrefix: string;
  sdId: string;
  defaultFolderId: string | null;
  deleted: boolean;
  created: number;
  modified: number;
  stateCount: number;
  typeCount: number;
  taskCount: number;
  activeTaskCount: number;
  states: StateConfig[];
  types: TypeConfig[];
  description?: string | null;
}
