/**
 * Kanban Column Filter Utilities
 *
 * Provides filtering logic for custom Kanban board columns.
 * Filters are stored as JSON strings in KanbanColumnConfig.filter
 */

import type { TaskPriority } from '../types/task-types.js';

/** Sentinel value for matching tasks with no type assigned */
export const KANBAN_NO_TYPE_SENTINEL = '__no_type__';

/**
 * Filter criteria for custom Kanban columns
 */
/** Task depth classification for hierarchy filtering */
export type TaskDepthFilter =
  | 'root'
  | 'leaf'
  | 'parent'
  | 'has-parent'
  | 'has-grandchildren'
  | 'has-great-grandchildren';

export interface KanbanColumnFilter {
  /** Tasks must be in one of these states (OR) */
  stateIds?: string[];
  /** Tasks must be one of these types (OR) */
  typeIds?: string[];
  /** Tasks must have one of these priorities (OR) */
  priorities?: TaskPriority[];
  /** Tasks must have uncompleted blockers (true) or no blockers (false) */
  hasBlockers?: boolean;
  /** Tasks must be terminal (true) or non-terminal (false) */
  isTerminal?: boolean;
  /** Tasks must match one of these depth filters (OR) */
  depths?: TaskDepthFilter[];
}

/**
 * Task data needed for filter matching
 */
export interface FilterableTask {
  stateId: string;
  typeId: string | null;
  priority: TaskPriority;
  hasUncompletedBlockers: boolean;
  isTerminal: boolean;
  parentTaskId?: string | null;
  childCount?: number;
  hasGrandchildren?: boolean;
  hasGreatGrandchildren?: boolean;
}

/**
 * Parse a filter from JSON string
 * Returns null if parsing fails or filter is empty
 */
export function parseFilter(filterJson: string | undefined): KanbanColumnFilter | null {
  if (!filterJson) {
    return null;
  }

  try {
    const parsed = JSON.parse(filterJson) as KanbanColumnFilter;
    // Validate it has at least one filter criterion
    if (
      !parsed.stateIds?.length &&
      !parsed.typeIds?.length &&
      !parsed.priorities?.length &&
      !parsed.depths?.length &&
      parsed.hasBlockers === undefined &&
      parsed.isTerminal === undefined
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Serialize a filter to JSON string
 */
export function serializeFilter(filter: KanbanColumnFilter): string {
  return JSON.stringify(filter);
}

/**
 * Check if a task matches a filter
 * All specified criteria must match (AND logic between criteria)
 * Within each criterion, any value can match (OR logic within arrays)
 *
 * @param task - The task to check
 * @param filter - The filter criteria (or JSON string)
 * @returns true if the task matches all filter criteria
 */
export function matchesFilter(
  task: FilterableTask,
  filter: KanbanColumnFilter | string | undefined
): boolean {
  // Parse if string
  const parsedFilter = typeof filter === 'string' ? parseFilter(filter) : filter;

  // No filter means match all
  if (!parsedFilter) {
    return true;
  }

  // Check stateIds (OR logic)
  if (parsedFilter.stateIds && parsedFilter.stateIds.length > 0) {
    if (!parsedFilter.stateIds.includes(task.stateId)) {
      return false;
    }
  }

  // Check typeIds (OR logic) - supports __no_type__ sentinel for tasks with null typeId
  if (parsedFilter.typeIds && parsedFilter.typeIds.length > 0) {
    if (task.typeId) {
      if (!parsedFilter.typeIds.includes(task.typeId)) {
        return false;
      }
    } else {
      if (!parsedFilter.typeIds.includes(KANBAN_NO_TYPE_SENTINEL)) {
        return false;
      }
    }
  }

  // Check priorities (OR logic)
  if (parsedFilter.priorities && parsedFilter.priorities.length > 0) {
    if (!parsedFilter.priorities.includes(task.priority)) {
      return false;
    }
  }

  // Check hasBlockers
  if (parsedFilter.hasBlockers !== undefined) {
    if (task.hasUncompletedBlockers !== parsedFilter.hasBlockers) {
      return false;
    }
  }

  // Check isTerminal
  if (parsedFilter.isTerminal !== undefined) {
    if (task.isTerminal !== parsedFilter.isTerminal) {
      return false;
    }
  }

  // Check depths (OR logic)
  if (parsedFilter.depths && parsedFilter.depths.length > 0) {
    const matchesAnyDepth = parsedFilter.depths.some((depth) => {
      switch (depth) {
        case 'root':
          return !task.parentTaskId;
        case 'leaf':
          return (task.childCount ?? 0) === 0;
        case 'parent':
          return (task.childCount ?? 0) > 0;
        case 'has-parent':
          return !!task.parentTaskId;
        case 'has-grandchildren':
          return task.hasGrandchildren === true;
        case 'has-great-grandchildren':
          return task.hasGreatGrandchildren === true;
        default:
          return false;
      }
    });
    if (!matchesAnyDepth) {
      return false;
    }
  }

  return true;
}

/**
 * Create an empty filter
 */
export function createEmptyFilter(): KanbanColumnFilter {
  return {};
}

/**
 * Check if a filter is empty (no criteria specified)
 */
export function isFilterEmpty(filter: KanbanColumnFilter | null | undefined): boolean {
  if (!filter) return true;
  return (
    (!filter.stateIds || filter.stateIds.length === 0) &&
    (!filter.typeIds || filter.typeIds.length === 0) &&
    (!filter.priorities || filter.priorities.length === 0) &&
    (!filter.depths || filter.depths.length === 0) &&
    filter.hasBlockers === undefined &&
    filter.isTerminal === undefined
  );
}

/**
 * Count the number of filter criteria that match a task.
 * Used for "most specific match" column placement - tasks go to the column
 * where they match the most criteria.
 *
 * @returns Number of matching criteria, or -1 if the task doesn't match the filter at all
 */
export function countMatchingCriteria(
  task: FilterableTask,
  filter: KanbanColumnFilter | string | undefined
): number {
  const parsedFilter = typeof filter === 'string' ? parseFilter(filter) : filter;

  // No filter means match all, but with 0 criteria (lowest specificity)
  if (!parsedFilter || isFilterEmpty(parsedFilter)) {
    return 0;
  }

  // First check if the task matches at all
  if (!matchesFilter(task, parsedFilter)) {
    return -1; // Doesn't match
  }

  // Count how many criteria matched
  let count = 0;

  if (parsedFilter.stateIds && parsedFilter.stateIds.length > 0) {
    count++;
  }

  if (parsedFilter.typeIds && parsedFilter.typeIds.length > 0) {
    count++;
  }

  if (parsedFilter.priorities && parsedFilter.priorities.length > 0) {
    count++;
  }

  if (parsedFilter.hasBlockers !== undefined) {
    count++;
  }

  if (parsedFilter.isTerminal !== undefined) {
    count++;
  }

  if (parsedFilter.depths && parsedFilter.depths.length > 0) {
    count++;
  }

  return count;
}
