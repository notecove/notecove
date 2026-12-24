/**
 * Smart Folder types
 *
 * Smart folders are saved search/filter/sort views that apply to both notes and tasks.
 * Each smart folder is stored as a CRDT document per Storage Directory.
 */

import type { EntityId } from '../types.js';

/**
 * Smart folder definition
 *
 * Smart folders are stored in a singleton CRDT document per SD
 * at `{SD}/virtual-folders/`.
 */
export interface SmartFolder {
  /** Unique identifier (26-char Crockford base32) */
  id: EntityId;

  /** Display name */
  name: string;

  /** Icon identifier from fixed set */
  icon: SmartFolderIcon;

  /** Filter configuration */
  filter: FilterConfig;

  /** Sort configuration */
  sort: SortConfig;

  /** Storage directory ID */
  sdId: EntityId;

  /** Creation timestamp */
  created: number;

  /** Last modified timestamp */
  modified: number;

  /** Soft delete flag */
  deleted: boolean;

  /** Display order in the sidebar (lower = higher in list) */
  order: number;
}

/**
 * Available smart folder icons (fixed set, expandable later)
 */
export const SMART_FOLDER_ICONS = [
  'folder',
  'star',
  'flag',
  'clock',
  'archive',
  'inbox',
  'tag',
  'bookmark',
  'lightning',
  'filter',
] as const;

export type SmartFolderIcon = (typeof SMART_FOLDER_ICONS)[number];

/**
 * Filter configuration for a smart folder
 */
export interface FilterConfig {
  /** Version for future migration of stored configs */
  version: 1;

  /** Which item types to include */
  itemTypes: ('note' | 'task')[];

  /** Specific folder IDs to scope to, or null for all folders */
  folderIds: EntityId[] | null;

  /** Whether to include items in subfolders of specified folders */
  includeSubfolders: boolean;

  /** Tag include/exclude filter, or null for no tag filtering */
  tagFilter: {
    /** @deprecated Use includeTagNames for cross-profile compatibility */
    includeTagIds: string[] | null;
    /** @deprecated Use excludeTagNames for cross-profile compatibility */
    excludeTagIds: string[] | null;
    /** Tag names for include filter — preferred over includeTagIds; resolved by name at query time */
    includeTagNames?: string[] | null;
    /** Tag names for exclude filter — preferred over excludeTagIds; resolved by name at query time */
    excludeTagNames?: string[] | null;
  } | null;

  /** Task-specific filters (only relevant when itemTypes includes 'task') */
  task?: TaskFilterConfig;

  /** Full-text search string, or null for no text filtering */
  textSearch: string | null;

  /** Semantic search query for vector-based similarity matching, or null for no semantic filtering */
  semanticQuery?: string | null;

  /**
   * Restrict results to these note IDs — injected by the main process after
   * running semantic search, then intersected with all other filters.
   * Not persisted in smart folder filterJson.
   */
  noteIdAllowList?: string[] | null;

  /** Only include items created after this timestamp */
  createdAfter: number | null;

  /** Only include items created before this timestamp */
  createdBefore: number | null;

  /** Only include items modified after this timestamp */
  modifiedAfter: number | null;

  /** Only include items modified before this timestamp */
  modifiedBefore: number | null;

  /** How to combine filter conditions */
  combineMode: 'and' | 'or';
}

/**
 * Task-specific filter configuration
 */
export interface TaskFilterConfig {
  /** Filter by project IDs, or null for all projects */
  projectIds: EntityId[] | null;

  /** Filter by state IDs, or null for all states */
  stateIds: string[] | null;

  /**
   * Per-project state selections. When present, replaces both projectIds and stateIds.
   * Keys are project IDs (= the selected projects). Values are selected state IDs for
   * that project — an empty array means "no state restriction for this project".
   */
  statesByProject?: Record<string, string[]> | null;

  /** Filter by terminal state: true = completed only, false = active only, null = all */
  isTerminal: boolean | null;

  /** Filter by type IDs, or null for all types */
  typeIds: string[] | null;

  /**
   * Per-project type selections. When present, replaces typeIds.
   * Keys are project IDs. Values are selected type IDs for that project.
   */
  typesByProject?: Record<string, string[]> | null;

  /** Minimum priority (inclusive), or null for no minimum */
  minPriority: number | null;

  /** Maximum priority (inclusive), or null for no maximum */
  maxPriority: number | null;

  /** Filter by parent relationship: true = has parent, false = no parent, null = all */
  hasParent: boolean | null;

  /** Filter by children: true = has children, false = no children, null = all */
  hasChildren: boolean | null;

  /** Filter by blockers: true = has blockers, false = no blockers, null = all */
  hasBlockers: boolean | null;

  /** Filter by uncompleted blockers: true = has uncompleted blockers, false = none, null = all */
  hasUncompletedBlockers: boolean | null;
}

/**
 * Available sort fields
 */
export const SORT_FIELDS = [
  'title',
  'created',
  'modified',
  'state',
  'priority',
  'type',
  'project',
  'manual',
] as const;

export type SortField = (typeof SORT_FIELDS)[number];

/**
 * Sort configuration for a smart folder or folder view
 */
export interface SortConfig {
  /** Primary sort field */
  field: SortField;

  /** Primary sort direction */
  direction: 'asc' | 'desc';

  /** Optional secondary sort field */
  secondaryField?: SortField;

  /** Optional secondary sort direction */
  secondaryDirection?: 'asc' | 'desc';
}

/**
 * Default filter configuration for new smart folders
 */
