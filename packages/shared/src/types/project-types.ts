/**
 * Project types for the task tracking system
 *
 * Projects are first-class entities that group related tasks.
 * Each project has configurable states, types, and Kanban boards.
 */

import type { EntityId } from '../types.js';

/**
 * Project definition
 *
 * Projects are stored as CRDT documents and synced like notes.
 */
export interface Project {
  /** Unique identifier */
  id: EntityId;

  /** Display name (can change) */
  name: string;

  /** Slug prefix for task identifiers (immutable, max 10 chars, uppercase, no hyphens) */
  slugPrefix: string;

  /** Storage directory ID */
  sdId: EntityId;

  /** Optional project description */
  description: string | null;

  /** Default folder for new tasks in this project */
  defaultFolderId: EntityId | null;

  /** Soft delete flag */
  deleted: boolean;

  /** Purge flag — when true, project has been permanently purged and cannot be restored */
  purged: boolean;

  /** Creation timestamp */
  created: number;

  /** Last modified timestamp */
  modified: number;

  /** Display order in the sidebar (lower = higher in list) */
  order: number;
}

/**
 * State configuration for a project
 *
 * States represent the workflow stages for tasks (e.g., To Do, In Progress, Done).
 * Each project can customize its states.
 */
export interface StateConfig {
  /** Unique identifier within the project */
  id: string;

  /** Display name (e.g., "To Do", "In Progress") */
  name: string;

  /** Hex color for display */
  color: string;

  /** True for terminal states (DONE, WONT_DO, etc.) - tasks in these states are considered complete */
  isTerminal: boolean;

  /** Display order */
  order: number;
}

/**
 * Type configuration for a project
 *
 * Types categorize tasks (e.g., Bug, Feature, Chore).
 * Each project can customize its types.
 */
export interface TypeConfig {
  /** Unique identifier within the project */
  id: string;

  /** Display name (e.g., "Bug", "Feature") */
  name: string;

  /** Optional icon identifier */
  icon?: string;

  /** Display order */
  order: number;
}

/**
 * Task field visibility configuration
 *
 * Per-project settings controlling which fields appear in task cards (list view,
 * kanban) and TaskDetail. Stored in the project CRDT as a Y.Map<string, boolean>.
 * All fields default to true (visible) when not explicitly set.
 */
export interface TaskFieldVisibilityConfig {
  /** Short task ID chip (e.g. NOTE-abc) */
  slug?: boolean;
  /** Task type badge */
  typeBadge?: boolean;
  /** Tags chips */
  tags?: boolean;
  /** Folder path indicator */
  folderPath?: boolean;
  /** Priority indicator */
  priority?: boolean;
  /** Relative modified-time stamp */
  modifiedTime?: boolean;
  /** Relationship indicators: parent task, child tasks, blocked-by, discovered-from */
  relationships?: boolean;
  /** Discussion: comment count badge in cards; comments section in TaskDetail */
  discussion?: boolean;
  /** Assignee identifier chip — default false (hidden unless enabled per project) */
  assignee?: boolean;
}

/** All fields visible — used as defaults when no config is stored */
export const DEFAULT_TASK_FIELD_VISIBILITY: Required<TaskFieldVisibilityConfig> = {
  slug: true,
  typeBadge: true,
  tags: true,
  folderPath: true,
  priority: true,
  modifiedTime: true,
  relationships: true,
  discussion: true,
  assignee: false,
};

/**
 * Kanban board configuration
 *
 * Boards can be state-based (one column per state) or custom (filtered columns).
 */
export interface KanbanBoardConfig {
  /** Unique identifier */
  id: string;

  /** Board name */
  name: string;

  /** Board type */
  boardType: 'state-based' | 'custom';

  /** Column configurations */
  columns: KanbanColumnConfig[];
}

/**
 * Kanban column configuration
 */
export interface KanbanColumnConfig {
  /** Unique identifier */
  id: string;

  /** Column name */
  name: string;

  /** State ID for state-based boards */
  stateId?: string;

  /** Filter expression for custom boards (JSON) */
  filter?: string;

  /** Column color */
  color?: string;

  /** Card sort for this column (JSON, see `ColumnSort` in utils/kanban-sort); absent means manual order */
  sort?: string;

  /** Display order */
  order: number;
}

/**
 * Default states for new projects
 */
export const DEFAULT_STATES: StateConfig[] = [
  { id: 'todo', name: 'To Do', color: '#6B7280', isTerminal: false, order: 0 },
  { id: 'doing', name: 'Doing', color: '#3B82F6', isTerminal: false, order: 1 },
  { id: 'done', name: 'Done', color: '#22C55E', isTerminal: true, order: 2 },
];

/**
 * Canonical icon IDs for task types.
 * Each platform maps these to its native icon system:
 * - Desktop: Material UI icons
 * - iOS: SF Symbols
 */
export const TASK_TYPE_ICONS: { id: string; name: string }[] = [
  { id: 'bug', name: 'Bug' },
  { id: 'feature', name: 'Feature' },
  { id: 'chore', name: 'Chore' },
  { id: 'task', name: 'Task' },
  { id: 'question', name: 'Question' },
  { id: 'docs', name: 'Documentation' },
  { id: 'security', name: 'Security' },
  { id: 'performance', name: 'Performance' },
  { id: 'config', name: 'Configuration' },
];

/**
 * Default types for new projects
 */
export const DEFAULT_TYPES: TypeConfig[] = [
  { id: 'feature', name: 'Feature', icon: 'feature', order: 0 },
  { id: 'bug', name: 'Bug', icon: 'bug', order: 1 },
  { id: 'chore', name: 'Chore', icon: 'chore', order: 2 },
];

/**
 * Slug prefix validation regex
 * - Uppercase letters and numbers only
 * - 1-10 characters
 * - No hyphens (reserved for separator in slug format)
 * - No underscores (for consistency with desktop app)
 */
export const SLUG_PREFIX_REGEX = /^[A-Z0-9]{1,10}$/;

/**
 * Maximum length for slug prefix
 */
export const SLUG_PREFIX_MAX_LENGTH = 10;

/**
 * Validate a slug prefix
 * @returns Error message if invalid, null if valid
 */
export function validateSlugPrefix(prefix: string): string | null {
  if (!prefix) {
    return 'Slug prefix is required';
  }
  if (prefix.length > SLUG_PREFIX_MAX_LENGTH) {
    return `Slug prefix must be at most ${SLUG_PREFIX_MAX_LENGTH} characters`;
  }
  if (!SLUG_PREFIX_REGEX.test(prefix)) {
    return 'Slug prefix must contain only uppercase letters and numbers';
  }
  return null;
}

/**
 * Input for creating a new project
 */
export interface CreateProjectInput {
  /** Project name */
  name: string;

  /** Slug prefix (validated) */
  slugPrefix: string;

  /** Storage directory ID */
  sdId: EntityId;

  /** Optional project description */
  description?: string;

  /** Default folder ID (optional) */
  defaultFolderId?: EntityId;

  /** Initial states (optional, defaults to DEFAULT_STATES) */
  states?: StateConfig[];

  /** Initial types (optional, defaults to DEFAULT_TYPES) */
  types?: TypeConfig[];
}

/**
 * Input for updating a project
 */
export interface UpdateProjectInput {
  /** New name */
  name?: string;

  /** New description (use null to clear) */
  description?: string | null;

  /** New default folder ID (use null to clear) */
  defaultFolderId?: EntityId | null;
}
