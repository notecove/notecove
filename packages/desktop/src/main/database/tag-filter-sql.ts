/**
 * Tag Filter SQL Helper
 *
 * Generates SQL WHERE clause fragments for filtering by tags.
 * Used by NoteRepository, TaskRepository, and search queries.
 */

import type { TagFilter } from '@notecove/shared';

// Re-export for convenience
export type { TagFilter } from '@notecove/shared';

/**
 * Build SQL WHERE clause fragments for tag filtering.
 *
 * @param noteIdColumn - The SQL column name for the note ID (e.g., 'notes.id', 'n.id', 't.note_id')
 * @param filter - The tag filter parameters
 * @returns Object with `clause` (SQL string to append to WHERE) and `params` (bind parameters)
 *
 * When no filters are provided, returns empty clause and no params (no performance penalty).
 *
 * Include filter uses AND logic: note must have ALL specified tags.
 * Exclude filter: note must NOT have ANY specified tags.
 */
export function buildTagFilterSQL(
  noteIdColumn: string,
  filter?: TagFilter
): { clause: string; params: (string | number)[] } {
  if (!filter) {
    return { clause: '', params: [] };
  }

  const clauses: string[] = [];
  const params: (string | number)[] = [];

  const includeIds = filter.includeTagIds?.filter((id) => id.length > 0) ?? [];
  const excludeIds = filter.excludeTagIds?.filter((id) => id.length > 0) ?? [];

  if (includeIds.length === 0 && excludeIds.length === 0) {
    return { clause: '', params: [] };
  }

  // Include: note must have ALL specified tags (AND logic)
  if (includeIds.length > 0) {
    const placeholders = includeIds.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}) GROUP BY note_id HAVING COUNT(DISTINCT tag_id) = ?)`
    );
    params.push(...includeIds, includeIds.length);
  }

  // Exclude: note must NOT have ANY specified tags
  if (excludeIds.length > 0) {
    const placeholders = excludeIds.map(() => '?').join(', ');
    clauses.push(
      `${noteIdColumn} NOT IN (SELECT note_id FROM note_tags WHERE tag_id IN (${placeholders}))`
    );
    params.push(...excludeIds);
  }

  return {
    clause: clauses.map((c) => `AND ${c}`).join(' '),
    params,
  };
}
