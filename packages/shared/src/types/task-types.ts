/**
 * Task-specific types for the task tracking system
 *
 * Tasks are a special type of note that have additional metadata
 * for project management, including state, priority, type, and
 * relationships to other tasks.
 */

import type { EntityId } from '../types.js';

/**
 * Task priority levels (1-5)
 * 1 = Highest (most urgent), 5 = Lowest (least urgent)
 */
export type TaskPriority = 1 | 2 | 3 | 4 | 5;

/**
 * Default priority for new tasks
 */
export const DEFAULT_PRIORITY: TaskPriority = 3;

/**
 * Task-specific metadata that extends NoteMetadata
 *
 * When a note has isTask=true, these fields are meaningful.
 * Tasks must belong to a project (projectId is required).
 */
export interface TaskMetadata {
  /** Discriminator - true if this note is a task */
  isTask: boolean;

  /** Project ID - required for tasks, null for regular notes */
  projectId: EntityId | null;

  /** State ID from project's state configuration */
  stateId: string | null;

  /** Priority level (1-5) */
  priority: TaskPriority | null;

  /** Type ID from project's type configuration */
  typeId: string | null;

  /** Parent task ID for subtask hierarchy */
  parentTaskId: EntityId | null;
}

/**
 * Default task metadata values for new notes (non-tasks)
 */
export const DEFAULT_TASK_METADATA: TaskMetadata = {
  isTask: false,
  projectId: null,
  stateId: null,
  priority: null,
  typeId: null,
  parentTaskId: null,
};

/**
 * Task relationship types
 */
export type TaskRelationshipType = 'blocks' | 'discovered_from';

/**
 * Task relationship record
 */
export interface TaskRelationship {
  taskId: EntityId;
  relatedTaskId: EntityId;
  relationshipType: TaskRelationshipType;
  created: number;
}

/**
 * Task with full metadata (for UI display)
 */
export interface Task {
  /** Note ID */
  id: EntityId;

  /** Task title (from note title) */
  title: string;

  /** Storage directory ID */
  sdId: EntityId;

  /** Folder ID (null for unfiled) */
  folderId: EntityId | null;

  /** Creation timestamp */
  created: number;

  /** Last modified timestamp */
  modified: number;

  /** Soft delete flag */
  deleted: boolean;

  /** Pinned status */
  pinned: boolean;

  /** Project ID - required for tasks */
  projectId: EntityId;

  /** State ID from project config */
  stateId: string;

  /** Priority (1-5) */
  priority: TaskPriority;

  /** Type ID from project config (optional) */
  typeId: string | null;

  /** Multiple type IDs (platform + concern); empty array when untyped */
  typeIds: string[];

  /** Parent task ID (optional) */
  parentTaskId: EntityId | null;

  /** Position for ordering within Kanban columns (fractional index string) */
  position: string | null;

  /** Position for ordering in list view (fractional index string) */
  listPosition: string | null;

  /** Position for unified folder manual sort (fractional index string) */
  folderListPosition: string | null;

  /** Assignee identifier (e.g. "drew", "@drew", "claude") — free-form string */
  assigneeId: string | null;

  /** Content preview */
  contentPreview: string;

  /** Full plain-text content (populated on single-task reads only) */
  contentText?: string;
}

/**
 * Input for creating a new task
 */
export interface CreateTaskInput {
  /** Task title */
  title: string;

  /** Project ID */
  projectId: EntityId;

  /** Explicit task ID (optional — defaults to auto-generated Base32 ID) */
  id?: string;

  /** Storage directory ID (optional - derived from project if not provided) */
  sdId?: EntityId;

  /** Initial state ID (defaults to first non-terminal state) */
  stateId?: string;

  /** Priority (defaults to DEFAULT_PRIORITY) */
  priority?: TaskPriority;

  /** Type ID (optional) */
  typeId?: string;

  /** Multiple type IDs — if provided, takes precedence over typeId */
  typeIds?: string[];

  /** Parent task ID (optional) */
  parentTaskId?: EntityId;

  /** Folder ID (optional, defaults to project's default folder) */
  folderId?: EntityId;

  /** Initial content (optional) */
  content?: string;

  /** Assignee identifier (optional) */
  assigneeId?: string;
}

/**
 * Input for updating a task
 */
export interface UpdateTaskInput {
  /** New title */
  title?: string;

  /** New state ID */
  stateId?: string;

  /** New priority */
  priority?: TaskPriority;

  /** New type ID (use null to clear) */
  typeId?: string | null;

  /** New type IDs array (replaces typeId when provided) */
  typeIds?: string[];

  /** New parent task ID (use null to clear) */
  parentTaskId?: EntityId | null;

  /** New folder ID */
  folderId?: EntityId | null;

  /** New position for Kanban ordering (fractional index string, use null to clear) */
  position?: string | null;

  /** New position for list view ordering (fractional index string, use null to clear) */
  listPosition?: string | null;

  /** New position for unified folder manual sort (fractional index string, use null to clear) */
  folderListPosition?: string | null;

  /** New assignee (use null to clear) */
  assigneeId?: string | null;
}
