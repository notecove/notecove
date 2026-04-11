/**
 * NoteCove Event System — Type Definitions
 *
 * Defines the NotecoveEvent envelope and typed payload interfaces
 * for all event types in the dot-syntax taxonomy.
 */

// ---------------------------------------------------------------------------
// Core envelope
// ---------------------------------------------------------------------------

export interface NotecoveEventItem {
  type: 'note' | 'task' | 'folder' | 'project' | 'smart_folder';
  id: string;
  slug?: string;
}

/**
 * Universal event envelope emitted on the EventBus and delivered over SSE.
 *
 * `source` distinguishes mutations performed locally (CLI/UI) from mutations
 * that arrived via cross-instance activity-sync.
 */
export interface NotecoveEvent<T extends Record<string, unknown> = Record<string, unknown>> {
  /** UUID — idempotency key */
  id: string;
  /** Monotonic sequence number assigned by EventBus at emit time. Used as SSE id: cursor for replay. */
  seq?: number;
  /** Dot-syntax event type e.g. "task.state_changed" */
  type: string;
  /** ISO 8601 timestamp */
  timestamp: string;
  /** Origin: local mutation or arrived via sync */
  source: 'local' | 'sync';
  item: NotecoveEventItem;
  payload: T;
}

// ---------------------------------------------------------------------------
// Payload types per event
// ---------------------------------------------------------------------------

export interface NoteCreatedPayload {
  title: string;
  folderId: string | null;
  sdId: string;
}

export interface NoteModifiedPayload {
  title?: string;
  folderId?: string | null;
  pinned?: boolean;
}

export interface NoteDeletedPayload {
  sdId: string;
  folderId?: string | null;
}

export interface TaskCreatedPayload {
  title: string;
  projectId: string | null;
  folderId: string | null;
}

export interface TaskModifiedPayload {
  title?: string;
  projectId?: string | null;
  folderId?: string | null;
}

export interface TaskStateChangedPayload {
  from: string;
  to: string;
}

export interface TaskDeletedPayload {
  projectId?: string | null;
  folderId?: string | null;
}

export interface FolderUpdatedPayload {
  sdId: string;
  operation: 'create' | 'rename' | 'move' | 'delete';
  folderId: string;
}

export interface ProjectCreatedPayload {
  sdId: string;
  project: Record<string, unknown>;
}

export interface ProjectModifiedPayload {
  sdId: string;
  projectId: string;
}

export interface ProjectDeletedPayload {
  sdId: string;
  projectId: string;
}

export interface SmartFolderUpdatedPayload {
  sdId: string;
  operation: 'create' | 'modify' | 'delete';
  smartFolderId: string;
}

export interface SmartFolderItemMatchedPayload {
  smart_folder: { id: string; slug?: string; name: string };
  item: { type: 'note' | 'task'; id: string; slug?: string };
}

export type SmartFolderItemUnmatchedPayload = SmartFolderItemMatchedPayload;

export interface SyncCompletedPayload {
  sdId: string;
  instanceId: string;
}

export interface StorageDirUpdatedPayload {
  sdId: string;
  operation: 'create' | 'rename' | 'delete';
}

export interface CommentThreadAddedPayload {
  itemId: string;
  threadId: string;
}

export interface CommentReplyAddedPayload {
  itemId: string;
  threadId: string;
  replyId: string;
}

export interface CommentThreadUpdatedPayload {
  itemId: string;
  threadId: string;
}

// ---------------------------------------------------------------------------
// Typed event map (informational — used for documentation and future helpers)
// ---------------------------------------------------------------------------

export interface NotecoveEventPayloadMap {
  'note.created': NoteCreatedPayload;
  'note.modified': NoteModifiedPayload;
  'note.deleted': NoteDeletedPayload;
  'task.created': TaskCreatedPayload;
  'task.modified': TaskModifiedPayload;
  'task.state_changed': TaskStateChangedPayload;
  'task.deleted': TaskDeletedPayload;
  'folder.updated': FolderUpdatedPayload;
  'project.created': ProjectCreatedPayload;
  'project.modified': ProjectModifiedPayload;
  'project.deleted': ProjectDeletedPayload;
  'project.restored': ProjectModifiedPayload;
  'smart_folder.updated': SmartFolderUpdatedPayload;
  'smart_folder.item_matched': SmartFolderItemMatchedPayload;
  'smart_folder.item_unmatched': SmartFolderItemUnmatchedPayload;
  'sync.completed': SyncCompletedPayload;
  'storage_dir.updated': StorageDirUpdatedPayload;
  'comment.thread_added': CommentThreadAddedPayload;
  'comment.reply_added': CommentReplyAddedPayload;
  'comment.thread_updated': CommentThreadUpdatedPayload;
}

/** All valid event type strings */
export type NotecoveEventType = keyof NotecoveEventPayloadMap;
