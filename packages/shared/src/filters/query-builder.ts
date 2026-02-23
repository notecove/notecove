/**
 * Unified Query Builder for Smart Folders and Folder Views
 *
 * Composes SQL filter + sort builders into complete executable queries.
 * Handles UNION ALL for mixed note+task results, JOIN deduplication,
 * and proper parameter ordering.
 *
 * @see plans/virtual-folders/plan-final.md Phase 2.3
 */

import type { FilterConfig, SortConfig } from '../types/smart-folder-types.js';
import { buildFilterSQL, type FilterResult } from './sql-filter-builder.js';
import { buildSortSQL, type SortContext, type SortResult } from './sql-sort-builder.js';

/** Result of building a complete query */
export interface QueryResult {
  /** Complete SQL query ready for execution */
  sql: string;
  /** Parameterized values in order */
  params: (string | number)[];
}

/** Pagination options */
export interface PaginationOptions {
  limit?: number;
  offset?: number;
}

// Column lists for consistent UNION ALL queries
const NOTE_COLUMNS = [
  "'note' AS item_type",
  'n.id',
  'n.title',
  'n.sd_id',
  'n.folder_id',
  'n.created',
  'n.modified',
  'n.pinned',
  'n.content_preview',
  'n.list_position',
  'NULL AS project_id',
  'NULL AS state_id',
  'NULL AS priority',
  'NULL AS type_id',
  'NULL AS color',
  'NULL AS parent_task_id',
].join(', ');

const TASK_COLUMNS = [
  "'task' AS item_type",
  'n.id',
  'n.title',
  'n.sd_id',
  'n.folder_id',
  'n.created',
  'n.modified',
  'n.pinned',
  'n.content_preview',
  'n.list_position',
  't.project_id',
  't.state_id',
  't.priority',
  't.type_id',
  't.color',
  't.parent_task_id',
].join(', ');

/**
 * Build a complete query for a smart folder.
 *
 * @param smartFolderId - The smart folder ID (used as sort context for manual sort)
 * @param filterConfig - The filter configuration
 * @param sortConfig - The sort configuration
 * @param pagination - Optional limit/offset
 * @returns Complete SQL query and params
 */
export function buildSmartFolderQuery(
  smartFolderId: string,
  filterConfig: FilterConfig,
  sortConfig: SortConfig,
  pagination?: PaginationOptions
): QueryResult {
  const sortContext: SortContext = { type: 'smart-folder', smartFolderId };
  const sort = buildSortSQL(sortConfig, sortContext);
  const itemTypes = filterConfig.itemTypes;

  if (itemTypes.length === 1 && itemTypes[0] === 'note') {
    return buildNotesOnlyQuery(filterConfig, sort, pagination);
  }

  if (itemTypes.length === 1 && itemTypes[0] === 'task') {
    return buildTasksOnlyQuery(filterConfig, sort, pagination);
  }

  // Both notes and tasks - UNION ALL
  return buildUnionQuery(filterConfig, sort, pagination);
}

/**
 * Build a complete query for a folder view (real folder, not smart folder).
 *
 * Shows all notes + tasks in a specific folder with the given sort.
 *
 * @param folderId - The folder to scope to
 * @param sortConfig - The sort configuration
 * @param viewFilter - Optional filter to restrict to notes-only or tasks-only
 * @param pagination - Optional limit/offset
 * @returns Complete SQL query and params
 */
export function buildFolderViewQuery(
  folderId: string,
  sortConfig: SortConfig,
  viewFilter?: { itemTypes: ('note' | 'task')[] },
  pagination?: PaginationOptions
): QueryResult {
  const sortContext: SortContext = { type: 'folder' };
  const sort = buildSortSQL(sortConfig, sortContext);
  const itemTypes = viewFilter?.itemTypes ?? ['note', 'task'];

  // Build a minimal filter for folder scoping
  const folderFilter: FilterConfig = {
    version: 1,
    itemTypes,
    folderIds: [folderId],
    includeSubfolders: false,
    tagFilter: null,
    task: undefined,
    textSearch: null,
    createdAfter: null,
    createdBefore: null,
    modifiedAfter: null,
    modifiedBefore: null,
    combineMode: 'and',
  };

  if (itemTypes.length === 1 && itemTypes[0] === 'note') {
    return buildNotesOnlyQuery(folderFilter, sort, pagination);
  }

  if (itemTypes.length === 1 && itemTypes[0] === 'task') {
    return buildTasksOnlyQuery(folderFilter, sort, pagination);
  }

  return buildUnionQuery(folderFilter, sort, pagination);
}

// ============================================================================
// INTERNAL QUERY BUILDERS
// ============================================================================

function buildNotesOnlyQuery(
  filterConfig: FilterConfig,
  sort: SortResult,
  pagination?: PaginationOptions
): QueryResult {
  const filter = buildFilterSQL(filterConfig);
  const params: (string | number)[] = [];
  const parts: string[] = [];

  // CTE
  if (filter.cte) {
    parts.push(filter.cte);
    params.push(...getCteParams(filter));
  }

  // SELECT
  parts.push(`SELECT ${NOTE_COLUMNS}`);

  // FROM + JOINs
  parts.push('FROM notes n');
  parts.push('LEFT JOIN tasks t ON t.note_id = n.id');
  if (filter.joins) {
    parts.push(filter.joins);
  }
  if (sort.joins) {
    parts.push(sort.joins);
  }

  // WHERE
  const whereClause = filter.where ? `${filter.where} AND t.note_id IS NULL` : 't.note_id IS NULL';
  parts.push(`WHERE ${whereClause}`);
  params.push(...getNonCteParams(filter));
  params.push(...sort.params);

  // ORDER BY
  parts.push(`ORDER BY ${sort.orderBy}`);

  // LIMIT / OFFSET
  appendPagination(parts, params, pagination);

  return { sql: parts.join(' '), params };
}

