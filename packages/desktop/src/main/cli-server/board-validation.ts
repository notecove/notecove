import { generateBase32Id, MAX_COLUMN_SORT_CRITERIA } from '@notecove/shared';
import type { KanbanBoardConfig, KanbanColumnConfig } from '@notecove/shared';

/**
 * Validation/normalisation for board and column input arriving over the CLI (GH #51).
 *
 * Lives in cli-server (not shared/utils/kanban-filter.ts) on purpose. Known filter keys are
 * type-checked; unknown keys pass through with a warning so filter fields added by in-flight
 * work do not break CLI writes. Ids are always generated here — never accepted from the CLI.
 */

export class BoardValidationError extends Error {}

export type BoardType = 'state-based' | 'custom';

export interface ProjectRefs {
  stateIds: ReadonlySet<string>;
  typeIds: ReadonlySet<string>;
}

const NO_TYPE_SENTINEL = '__no_type__';
const BLOCKER_VALUES = ['none', 'all-completed', 'has-uncompleted'];
const DEPTH_VALUES = [
  'root',
  'leaf',
  'parent',
  'has-parent',
  'has-grandchildren',
  'has-great-grandchildren',
];
const KNOWN_FILTER_KEYS = new Set([
  'stateIds',
  'typeIds',
  'tagIds',
  'excludeTagIds',
  'priorities',
  'blockerFilter',
  'isTerminal',
  'depths',
  'createdAfter',
  'createdBefore',
  'modifiedAfter',
  'modifiedBefore',
  'createdWithinDays',
  'modifiedWithinDays',
]);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function stringArray(value: unknown, key: string): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new BoardValidationError(`filter.${key} must be an array of strings`);
  }
  return value as string[];
}

function enumArray(value: unknown, key: string, allowed: string[]): string[] {
  const values = stringArray(value, key);
  const bad = values.filter((v) => !allowed.includes(v));
  if (bad.length > 0) {
    throw new BoardValidationError(
      `filter.${key} has invalid value(s): ${bad.join(', ')} (allowed: ${allowed.join(', ')})`
    );
  }
  return values;
}

/**
 * Validate a column filter (object or JSON string) and return it serialised, or undefined if
 * it is empty. Unknown keys are preserved and reported via `warnings`.
 */
export function normalizeFilter(
  raw: unknown,
  refs: ProjectRefs,
  warnings: string[]
): string | undefined {
  let filter: unknown = raw;
  if (typeof raw === 'string') {
    try {
      filter = JSON.parse(raw);
    } catch {
      throw new BoardValidationError('filter is not valid JSON');
    }
  }
  if (!isRecord(filter)) {
    throw new BoardValidationError('filter must be a JSON object');
  }

  for (const [key, value] of Object.entries(filter)) {
    switch (key) {
      case 'stateIds': {
        const unknown = stringArray(value, key).filter((id) => !refs.stateIds.has(id));
        if (unknown.length > 0) {
          throw new BoardValidationError(
            `filter.stateIds references unknown state id(s): ${unknown.join(', ')}`
          );
        }
        break;
      }
      case 'typeIds': {
        const unknown = stringArray(value, key).filter(
          (id) => id !== NO_TYPE_SENTINEL && !refs.typeIds.has(id)
        );
        if (unknown.length > 0) {
          throw new BoardValidationError(
            `filter.typeIds references unknown type id(s): ${unknown.join(', ')}`
          );
        }
        break;
      }
      case 'tagIds':
        stringArray(value, key);
        break;
      case 'excludeTagIds': {
        const excluded = stringArray(value, key);
        const included = filter['tagIds'];
        const both = Array.isArray(included)
          ? excluded.filter((tag) => (included as unknown[]).includes(tag))
          : [];
        if (both.length > 0) {
          throw new BoardValidationError(
            `filter.excludeTagIds must not repeat filter.tagIds entries: ${both.join(', ')}`
          );
        }
        break;
      }
      case 'priorities':
        if (
          !Array.isArray(value) ||
          value.some((p) => !Number.isInteger(p) || (p as number) < 1 || (p as number) > 5)
        ) {
          throw new BoardValidationError('filter.priorities must be an array of integers 1-5');
        }
        break;
      case 'blockerFilter':
        enumArray(value, key, BLOCKER_VALUES);
        break;
      case 'depths':
        enumArray(value, key, DEPTH_VALUES);
        break;
      case 'isTerminal':
        if (typeof value !== 'boolean') {
          throw new BoardValidationError('filter.isTerminal must be a boolean');
        }
        break;
      case 'createdAfter':
      case 'createdBefore':
      case 'modifiedAfter':
      case 'modifiedBefore':
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          throw new BoardValidationError(`filter.${key} must be a unix-ms timestamp (number)`);
        }
        break;
      case 'createdWithinDays':
      case 'modifiedWithinDays':
        if (!Number.isInteger(value) || (value as number) < 0) {
          throw new BoardValidationError(`filter.${key} must be a non-negative integer (days)`);
        }
        break;
      default:
        if (!KNOWN_FILTER_KEYS.has(key)) {
          warnings.push(`Unknown filter key "${key}" was saved as-is (not validated)`);
        }
    }
  }

  return Object.keys(filter).length === 0 ? undefined : JSON.stringify(filter);
}

