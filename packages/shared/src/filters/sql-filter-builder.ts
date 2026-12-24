/**
 * SQL Filter Builder for Smart Folders
 *
 * Translates FilterConfig into parameterized SQL WHERE clauses + JOINs.
 * ALL queries use parameterized values (?) exclusively - never interpolates
 * user data into SQL strings.
 *
 * @see plans/virtual-folders/plan-final.md Phase 2.1
 */

import type { FilterConfig, TaskFilterConfig } from '../types/smart-folder-types.js';

/** Result of building a SQL filter */
export interface FilterResult {
  /** WHERE clause conditions (without the WHERE keyword) */
  where: string;
  /** Parameterized values for ? placeholders */
  params: (string | number)[];
  /** JOIN clauses to prepend (e.g., FTS5 join) */
  joins: string;
  /** CTE (WITH clause) for recursive queries like subfolder traversal */
  cte: string;
  /** Which item types this filter targets */
  itemTypes: ('note' | 'task')[];
  /** Whether FTS5 full-text search is required (FROM clause must use notes_fts as primary) */
  ftsRequired: boolean;
}

/**
 * Build SQL filter clauses from a FilterConfig.
 *
 * The caller is responsible for constructing the full SELECT statement,
 * including the appropriate FROM clause for notes vs tasks vs both.
 *
 * For notes-only queries:
 *   SELECT ... FROM notes n LEFT JOIN tasks t ON t.note_id = n.id
 *   WHERE t.note_id IS NULL AND {filter.where}
 *
 * For tasks-only queries:
 *   SELECT ... FROM tasks t INNER JOIN notes n ON t.note_id = n.id
 *   INNER JOIN project_states ps ON t.state_id = ps.id AND t.project_id = ps.project_id
 *   WHERE {filter.where}
 *
 * For both:
 *   UNION of the above two queries
 *
 * @param config - The filter configuration
 * @param noteIdColumn - Column name for the note ID (default: 'n.id')
 * @returns FilterResult with WHERE, params, JOINs, CTE, and item types
 */
export function buildFilterSQL(config: FilterConfig, noteIdColumn = 'n.id'): FilterResult {
  const mandatoryClauses: string[] = [];
  const mandatoryParams: (string | number)[] = [];
  const userClauses: string[] = [];
  const userParams: (string | number)[] = [];
  let joins = '';
  let cte = '';

  // Mandatory: always exclude deleted items
  mandatoryClauses.push('n.deleted = 0');

  // noteIdAllowList — semantic search pre-filter; always mandatory (AND, never OR'd with user clauses)
  if (config.noteIdAllowList && config.noteIdAllowList.length > 0) {
    const placeholders = config.noteIdAllowList.map(() => '?').join(', ');
    mandatoryClauses.push(`${noteIdColumn} IN (${placeholders})`);
    mandatoryParams.push(...config.noteIdAllowList);
  } else if (config.noteIdAllowList?.length === 0) {
    // Empty allowlist means semantic search returned nothing — match nothing
    mandatoryClauses.push('0 = 1');
  }

  // Folder scope
  buildFolderFilter(config, mandatoryClauses, mandatoryParams, (c) => {
    cte = c;
  });

  // Tag filter
  buildTagFilter(config, noteIdColumn, userClauses, userParams);

  // Text search (FTS5)
  const ftsJoin = buildTextSearchFilter(config, noteIdColumn, userClauses, userParams);
  if (ftsJoin) {
    joins = ftsJoin;
  }

  // Date range filters
  buildDateFilters(config, userClauses, userParams);

  // Task-specific filters (only when tasks are included)
  if (config.itemTypes.includes('task') && config.task) {
    buildTaskFilters(config.task, userClauses, userParams);
  }

  // Combine user clauses with AND or OR
  let userWhere = '';
  if (userClauses.length > 0) {
    const combiner = config.combineMode === 'or' ? ' OR ' : ' AND ';
    userWhere = userClauses.join(combiner);
  }

  // Build final WHERE: mandatory AND (user conditions)
  let where = mandatoryClauses.join(' AND ');
  if (userWhere) {
    if (config.combineMode === 'or' && userClauses.length > 1) {
      where += ` AND (${userWhere})`;
    } else {
      where += ` AND ${userWhere}`;
    }
  }

  return {
    where,
    params: [...mandatoryParams, ...userParams],
    joins,
    cte,
    itemTypes: [...config.itemTypes],
    ftsRequired: joins !== '',
  };
}

