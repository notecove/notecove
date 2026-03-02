/**
 * Task-specific types for the task tracking system
 *
 * Tasks are a special type of note that have additional metadata
 * for project management, including state, priority, type, and
 * relationships to other tasks.
 */

import type { UUID } from '../types.js';

/**
 * Task priority levels (1-5)
 * 1 = Lowest, 5 = Highest
 */
export type TaskPriority = 1 | 2 | 3 | 4 | 5;

/**
 * Default priority for new tasks
 */
export const DEFAULT_PRIORITY: TaskPriority = 3;

/**
 * Predefined color palette for tasks
 * Used for visual categorization beyond type/state
 */
export type TaskColor =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'teal'
  | 'blue'
  | 'purple'
  | 'pink'
  | 'gray';

/**
 * Hex color values for each task color
 */
export const TASK_COLORS: Record<TaskColor, string> = {
  red: '#EF4444',
  orange: '#F97316',
  yellow: '#EAB308',
  green: '#22C55E',
  teal: '#14B8A6',
  blue: '#3B82F6',
  purple: '#8B5CF6',
  pink: '#EC4899',
  gray: '#6B7280',
};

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
  projectId: UUID | null;

  /** State ID from project's state configuration */
  stateId: string | null;

  /** Priority level (1-5) */
  priority: TaskPriority | null;

  /** Type ID from project's type configuration */
  typeId: string | null;

  /** Visual color for the task */
  color: TaskColor | null;

  /** Parent task ID for subtask hierarchy */
  parentTaskId: UUID | null;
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
  color: null,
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
  taskId: UUID;
  relatedTaskId: UUID;
  relationshipType: TaskRelationshipType;
  created: number;
}

/**
 * Task with full metadata (for UI display)
 */
export interface Task {
  /** Note ID */
  id: UUID;

  /** Task title (from note title) */
  title: string;

  /** Storage directory ID */
  sdId: UUID;

  /** Folder ID (null for unfiled) */
  folderId: UUID | null;

  /** Creation timestamp */
  created: number;

  /** Last modified timestamp */
  modified: number;

  /** Soft delete flag */
  deleted: boolean;

  /** Pinned status */
  pinned: boolean;

  /** Project ID - required for tasks */
  projectId: UUID;

  /** State ID from project config */
  stateId: string;

  /** Priority (1-5) */
  priority: TaskPriority;

  /** Type ID from project config (optional) */
  typeId: string | null;

  /** Visual color (optional) */
  color: TaskColor | null;

  /** Parent task ID (optional) */
  parentTaskId: UUID | null;

  /** Position for ordering within Kanban columns (fractional index string) */
  position: string | null;

  /** Position for ordering in list view (fractional index string) */
  listPosition: string | null;

  /** Position for unified folder manual sort (fractional index string) */
  folderListPosition: string | null;

  /** Content preview */
  contentPreview: string;
}

/**
 * Input for creating a new task
 */
export interface CreateTaskInput {
  /** Task title */
  title: string;

  /** Project ID */
  projectId: UUID;

  /** Storage directory ID (optional - derived from project if not provided) */
  sdId?: UUID;

  /** Initial state ID (defaults to first non-terminal state) */
  stateId?: string;

  /** Priority (defaults to DEFAULT_PRIORITY) */
  priority?: TaskPriority;

  /** Type ID (optional) */
  typeId?: string;

  /** Color (optional) */
  color?: TaskColor;

  /** Parent task ID (optional) */
  parentTaskId?: UUID;

  /** Folder ID (optional, defaults to project's default folder) */
  folderId?: UUID;

  /** Initial content (optional) */
  content?: string;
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

  /** New color (use null to clear) */
  color?: TaskColor | null;

  /** New parent task ID (use null to clear) */
  parentTaskId?: UUID | null;

  /** New folder ID */
  folderId?: UUID | null;

  /** New position for Kanban ordering (fractional index string, use null to clear) */
  position?: string | null;

  /** New position for list view ordering (fractional index string, use null to clear) */
  listPosition?: string | null;

  /** New position for unified folder manual sort (fractional index string, use null to clear) */
  folderListPosition?: string | null;
}