const SORT_KEYS = ['priority', 'created', 'modified', 'type', 'tag'];
const SORT_DIRECTIONS = ['asc', 'desc'];
const SORT_TAG_MODES = ['numeric', 'natural', 'lexical'];

/**
 * Validate a column sort (object or JSON string) and return it serialised (GH #54).
 * Stricter than the parser the apps use: the CLI reports mistakes instead of ignoring them.
 */
export function normalizeSort(raw: unknown): string {
  let sort: unknown = raw;
  if (typeof raw === 'string') {
    try {
      sort = JSON.parse(raw);
    } catch {
      throw new BoardValidationError('sort is not valid JSON');
    }
  }
  if (!isRecord(sort)) {
    throw new BoardValidationError('sort must be an object with a criteria array');
  }
  const criteria = sort['criteria'];
  if (!Array.isArray(criteria)) {
    throw new BoardValidationError('sort.criteria must be an array');
  }
  if (criteria.length === 0) {
    throw new BoardValidationError('sort.criteria needs at least one criterion');
  }
  if (criteria.length > MAX_COLUMN_SORT_CRITERIA) {
    throw new BoardValidationError(
      `sort.criteria allows at most ${MAX_COLUMN_SORT_CRITERIA} criteria`
    );
  }

  const seen = new Set<string>();
  const normalized = criteria.map((c: unknown, i: number) => {
    const at = `sort.criteria[${i}]`;
    if (!isRecord(c)) throw new BoardValidationError(`${at} must be an object`);
    const key = c['key'];
    if (typeof key !== 'string' || !SORT_KEYS.includes(key)) {
      throw new BoardValidationError(`${at}.key must be one of: ${SORT_KEYS.join(', ')}`);
    }
    if (seen.has(key)) {
      throw new BoardValidationError(`${at}.key "${key}" is used more than once`);
    }
    seen.add(key);
    const direction = c['direction'];
    if (typeof direction !== 'string' || !SORT_DIRECTIONS.includes(direction)) {
      throw new BoardValidationError(`${at}.direction must be "asc" or "desc"`);
    }
    if (key !== 'tag') {
      if (c['tagPrefix'] !== undefined || c['tagMode'] !== undefined) {
        throw new BoardValidationError(`${at}.tagPrefix and tagMode are only valid for key "tag"`);
      }
      return { key, direction };
    }
    const tagPrefix = c['tagPrefix'];
    if (typeof tagPrefix !== 'string' || tagPrefix.replace(/^#/, '').trim() === '') {
      throw new BoardValidationError(`${at}.tagPrefix is required for key "tag"`);
    }
    const tagMode = c['tagMode'] ?? 'numeric';
    if (typeof tagMode !== 'string' || !SORT_TAG_MODES.includes(tagMode)) {
      throw new BoardValidationError(`${at}.tagMode must be one of: ${SORT_TAG_MODES.join(', ')}`);
    }
    return { key, direction, tagPrefix, tagMode };
  });

  return JSON.stringify({ criteria: normalized });
}

export function validateBoardName(name: unknown): string {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new BoardValidationError('board name must be a non-empty string');
  }
  return name.trim();
}

export function validateBoardType(boardType: unknown): BoardType {
  if (boardType !== 'state-based' && boardType !== 'custom') {
    throw new BoardValidationError("boardType must be 'state-based' or 'custom'");
  }
  return boardType;
}