// ============================================================================
// FOLDER SCOPE
// ============================================================================

function buildFolderFilter(
  config: FilterConfig,
  clauses: string[],
  params: (string | number)[],
  setCte: (cte: string) => void
): void {
  const folderIds = config.folderIds;
  if (!folderIds || folderIds.length === 0) {
    return;
  }

  if (config.includeSubfolders) {
    // Build recursive CTE for subfolder tree
    const placeholders = folderIds.map(() => '?').join(', ');
    setCte(
      `WITH RECURSIVE folder_tree AS (` +
        `SELECT id FROM folders WHERE id IN (${placeholders}) ` +
        `UNION ALL ` +
        `SELECT f.id FROM folders f JOIN folder_tree ft ON f.parent_id = ft.id WHERE f.deleted = 0` +
        `)`
    );
    params.push(...folderIds);
    clauses.push('n.folder_id IN (SELECT id FROM folder_tree)');
  } else {
    const placeholders = folderIds.map(() => '?').join(', ');
    clauses.push(`n.folder_id IN (${placeholders})`);
    params.push(...folderIds);
  }
}

// ============================================================================
// TAG FILTER
// ============================================================================

function buildTagFilter(
  config: FilterConfig,
  noteIdColumn: string,
  clauses: string[],
  params: (string | number)[]
): void {
  if (!config.tagFilter) {
    return;
  }

  // Prefer name-based lookup (cross-profile compatible) over ID-based (profile-local)
  const includeNames = config.tagFilter.includeTagNames?.filter((n) => n.length > 0) ?? [];
  const excludeNames = config.tagFilter.excludeTagNames?.filter((n) => n.length > 0) ?? [];
  const includeIds =
    includeNames.length === 0
      ? (config.tagFilter.includeTagIds?.filter((id) => id.length > 0) ?? [])
      : [];
  const excludeIds =
    excludeNames.length === 0
      ? (config.tagFilter.excludeTagIds?.filter((id) => id.length > 0) ?? [])
      : [];

  if (
    includeNames.length === 0 &&
    excludeNames.length === 0 &&
    includeIds.length === 0 &&
    excludeIds.length === 0
  ) {
    return;
  }

  // Include by name: note must have ALL specified tags (AND logic, resolved via tags table)
  if (includeNames.length > 0) {
    const placeholders = includeNames.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} IN (SELECT nt.note_id FROM note_tags nt INNER JOIN tags t ON nt.tag_id = t.id WHERE t.name IN (${placeholders}) GROUP BY nt.note_id HAVING COUNT(DISTINCT nt.tag_id) = ?)`
    );
    params.push(...includeNames, includeNames.length);
  }

  // Exclude by name: note must NOT have ANY of the specified tags
  if (excludeNames.length > 0) {
    const placeholders = excludeNames.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} NOT IN (SELECT nt.note_id FROM note_tags nt INNER JOIN tags t ON nt.tag_id = t.id WHERE t.name IN (${placeholders}))`
    );
    params.push(...excludeNames);
  }

  // Fallback: include by ID (legacy, profile-local)
  if (includeIds.length > 0) {
    const placeholders = includeIds.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}) GROUP BY note_id HAVING COUNT(DISTINCT tag_id) = ?)`
    );
    params.push(...includeIds, includeIds.length);
  }

  // Fallback: exclude by ID (legacy, profile-local)
  if (excludeIds.length > 0) {
    const placeholders = excludeIds.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} NOT IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}))`
    );
    params.push(...excludeIds);
  }
}

