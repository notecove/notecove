/**
 * Shared types for NoteCove
 */

import type { TaskPriority } from './types/task-types.js';

/**
 * UUID type alias for clarity
 */
export type UUID = string;

/**
 * Per-board task position for custom Kanban boards
 * Stores manual column assignment and position within column
 */
export interface TaskBoardPosition {
  /** Column ID within the board */
  columnId: string;
  /** Position within the column (fractional for insertion between tasks) */
  position: number;
}

/**
 * Note metadata
 *
 * Notes can optionally be tasks (isTask=true), in which case
 * the task-specific fields are meaningful.
 */
export interface NoteMetadata {
  id: UUID;
  created: number; // timestamp
  modified: number; // timestamp
  sdId: UUID; // Storage Directory ID
  folderId: UUID | null; // null for orphan notes
  deleted: boolean;
  pinned: boolean;

  // Task-specific fields (meaningful when isTask=true)
  /** True if this note is a task */
  isTask: boolean;
  /** Task title - stored in metadata for tasks, extracted from content for notes */
  title: string | null;
  /** Project ID - required for tasks, null for regular notes */
  projectId: UUID | null;
  /** State ID from project's state configuration */
  stateId: string | null;
  /** Priority level (1-5) */
  priority: TaskPriority | null;
  /** Type ID from project's type configuration */
  typeId: string | null;
  /** Parent task ID for subtask hierarchy */
  parentTaskId: UUID | null;
  /** Per-board position overrides for custom Kanban boards (boardId -> position) */
  boardPositions: Record<string, TaskBoardPosition> | null;
  /** Position in task list view (fractional index string for lexicographic ordering) */
  listPosition: string | null;
  /** Position in folder list view for unified manual sort (fractional index string) */
  folderListPosition: string | null;
  /** Assignee identifier (e.g. "drew", "@drew", "claude") — free-form string */
  assigneeId: string | null;
}

/**
 * Folder data
 */
export interface FolderData {
  id: UUID;
  name: string;
  parentId: UUID | null; // null for root-level folders
  sdId: string;
  order: number;
  deleted: boolean;
}

/**
 * User information for CRDT metadata
 */
export interface UserInfo {
  userId: UUID;
  username: string;
  timestamp: number;
}

/**
 * Instance information
 */
export interface InstanceInfo {
  instanceId: UUID;
  username: string;
}

/**
 * Storage Directory metadata
 *
 * A Storage Directory (SD) represents a sync directory containing notes and folders.
 * Multiple SDs allow users to have separate collections (e.g., work vs personal).
 */
export interface StorageDir {
  /** Unique identifier for the storage directory */
  id: UUID;

  /** User-visible name for the storage directory */
  name: string;

  /** File system path to the sync directory */
  path: string;

  /** Timestamp when this SD was created */
  created: number;
}

/**
 * Storage Directory creation parameters
 */
export interface CreateStorageDirParams {
  /** User-visible name for the storage directory */
  name: string;

  /** File system path to the sync directory */
  path: string;
}

// Re-export task and project types
export * from './types/task-types.js';
export * from './types/project-types.js';
export * from './types/smart-folder-types.js';
export {
  AttachmentType,
  type ImageAttachment,
  type PDFAttachment,
  type VideoAttachment,
  type FileAttachment,
  type Attachment,
  MIME_TYPE_TO_ATTACHMENT_TYPE,
  ATTACHMENT_TYPE_TO_MIME_TYPES,
  EXTENSION_TO_MIME_TYPE,
  MIME_TYPE_TO_EXTENSION,
  SUPPORTED_EXTENSIONS,
  BLOCKED_EXTENSIONS,
  type FileIconCategory,
  isImageAttachment,
  isPDFAttachment,
  isVideoAttachment,
  isFileAttachment,
  getAttachmentTypeFromMimeType,
  getAttachmentTypeFromExtension,
  isSupportedExtension,
  isBlockedExtension,
  getFileIconCategory,
} from './types/attachment.js';
