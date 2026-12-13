/**
 * CLI-specific types for API responses
 */

interface TaskSlug {
  short: string;
  full: string;
}

interface TaskState {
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
  projectSlugPrefix?: string;
  sdId?: string;
  stateId: string;
  stateName?: string;
  stateColor?: string;
  state?: TaskState;
  priority?: number;
  typeId?: string;
  typeIds?: string[];
  typeNames?: string[];
  folderId?: string;
  folderPath?: string;
  parentTaskId?: string;
  assigneeId?: string | null;
  description?: string;
  contentJson?: unknown;
  contentText?: string;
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

/** How comment text passed to `comments add|reply` is interpreted. */
export type CommentInputFormat = 'markdown' | 'prosemirror';

interface CommentReplyResponse {
  id: string;
  threadId: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  content: string;
  /** Serialized ProseMirror doc; only present with --fields contentJson (null for legacy comments) */
  contentJson?: string | null;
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
  /** Serialized ProseMirror doc; only present with --fields contentJson (null for legacy comments) */
  contentJson?: string | null;
  created: number;
  modified: number;
  resolved: boolean;
  resolvedBy: string | null;
  resolvedAt: number | null;
  replies: CommentReplyResponse[];
}

interface StateConfig {
  id: string;
  name: string;
  color: string;
  isTerminal: boolean;
  order: number;
}

interface TypeConfig {
  id: string;
  name: string;
  icon?: string;
  order: number;
}

interface ColumnResponse {
  id: string;
  name: string;
  /** state-based boards: the project state this column shows */
  stateId?: string;
  /** custom boards: JSON-encoded KanbanColumnFilter string */
  filter?: string;
  /** JSON-encoded column sort ({criteria: [...]}); absent means manual order */
  sort?: string;
  color?: string;
  order: number;
}

export interface BoardResponse {
  id: string;
  name: string;
  boardType: 'state-based' | 'custom';
  columns: ColumnResponse[];
}

/** Response of PATCH /cli/projects/:slugPrefix (fields depend on the operation) */
export interface ProjectChangeResponse {
  success: boolean;
  board?: BoardResponse;
  column?: ColumnResponse;
  warnings?: string[];
  project?: ProjectResponse;
  fieldVisibility?: Record<string, boolean>;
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
  description: string | null;
  fieldVisibility: Record<string, boolean>;
}

/** Response of GET /cli/projects/:slugPrefix: the list shape plus states/types/boards. */
export interface ProjectShowResponse extends ProjectResponse {
  states: StateConfig[];
  types: TypeConfig[];
  boards: BoardResponse[];
}

/** Response shape for folder list/create, and the base of FolderShowResponse. */
export interface FolderResponse {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
  noteCount: number;
  taskCount: number;
  childCount: number;
  path: string;
}

/** Response of GET /cli/folders/:id (show) and the pre-delete fetch in delete: adds children. */
export interface FolderShowResponse extends FolderResponse {
  children: Array<{ id: string; name: string; order: number }>;
}

/** Response of PATCH /cli/folders/:id (rename) and POST /cli/folders/:id/move (move): no counts. */
export interface FolderMutationResponse {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
  path: string;
}