// ============================================================================
// TEXT SEARCH (FTS5)
// ============================================================================

function buildTextSearchFilter(
  config: FilterConfig,
  noteIdColumn: string,
  clauses: string[],
  params: (string | number)[]
): string | null {
  if (!config.textSearch || config.textSearch.trim().length === 0) {
    return null;
  }

  let searchTerm = config.textSearch.trim();

  // Transform hashtags and slash commands to match the FTS index format.
  searchTerm = searchTerm.replace(/#(\w+)/g, '__hashtag__$1');
  searchTerm = searchTerm.replace(/\/(\w+)/g, '__slash__$1');

  // Build a safe FTS5 query expression word-by-word.
  // Characters like ' " ( ) ^ have special meaning in FTS5 query syntax — a bare
  // apostrophe (e.g. in "I'm") causes a parse error even with parameterized queries
  // because the bound value is still parsed as a query expression by FTS5.
  // Words with special chars are wrapped in double-quotes so FTS5 treats them literally.
  const fts5SpecialChars = /[/@:.^$(){}[\]\\|!&~<>'\-,;%?=`+]/;
  searchTerm = searchTerm
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => {
      // Already a quoted phrase — pass through
      if (word.startsWith('"') && word.endsWith('"')) return word;
      // User-supplied wildcard — pass through
      if (word.includes('*')) return word;
      if (fts5SpecialChars.test(word)) {
        // Escape inner double-quotes and wrap; add prefix wildcard for longer words
        const escaped = word.replace(/"/g, '""');
        return word.length >= 3 ? `"${escaped}"*` : `"${escaped}"`;
      }
      return word.length >= 3 ? `${word}*` : word;
    })
    .join(' ');

  if (!searchTerm) return null;

  // Join notes_fts for FTS5 full-text search
  clauses.push(`notes_fts MATCH ?`);
  params.push(searchTerm);

  return `INNER JOIN notes_fts ON notes_fts.note_id = ${noteIdColumn}`;
}

// ============================================================================
// DATE RANGE FILTERS
// ============================================================================

function buildDateFilters(
  config: FilterConfig,
  clauses: string[],
  params: (string | number)[]
): void {
  if (config.createdAfter !== null) {
    clauses.push('n.created >= ?');
    params.push(config.createdAfter);
  }

  if (config.createdBefore !== null) {
    clauses.push('n.created <= ?');
    params.push(config.createdBefore);
  }

  if (config.modifiedAfter !== null) {
    clauses.push('n.modified >= ?');
    params.push(config.modifiedAfter);
  }

  if (config.modifiedBefore !== null) {
    clauses.push('n.modified <= ?');
    params.push(config.modifiedBefore);
  }
}

// ============================================================================
// TASK-SPECIFIC FILTERS
// ============================================================================

function buildTaskFilters(
  task: TaskFilterConfig,
  clauses: string[],
  params: (string | number)[]
): void {
  // Per-project state filtering (replaces projectIds + stateIds when present)
  if (task.statesByProject && Object.keys(task.statesByProject).length > 0) {
    const orParts: string[] = [];
    for (const [projectId, stateIds] of Object.entries(task.statesByProject)) {
      if (stateIds.length === 0) {
        orParts.push(`t.project_id = ?`);
        params.push(projectId);
      } else {
        const placeholders = stateIds.map(() => '?').join(', ');
        orParts.push(`(t.project_id = ? AND t.state_id IN (${placeholders}))`);
        params.push(projectId, ...stateIds);
      }
    }
    clauses.push(`(${orParts.join(' OR ')})`);
  } else {
    // Project IDs (flat, backwards compat)
    if (task.projectIds && task.projectIds.length > 0) {
      const placeholders = task.projectIds.map(() => '?').join(', ');
      clauses.push(`t.project_id IN (${placeholders})`);
      params.push(...task.projectIds);
    }

    // State IDs (flat, backwards compat)
    if (task.stateIds && task.stateIds.length > 0) {
      const placeholders = task.stateIds.map(() => '?').join(', ');
      clauses.push(`t.state_id IN (${placeholders})`);
      params.push(...task.stateIds);
    }
  }

  // Terminal state
  // Use != null (loose) to guard against both null and undefined (missing key in stored JSON)
  if (task.isTerminal != null) {
    clauses.push(
      `EXISTS (SELECT 1 FROM project_states ps WHERE ps.id = t.state_id AND ps.project_id = t.project_id AND ps.is_terminal = ?)`
    );
    params.push(task.isTerminal ? 1 : 0);
  }

  // Per-project type filtering (replaces typeIds when present)
  if (task.typesByProject && Object.keys(task.typesByProject).length > 0) {
    const orParts: string[] = [];
    for (const [projectId, typeIds] of Object.entries(task.typesByProject)) {
      if (typeIds.length > 0) {
        const placeholders = typeIds.map(() => '?').join(', ');
        orParts.push(`(t.project_id = ? AND t.type_id IN (${placeholders}))`);
        params.push(projectId, ...typeIds);
      }
    }
    if (orParts.length > 0) {
      clauses.push(`(${orParts.join(' OR ')})`);
    }
  } else if (task.typeIds && task.typeIds.length > 0) {
    // Type IDs (flat, backwards compat)
    const placeholders = task.typeIds.map(() => '?').join(', ');
    clauses.push(`t.type_id IN (${placeholders})`);
    params.push(...task.typeIds);
  }

  // Priority range
  // Use != null (loose) to guard against both null and undefined (missing key in stored JSON)
  if (task.minPriority != null) {
    clauses.push('t.priority >= ?');
    params.push(task.minPriority);
  }
  if (task.maxPriority != null) {
    clauses.push('t.priority <= ?');
    params.push(task.maxPriority);
  }

  // Has parent
  if (task.hasParent != null) {
    clauses.push(task.hasParent ? 't.parent_task_id IS NOT NULL' : 't.parent_task_id IS NULL');
  }

  // Has children
  if (task.hasChildren != null) {
    if (task.hasChildren) {
      clauses.push('EXISTS (SELECT 1 FROM tasks child WHERE child.parent_task_id = t.note_id)');
    } else {
      clauses.push('NOT EXISTS (SELECT 1 FROM tasks child WHERE child.parent_task_id = t.note_id)');
    }
  }

  // Has blockers
  if (task.hasBlockers != null) {
    if (task.hasBlockers) {
      clauses.push(
        `EXISTS (SELECT 1 FROM task_relationships tr WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks')`
      );
    } else {
      clauses.push(
        `NOT EXISTS (SELECT 1 FROM task_relationships tr WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks')`
      );
    }
  }

  // Has uncompleted blockers
  // Use != null (loose) to guard against both null and undefined (missing key in stored JSON)
  if (task.hasUncompletedBlockers != null) {
    if (task.hasUncompletedBlockers) {
      clauses.push(
        `EXISTS (SELECT 1 FROM task_relationships tr ` +
          `JOIN tasks bt ON tr.related_task_id = bt.note_id ` +
          `JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id ` +
          `WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks' AND bps.is_terminal = 0)`
      );
    } else {
      clauses.push(
        `NOT EXISTS (SELECT 1 FROM task_relationships tr ` +
          `JOIN tasks bt ON tr.related_task_id = bt.note_id ` +
          `JOIN project_states bps ON bt.state_id = bps.id AND bt.project_id = bps.project_id ` +
          `WHERE tr.task_id = t.note_id AND tr.relationship_type = 'blocks' AND bps.is_terminal = 0)`
      );
    }
  }
}
