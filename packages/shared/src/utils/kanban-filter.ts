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
  'root' | 'leaf' | 'parent' | 'has-parent' | 'has-grandchildren' | 'has-great-grandchildren';

/**
 * Blocker status values for the blockerFilter field.
 * - 'none': task has zero blocker relationships
 * - 'all-completed': task has blockers but all are in a terminal state
 * - 'has-uncompleted': task has at least one uncompleted blocker
 */
export type BlockerFilterValue = 'none' | 'all-completed' | 'has-uncompleted';

export interface KanbanColumnFilter {
  /** Tasks must be in one of these states (OR) */
  stateIds?: string[];
  /** Tasks must be one of these types (OR) */
  typeIds?: string[];
  /** Tasks must have ALL of these hashtags (AND logic — each tag must be present) */
  tagIds?: string[];
  /** Tasks must have NONE of these hashtags */
  excludeTagIds?: string[];
  /** Tasks must have one of these priorities (OR) */
  priorities?: TaskPriority[];
  /**
   * Tasks must match one of these blocker states (OR).
   * - 'none': no blockers at all
   * - 'all-completed': has blockers but all are in a terminal state
   * - 'has-uncompleted': has at least one uncompleted blocker
   */
  blockerFilter?: BlockerFilterValue[];
  /** Tasks must be terminal (true) or non-terminal (false) */
  isTerminal?: boolean;
  /** Tasks must match one of these depth filters (OR) */
  depths?: TaskDepthFilter[];
  /** Tasks must be this task or one of its descendants */
  subtreeTaskId?: string;
  /** Task created at or after this time (ms since epoch, inclusive) */
  createdAfter?: number;
  /** Task created before this time (ms since epoch, exclusive) */
  createdBefore?: number;
  /** Task modified at or after this time (ms since epoch, inclusive) */
  modifiedAfter?: number;
  /** Task modified before this time (ms since epoch, exclusive) */
  modifiedBefore?: number;
  /** Task created within the last N days (rolling window, recomputed against Date.now() at match time) */
  createdWithinDays?: number;
  /** Task modified within the last N days (rolling window, recomputed against Date.now() at match time) */
  modifiedWithinDays?: number;
}

/**
 * A compound filter on a task's before/after snapshots, used to detect
 * state transitions (e.g. for notification rules).
 */
export interface TransitionFilter {
  /** The before-snapshot must NOT match this filter; omitted/empty = any prior state qualifies */
  from?: KanbanColumnFilter;
  /** The after-snapshot must match this filter; omitted/empty = any resulting state qualifies */
  to?: KanbanColumnFilter;
}

/** The state/type ids currently configured on a project, for orphan-reference checks. */
export interface ProjectEntityRefs {
  stateIds: ReadonlySet<string>;
  typeIds: ReadonlySet<string>;
}

function filterReferencesMissingIds(
  filter: KanbanColumnFilter | undefined,
  refs: ProjectEntityRefs
): boolean {
  if (!filter) return false;
  if (filter.stateIds?.some((id) => !refs.stateIds.has(id))) return true;
  if (filter.typeIds?.some((id) => id !== KANBAN_NO_TYPE_SENTINEL && !refs.typeIds.has(id))) {
    return true;
  }
  return false;
}

/**
 * True if either side of a TransitionFilter references a state or type id that no longer
 * exists in the project's current board config (e.g. the state/type was since deleted).
 * Used to flag a notification rule as broken (Phase 6, "Surface and alert on orphaned
 * rule references").
 */
export function isTransitionFilterOrphaned(
  filter: TransitionFilter,
  refs: ProjectEntityRefs
): boolean {
  return (
    filterReferencesMissingIds(filter.from, refs) || filterReferencesMissingIds(filter.to, refs)
  );
}

/** Date-range keys of KanbanColumnFilter; each counts as one criterion */
const DATE_FILTER_KEYS = [
  'createdAfter',
  'createdBefore',
  'modifiedAfter',
  'modifiedBefore',
  'createdWithinDays',
  'modifiedWithinDays',
] as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Task data needed for filter matching
 */
