/**
 * SQL Sort Builder for Smart Folders
 *
 * Translates SortConfig into SQL ORDER BY clauses.
 * Handles primary + secondary sort, pinned-first behavior,
 * and manual sort for both real folders and smart folders.
 *
 * @see plans/virtual-folders/plan-final.md Phase 2.2
 */

import type { SortConfig, SortField } from '../types/smart-folder-types.js';

/** Context for the sort query - affects how manual sort works */
export type SortContext = { type: 'folder' } | { type: 'smart-folder'; smartFolderId: string };

/** Result of building a SQL sort */
export interface SortResult {
  /** ORDER BY clause (without the ORDER BY keyword) */
  orderBy: string;
  /** JOIN clauses needed for this sort (e.g., smart folder positions) */
  joins: string;
  /** Parameterized values for ? placeholders in joins */
  params: (string | number)[];
}

/**
 * Build SQL ORDER BY clause from a SortConfig.
 *
 * Always puts pinned items first, then applies the requested sort.
 *
 * @param config - The sort configuration
 * @param context - Context for manual sort (real folder vs smart folder)
 * @returns SortResult with ORDER BY, JOINs, and params
 */
export function buildSortSQL(config: SortConfig, context?: SortContext): SortResult {
  const orderParts: string[] = [];
  let joins = '';
  const params: (string | number)[] = [];

  // Always sort pinned items first
  orderParts.push('n.pinned DESC');

  // Primary sort
  const primary = buildSortExpression(config.field, config.direction, context);
  orderParts.push(primary.expression);
  if (primary.join) {
    joins = primary.join;
  }
  params.push(...primary.params);

  // Secondary sort (optional)
  if (config.secondaryField) {
    const secondaryDir = config.secondaryDirection ?? 'asc';
    const secondary = buildSortExpression(config.secondaryField, secondaryDir, context);
    orderParts.push(secondary.expression);
    if (secondary.join && !joins) {
      joins = secondary.join;
    }
    params.push(...secondary.params);
  }

  return {
    orderBy: orderParts.join(', '),
    joins,
    params,
  };
}

interface SortExpression {
  expression: string;
  join?: string;
  params: (string | number)[];
}

function buildSortExpression(
  field: SortField,
  direction: 'asc' | 'desc',
  context?: SortContext
): SortExpression {
  const dir = direction.toUpperCase();

  switch (field) {
    case 'title':
      return { expression: `n.title COLLATE NOCASE ${dir}`, params: [] };

    case 'created':
      return { expression: `n.created ${dir}`, params: [] };

    case 'modified':
      return { expression: `n.modified ${dir}`, params: [] };

    case 'state':
      return { expression: `t.state_id ${dir}`, params: [] };

    case 'priority':
      return { expression: `t.priority ${dir}`, params: [] };

    case 'type':
      return { expression: `t.type_id ${dir}`, params: [] };

    case 'project':
      return { expression: `t.project_id ${dir}`, params: [] };

    case 'manual':
      return buildManualSort(dir, context);

    default:
      return { expression: `n.modified ${dir}`, params: [] };
  }
}

function buildManualSort(direction: string, context?: SortContext): SortExpression {
  if (context?.type === 'smart-folder') {
    // Smart folder: sort by position from smart_folder_item_positions
    return {
      expression: `sfip.position ${direction} NULLS LAST`,
      join:
        `LEFT JOIN smart_folder_item_positions sfip ` +
        `ON sfip.item_id = n.id AND sfip.smart_folder_id = ?`,
      params: [context.smartFolderId],
    };
  }

  // Real folder: sort by list_position on the notes table
  return {
    expression: `n.list_position ${direction} NULLS LAST`,
    params: [],
  };
}