/**
 * Build a validated column. `existingIds` are the ids of columns already on the board — a
 * supplied `id` is honoured only if it matches one (so replacement keeps identity); any other
 * client-supplied id is ignored and a new one generated.
 */
export function buildColumn(
  raw: unknown,
  boardType: BoardType,
  refs: ProjectRefs,
  order: number,
  warnings: string[],
  existingIds: ReadonlySet<string> = new Set()
): KanbanColumnConfig {
  if (!isRecord(raw)) {
    throw new BoardValidationError('column must be an object');
  }
  if (typeof raw['name'] !== 'string' || raw['name'].trim() === '') {
    throw new BoardValidationError('column name must be a non-empty string');
  }
  if (raw['color'] !== undefined && typeof raw['color'] !== 'string') {
    throw new BoardValidationError('column color must be a string');
  }
  if (raw['order'] !== undefined && typeof raw['order'] !== 'number') {
    throw new BoardValidationError('column order must be a number');
  }

  const column: KanbanColumnConfig = {
    id: '',
    name: raw['name'].trim(),
    order: typeof raw['order'] === 'number' ? raw['order'] : order,
  };
  if (typeof raw['color'] === 'string') column.color = raw['color'];

  if (raw['sort'] !== undefined && raw['sort'] !== null) {
    column.sort = normalizeSort(raw['sort']);
  }

  if (boardType === 'state-based') {
    const stateId = raw['stateId'];
    if (typeof stateId !== 'string' || !refs.stateIds.has(stateId)) {
      throw new BoardValidationError(
        `state-based column "${column.name}" needs a valid stateId (got: ${String(stateId)})`
      );
    }
    if (raw['filter'] !== undefined) {
      throw new BoardValidationError('state-based columns cannot have a filter');
    }
    column.stateId = stateId;
    column.id = stateId; // matches the desktop dialog and the auto-add-column effect
  } else {
    if (raw['stateId'] !== undefined) {
      throw new BoardValidationError('custom columns use a filter, not a stateId');
    }
    if (raw['filter'] !== undefined) {
      const filter = normalizeFilter(raw['filter'], refs, warnings);
      if (filter !== undefined) column.filter = filter;
    }
    column.id =
      typeof raw['id'] === 'string' && existingIds.has(raw['id']) ? raw['id'] : generateBase32Id();
  }
  return column;
}

/** Reject a column set where two columns share an id (e.g. the same state used twice). */
export function assertUniqueColumns(columns: ReadonlyArray<KanbanColumnConfig>): void {
  const seen = new Set<string>();
  for (const col of columns) {
    if (seen.has(col.id)) {
      throw new BoardValidationError(
        col.stateId !== undefined
          ? `More than one column uses state ${col.stateId}`
          : `Column id ${col.id} is used more than once`
      );
    }
    seen.add(col.id);
  }
}

/** Default state-based columns: one per project state, in state order. */
export function defaultStateColumns(
  states: ReadonlyArray<{ id: string; name: string; color: string; order: number }>
): KanbanColumnConfig[] {
  return [...states]
    .sort((a, b) => a.order - b.order)
    .map((s, i) => ({ id: s.id, name: s.name, stateId: s.id, color: s.color, order: i }));
}

export function buildBoard(
  raw: unknown,
  refs: ProjectRefs,
  states: Parameters<typeof defaultStateColumns>[0],
  warnings: string[]
): KanbanBoardConfig {
  if (!isRecord(raw)) {
    throw new BoardValidationError('board is required');
  }
  const name = validateBoardName(raw['name']);
  const boardType = validateBoardType(raw['boardType']);
  const rawColumns = raw['columns'];
  if (rawColumns !== undefined && !Array.isArray(rawColumns)) {
    throw new BoardValidationError('board.columns must be an array');
  }

  let columns: KanbanColumnConfig[];
  if (rawColumns === undefined) {
    columns = boardType === 'state-based' ? defaultStateColumns(states) : [];
  } else {
    columns = rawColumns.map((c, i) => buildColumn(c, boardType, refs, i, warnings));
    assertUniqueColumns(columns);
  }
  return { id: generateBase32Id(), name, boardType, columns };
}