export interface FilterableTask {
  stateId: string;
  typeId: string | null;
  /** Multiple type IDs for multi-type tasks; takes precedence over typeId when present */
  typeIds?: string[];
  priority: TaskPriority;
  hasUncompletedBlockers: boolean;
  /** Total number of blocker relationships (including completed blockers) */
  blockerCount: number;
  isTerminal: boolean;
  parentTaskId?: string | null;
  childCount?: number;
  hasGrandchildren?: boolean;
  hasGreatGrandchildren?: boolean;
  /** Hashtags extracted from task content (e.g. ['#urgent', '#ios']) */
  hashtags?: string[];
  /** The task's own ID (needed for the subtree criterion) */
  taskId?: string;
  /** IDs of all ancestors, excluding the task itself (needed for the subtree criterion) */
  ancestorIds?: string[];
  /** Creation time, ms since epoch (needed for created* criteria) */
  createdAt?: number;
  /** Last modification time, ms since epoch (needed for modified* criteria) */
  modifiedAt?: number;
}

function hasDateCriteria(filter: KanbanColumnFilter): boolean {
  return DATE_FILTER_KEYS.some((key) => typeof filter[key] === 'number');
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
    const parsed = JSON.parse(filterJson) as KanbanColumnFilter & { hasBlockers?: boolean };

    // Backward compatibility: migrate old hasBlockers boolean to blockerFilter array
    if (parsed.hasBlockers !== undefined) {
      parsed.blockerFilter = parsed.hasBlockers ? ['has-uncompleted'] : ['none', 'all-completed'];
      delete parsed.hasBlockers;
    }

    // Validate it has at least one filter criterion
    if (
      !parsed.stateIds?.length &&
      !parsed.typeIds?.length &&
      !parsed.tagIds?.length &&
      !parsed.excludeTagIds?.length &&
      !parsed.priorities?.length &&
      !parsed.depths?.length &&
      !parsed.blockerFilter?.length &&
      parsed.isTerminal === undefined &&
      !parsed.subtreeTaskId &&
      !hasDateCriteria(parsed)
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
  // Uses task.typeIds array when present (multi-type), falls back to task.typeId
  if (parsedFilter.typeIds && parsedFilter.typeIds.length > 0) {
    const filterTypeIds = parsedFilter.typeIds;
    const taskTypeIds =
      task.typeIds && task.typeIds.length > 0 ? task.typeIds : task.typeId ? [task.typeId] : [];
    if (taskTypeIds.length > 0) {
      if (!taskTypeIds.some((id) => filterTypeIds.includes(id))) {
        return false;
      }
    } else {
      if (!filterTypeIds.includes(KANBAN_NO_TYPE_SENTINEL)) {
        return false;
      }
    }
  }

  // Check tagIds (AND logic — task must have ALL specified hashtags)
  if (parsedFilter.tagIds && parsedFilter.tagIds.length > 0) {
    const taskHashtags = task.hashtags ?? [];
    if (!parsedFilter.tagIds.every((tag) => taskHashtags.includes(tag))) {
      return false;
    }
  }

  // Check excludeTagIds (task must have NONE of the specified hashtags)
  if (parsedFilter.excludeTagIds && parsedFilter.excludeTagIds.length > 0) {
    const taskHashtags = task.hashtags ?? [];
    if (parsedFilter.excludeTagIds.some((tag) => taskHashtags.includes(tag))) {
      return false;
    }
  }

  // Check priorities (OR logic)
  if (parsedFilter.priorities && parsedFilter.priorities.length > 0) {
    if (!parsedFilter.priorities.includes(task.priority)) {
      return false;
    }
  }

  // Check blockerFilter (OR logic within array)
  if (parsedFilter.blockerFilter && parsedFilter.blockerFilter.length > 0) {
    const matchesAnyBlockerState = parsedFilter.blockerFilter.some((value) => {
      switch (value) {
        case 'none':
          return task.blockerCount === 0;
        case 'all-completed':
          return task.blockerCount > 0 && !task.hasUncompletedBlockers;
        case 'has-uncompleted':
          return task.hasUncompletedBlockers;
        default:
          return false;
      }
    });
    if (!matchesAnyBlockerState) {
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

  // Check subtree (task itself or any descendant)
  if (parsedFilter.subtreeTaskId) {
    const inSubtree =
      task.taskId === parsedFilter.subtreeTaskId ||
      (task.ancestorIds?.includes(parsedFilter.subtreeTaskId) ?? false);
    if (!inSubtree) {
      return false;
    }
  }

  // Check date ranges (after = inclusive, before = exclusive; missing timestamp never matches)
  const { createdAfter, createdBefore, modifiedAfter, modifiedBefore } = parsedFilter;
  if (
    createdAfter !== undefined &&
    !(task.createdAt !== undefined && task.createdAt >= createdAfter)
  ) {
    return false;
  }
  if (
    createdBefore !== undefined &&
    !(task.createdAt !== undefined && task.createdAt < createdBefore)
  ) {
    return false;
  }
  if (
    modifiedAfter !== undefined &&
    !(task.modifiedAt !== undefined && task.modifiedAt >= modifiedAfter)
  ) {
    return false;
  }
  if (
    modifiedBefore !== undefined &&
    !(task.modifiedAt !== undefined && task.modifiedAt < modifiedBefore)
  ) {
    return false;
  }

  // Rolling-window relative-date checks: recomputed against Date.now() at match time,
  // never stored as an absolute cutoff.
  const { createdWithinDays, modifiedWithinDays } = parsedFilter;
  if (createdWithinDays !== undefined) {
    const cutoff = Date.now() - createdWithinDays * MS_PER_DAY;
    if (!(task.createdAt !== undefined && task.createdAt >= cutoff)) {
      return false;
    }
  }
  if (modifiedWithinDays !== undefined) {
    const cutoff = Date.now() - modifiedWithinDays * MS_PER_DAY;
    if (!(task.modifiedAt !== undefined && task.modifiedAt >= cutoff)) {
      return false;
    }
  }

  return true;
}

/**
 * Check whether a task transitioned from not matching `filter.from` to matching
 * `filter.to`. `from` and `to` are independent and each optional.
 *
 * - `from` omitted/empty: any prior state qualifies (including task creation).
 * - `to` omitted/empty: any resulting state qualifies.
 * - `beforeTask === null` (task creation) counts as not matching a non-empty
 *   `from`, since a newly created task never matched any prior-state criteria.
 */
export function matchesTransition(
  beforeTask: FilterableTask | null,
  afterTask: FilterableTask,
  filter: TransitionFilter
): boolean {
  const { from, to } = filter;

  const fromSatisfied =
    !from || isFilterEmpty(from)
      ? true
      : beforeTask === null
        ? true
        : !matchesFilter(beforeTask, from);

  return fromSatisfied && matchesFilter(afterTask, to);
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
    (!filter.tagIds || filter.tagIds.length === 0) &&
    (!filter.excludeTagIds || filter.excludeTagIds.length === 0) &&
    (!filter.priorities || filter.priorities.length === 0) &&
    (!filter.depths || filter.depths.length === 0) &&
    (!filter.blockerFilter || filter.blockerFilter.length === 0) &&
    filter.isTerminal === undefined &&
    !filter.subtreeTaskId &&
    !hasDateCriteria(filter)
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

  if (parsedFilter.tagIds && parsedFilter.tagIds.length > 0) {
    count++;
  }

  if (parsedFilter.excludeTagIds && parsedFilter.excludeTagIds.length > 0) {
    count++;
  }

  if (parsedFilter.priorities && parsedFilter.priorities.length > 0) {
    count++;
  }

  if (parsedFilter.blockerFilter && parsedFilter.blockerFilter.length > 0) {
    count++;
  }

  if (parsedFilter.isTerminal !== undefined) {
    count++;
  }

  if (parsedFilter.depths && parsedFilter.depths.length > 0) {
    count++;
  }

  if (parsedFilter.subtreeTaskId) {
    count++;
  }

  for (const key of DATE_FILTER_KEYS) {
    if (typeof parsedFilter[key] === 'number') {
      count++;
    }
  }

  return count;
}