export const DEFAULT_FILTER_CONFIG: FilterConfig = {
  version: 1,
  itemTypes: ['note', 'task'],
  folderIds: null,
  includeSubfolders: true,
  tagFilter: null,
  textSearch: null,
  createdAfter: null,
  createdBefore: null,
  modifiedAfter: null,
  modifiedBefore: null,
  combineMode: 'and',
};

/**
 * Default sort configuration for new smart folders
 */
export const DEFAULT_SORT_CONFIG: SortConfig = {
  field: 'modified',
  direction: 'desc',
};

/**
 * Maximum length for smart folder name
 */
export const SMART_FOLDER_NAME_MAX_LENGTH = 100;

/**
 * Validate a smart folder name
 * @returns Error message if invalid, null if valid
 */
export function validateSmartFolderName(name: string): string | null {
  if (!name || !name.trim()) {
    return 'Smart folder name is required';
  }
  if (name.length > SMART_FOLDER_NAME_MAX_LENGTH) {
    return `Smart folder name must be at most ${SMART_FOLDER_NAME_MAX_LENGTH} characters`;
  }
  return null;
}

/**
 * Check if a string is a valid smart folder icon
 */
export function isValidSmartFolderIcon(icon: string): icon is SmartFolderIcon {
  return (SMART_FOLDER_ICONS as readonly string[]).includes(icon);
}

/**
 * Check if a string is a valid sort field
 */
export function isValidSortField(field: string): field is SortField {
  return (SORT_FIELDS as readonly string[]).includes(field);
}

/**
 * Validate a FilterConfig
 * @returns Error message if invalid, null if valid
 */
export function validateFilterConfig(config: FilterConfig): string | null {
  if (config.version !== 1) {
    return `Unsupported filter config version: ${String(config.version)}`;
  }

  if (!config.itemTypes || config.itemTypes.length === 0) {
    return 'At least one item type must be selected';
  }

  for (const itemType of config.itemTypes) {
    if (itemType !== 'note' && itemType !== 'task') {
      return `Invalid item type: ${String(itemType)}. Must be "note" or "task"`;
    }
  }

  if (
    config.createdAfter !== null &&
    config.createdBefore !== null &&
    config.createdAfter > config.createdBefore
  ) {
    return 'Created "after" date must be before "before" date';
  }

  if (
    config.modifiedAfter !== null &&
    config.modifiedBefore !== null &&
    config.modifiedAfter > config.modifiedBefore
  ) {
    return 'Modified "after" date must be before "before" date';
  }

  if (config.task) {
    if (
      config.task.minPriority !== null &&
      config.task.maxPriority !== null &&
      config.task.minPriority > config.task.maxPriority
    ) {
      return 'Minimum priority must be less than or equal to maximum priority';
    }
  }

  return null;
}

/**
 * Validate a SortConfig
 * @returns Error message if invalid, null if valid
 */
export function validateSortConfig(config: SortConfig): string | null {
  if (!isValidSortField(config.field)) {
    return `Invalid sort field: ${String(config.field)}`;
  }

  if (config.direction !== 'asc' && config.direction !== 'desc') {
    return `Invalid sort direction: ${String(config.direction)}`;
  }

  if (config.secondaryDirection && !config.secondaryField) {
    return 'Secondary direction requires a secondary sort field';
  }

  if (config.secondaryField) {
    if (!isValidSortField(config.secondaryField)) {
      return `Invalid secondary sort field: ${String(config.secondaryField)}`;
    }
    if (config.secondaryField === 'manual') {
      return 'Manual sorting cannot be used as a secondary sort field';
    }
  }

  return null;
}

/**
 * Input for creating a new smart folder
 */
export interface CreateSmartFolderInput {
  /** Smart folder name */
  name: string;

  /** Icon */
  icon: SmartFolderIcon;

  /** Storage directory ID */
  sdId: EntityId;

  /** Filter configuration (defaults to DEFAULT_FILTER_CONFIG) */
  filter?: FilterConfig;

  /** Sort configuration (defaults to DEFAULT_SORT_CONFIG) */
  sort?: SortConfig;
}

/**
 * Input for updating a smart folder
 */
export interface UpdateSmartFolderInput {
  /** New name */
  name?: string;

  /** New icon */
  icon?: SmartFolderIcon;

  /** New filter configuration */
  filter?: FilterConfig;

  /** New sort configuration */
  sort?: SortConfig;
}

// =============================================================================
// Navigation Routing Helpers
// =============================================================================

/** Prefix used for smart folder navigation IDs (e.g., 'smart-folder:sf-abc123') */
export const SMART_FOLDER_PREFIX = 'smart-folder:';

/**
 * Check if a folder ID represents a smart folder.
 * Smart folder IDs use the pattern `smart-folder:{smartFolderId}`.
 */
export function isSmartFolderId(folderId: string | null): folderId is string {
  if (!folderId) return false;
  return folderId.startsWith(SMART_FOLDER_PREFIX) && folderId.length > SMART_FOLDER_PREFIX.length;
}

/**
 * Extract the smart folder ID from a navigation folder ID.
 * Returns null if the folder ID is not a smart folder.
 */
export function getSmartFolderId(folderId: string | null): string | null {
  if (!isSmartFolderId(folderId)) return null;
  return folderId.slice(SMART_FOLDER_PREFIX.length);
}

/**
 * Construct a navigation folder ID from a smart folder ID.
 */
export function toSmartFolderFolderId(smartFolderId: string): string {
  return `${SMART_FOLDER_PREFIX}${smartFolderId}`;
}
