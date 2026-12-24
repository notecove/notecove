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
  'NULL AS parent_task_id',
  // Task-specific denormalized fields (NULL for notes)
  'NULL AS state_name',
  'NULL AS state_color',
  '0 AS is_terminal',
  'NULL AS type_names_json',
  '0 AS child_count',
  '0 AS uncompleted_blocker_count',
  'NULL AS project_slug_prefix',
  'NULL AS folder_list_position',
  'NULL AS task_list_position',
  'NULL AS task_position',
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
  't.parent_task_id',
  // Task-specific denormalized fields via JOINs/subqueries
  'ps.name AS state_name',
  'ps.color AS state_color',
  'ps.is_terminal',
  `(SELECT json_group_array(pt2.name) FROM json_each(COALESCE(t.type_ids_json, CASE WHEN t.type_id IS NOT NULL THEN json_array(t.type_id) ELSE '[]' END)) je JOIN project_types pt2 ON pt2.id = je.value AND pt2.project_id = t.project_id) AS type_names_json`,
  '(SELECT COUNT(*) FROM tasks c WHERE c.parent_task_id = t.note_id) AS child_count',
  `(SELECT COUNT(*) FROM task_relationships tr
    JOIN tasks bt ON tr.related_task_id = bt.note_id
    JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id
    WHERE tr.task_id = t.note_id
    AND tr.relationship_type = 'blocks'
    AND bps.is_terminal = 0) AS uncompleted_blocker_count`,
  'p.slug_prefix AS project_slug_prefix',
  't.folder_list_position',
  't.list_position AS task_list_position',
  't.position AS task_position',
].join(', ');

// JOINs required for task denormalized fields (state, type, project)
const TASK_DENORM_JOINS = [
  'INNER JOIN projects p ON t.project_id = p.id',
  'INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id',
].join(' ');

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
  // FTS5 MATCH requires the FTS virtual table to be the primary FROM table
  if (filter.ftsRequired) {
    parts.push('FROM notes_fts');
    parts.push('INNER JOIN notes n ON notes_fts.note_id = n.id');
    parts.push('LEFT JOIN tasks t ON t.note_id = n.id');
  } else {
    parts.push('FROM notes n');
    parts.push('LEFT JOIN tasks t ON t.note_id = n.id');
    if (filter.joins) {
      parts.push(filter.joins);
    }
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
  // FTS5 MATCH requires the FTS virtual table to be the primary FROM table
  if (filter.ftsRequired) {
    parts.push('FROM notes_fts');
    parts.push('INNER JOIN notes n ON notes_fts.note_id = n.id');
    parts.push('INNER JOIN tasks t ON t.note_id = n.id');
  } else {
    parts.push('FROM tasks t');
    parts.push('INNER JOIN notes n ON t.note_id = n.id');
    if (filter.joins) {
      parts.push(filter.joins);
    }
  }
  // Task denormalized field JOINs (state, type, project)
  parts.push(TASK_DENORM_JOINS);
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

  // For UNION queries, the outer ORDER BY can only reference columns in the
  // inner SELECT. If the sort uses JOINed columns not in the standard column
  // lists (e.g., sfip.position for manual sort), add them as extra columns.
  const extraSortColumn = sort.joins ? ', sfip.position AS _sort_position' : '';

  // Wrap UNION in a subquery so ORDER BY applies to the combined result
  parts.push('SELECT * FROM (');

  // Notes half
  const notesParts: string[] = [];
  notesParts.push(`SELECT ${NOTE_COLUMNS}${extraSortColumn}`);
  // FTS5 MATCH requires the FTS virtual table to be the primary FROM table
  if (noteFilter.ftsRequired) {
    notesParts.push('FROM notes_fts');
    notesParts.push('INNER JOIN notes n ON notes_fts.note_id = n.id');
    notesParts.push('LEFT JOIN tasks t ON t.note_id = n.id');
  } else {
    notesParts.push('FROM notes n');
    notesParts.push('LEFT JOIN tasks t ON t.note_id = n.id');
    if (noteFilter.joins) {
      notesParts.push(noteFilter.joins);
    }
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
  tasksParts.push(`SELECT ${TASK_COLUMNS}${extraSortColumn}`);
  // FTS5 MATCH requires the FTS virtual table to be the primary FROM table
  if (taskFilter.ftsRequired) {
    tasksParts.push('FROM notes_fts');
    tasksParts.push('INNER JOIN notes n ON notes_fts.note_id = n.id');
    tasksParts.push('INNER JOIN tasks t ON t.note_id = n.id');
  } else {
    tasksParts.push('FROM tasks t');
    tasksParts.push('INNER JOIN notes n ON t.note_id = n.id');
  }
  if (!taskFilter.ftsRequired && taskFilter.joins) {
    tasksParts.push(taskFilter.joins);
  }
  // Task denormalized field JOINs (state, type, project)
  tasksParts.push(TASK_DENORM_JOINS);
  if (sort.joins) {
    tasksParts.push(sort.joins);
  }
  tasksParts.push(`WHERE ${taskFilter.where}`);
  params.push(...getNonCteParams(taskFilter));
  params.push(...sort.params);

  parts.push(tasksParts.join(' '));

  // Close subquery
  parts.push(')');

  // ORDER BY on the combined result - strip table qualifiers (n., t., sfip.)
  // because the outer SELECT * FROM (...) only sees unqualified column names.
  // Also remap sfip.position -> _sort_position (the alias we added above).
  let outerOrderBy = sort.orderBy.replace(/\b(n|t)\./g, '');
  outerOrderBy = outerOrderBy.replace(/\bsfip\.position\b/g, '_sort_position');
  parts.push(`ORDER BY ${outerOrderBy}`);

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