function buildTasksOnlyQuery(
  filterConfig: FilterConfig,
  sort: SortResult,
  pagination?: PaginationOptions
): QueryResult {
  const filter = buildFilterSQL(filterConfig);
  const params: (string | number)[] = [];
  const parts: string[] = [];

  // CTE
  if (filter.cte) {
    parts.push(filter.cte);
    params.push(...getCteParams(filter));
  }

  // SELECT
  parts.push(`SELECT ${TASK_COLUMNS}`);

  // FROM + JOINs
  parts.push('FROM tasks t');
  parts.push('INNER JOIN notes n ON t.note_id = n.id');
  if (filter.joins) {
    parts.push(filter.joins);
  }
  if (sort.joins) {
    parts.push(sort.joins);
  }

  // WHERE
  parts.push(`WHERE ${filter.where}`);
  params.push(...getNonCteParams(filter));
  params.push(...sort.params);

  // ORDER BY
  parts.push(`ORDER BY ${sort.orderBy}`);

  // LIMIT / OFFSET
  appendPagination(parts, params, pagination);

  return { sql: parts.join(' '), params };
}

function buildUnionQuery(
  filterConfig: FilterConfig,
  sort: SortResult,
  pagination?: PaginationOptions
): QueryResult {
  // Build filter results for each half
  const noteFilter = buildFilterSQL(filterConfig);
  const taskFilter = buildFilterSQL(filterConfig);
  const params: (string | number)[] = [];
  const parts: string[] = [];

  // CTE (shared - only need it once, before the outer SELECT)
  if (noteFilter.cte) {
    parts.push(noteFilter.cte);
    params.push(...getCteParams(noteFilter));
  }

  // Wrap UNION in a subquery so ORDER BY applies to the combined result
  parts.push('SELECT * FROM (');

  // Notes half
  const notesParts: string[] = [];
  notesParts.push(`SELECT ${NOTE_COLUMNS}`);
  notesParts.push('FROM notes n');
  notesParts.push('LEFT JOIN tasks t ON t.note_id = n.id');
  if (noteFilter.joins) {
    notesParts.push(noteFilter.joins);
  }
  // For notes in UNION, include sort JOINs so sort columns are available
  if (sort.joins) {
    notesParts.push(sort.joins);
  }
  const noteWhere = noteFilter.where
    ? `${noteFilter.where} AND t.note_id IS NULL`
    : 't.note_id IS NULL';
  notesParts.push(`WHERE ${noteWhere}`);
  params.push(...getNonCteParams(noteFilter));
  params.push(...sort.params);

  parts.push(notesParts.join(' '));
  parts.push('UNION ALL');

  // Tasks half
  const tasksParts: string[] = [];
  tasksParts.push(`SELECT ${TASK_COLUMNS}`);
  tasksParts.push('FROM tasks t');
  tasksParts.push('INNER JOIN notes n ON t.note_id = n.id');
  if (taskFilter.joins) {
    tasksParts.push(taskFilter.joins);
  }
  if (sort.joins) {
    tasksParts.push(sort.joins);
  }
  tasksParts.push(`WHERE ${taskFilter.where}`);
  params.push(...getNonCteParams(taskFilter));
  params.push(...sort.params);

  parts.push(tasksParts.join(' '));

  // Close subquery
  parts.push(')');

  // ORDER BY on the combined result
  parts.push(`ORDER BY ${sort.orderBy}`);

  // LIMIT / OFFSET
  appendPagination(parts, params, pagination);

  return { sql: parts.join(' '), params };
}

// ============================================================================
// HELPERS
// ============================================================================

/**
 * Extract CTE params from a FilterResult.
 * CTE params are the folder IDs that come before the WHERE params.
 * We detect them by checking if a CTE exists and the filter has folderIds.
 */
function getCteParams(filter: FilterResult): (string | number)[] {
  if (!filter.cte) return [];
  // CTE params are at the beginning of filter.params - they're the folder IDs
  // used in the WITH RECURSIVE clause. The rest are WHERE clause params.
  // We need to figure out how many params belong to the CTE.
  // The CTE uses placeholders for folder IDs in the IN clause.
  const placeholderCount = (filter.cte.match(/\?/g) || []).length;
  return filter.params.slice(0, placeholderCount);
}

function getNonCteParams(filter: FilterResult): (string | number)[] {
  if (!filter.cte) return [...filter.params];
  const placeholderCount = (filter.cte.match(/\?/g) || []).length;
  return filter.params.slice(placeholderCount);
}

function appendPagination(
  parts: string[],
  params: (string | number)[],
  pagination?: PaginationOptions
): void {
  if (pagination?.limit !== undefined) {
    parts.push('LIMIT ?');
    params.push(pagination.limit);
    if (pagination.offset !== undefined) {
      parts.push('OFFSET ?');
      params.push(pagination.offset);
    }
  }
}
