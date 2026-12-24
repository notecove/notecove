/**
 * Kanban column sorting (GH #54)
 *
 * A column can order its cards by up to two criteria. This module is pure: it takes plain task
 * data, so the desktop board and tests share it, and the Swift port in the iOS app follows the
 * same rules (both are checked against `__fixtures__/kanban-sort-cases.json`).
 *
 * Rules:
 * - Direction follows the stored value. Priority 1 is the highest, so priority `asc` puts 1 first.
 * - A task with no value for a criterion (no priority, no known type, no matching tag) goes last,
 *   whichever the direction.
 * - Ties on every criterion fall back to last modified, newest first.
 * - Type orders by the position of the task's first type in the project's type list.
 * - State orders by the position of the task's state in the project's state list.
 * - Tag orders by the part of the task's matching tags after the prefix; with several matching
 *   tags the smallest decides. The prefix ignores case and a leading `#`.
 */

export type ColumnSortKey = 'priority' | 'created' | 'modified' | 'type' | 'state' | 'tag';
export type ColumnSortDirection = 'asc' | 'desc';
/** How a tag suffix is compared: as a number, with digit runs numeric inside text, or as text */
export type TagSortMode = 'numeric' | 'natural' | 'lexical';

export interface ColumnSortCriterion {
  key: ColumnSortKey;
  direction: ColumnSortDirection;
  /** Tag key only: tags starting with this prefix (with or without `#`) are the sort values */
  tagPrefix?: string;
  /** Tag key only; numeric when absent */
  tagMode?: TagSortMode;
}

export interface ColumnSort {
  criteria: ColumnSortCriterion[];
}

/** Task data the comparator needs, independent of the desktop or iOS task type */
export interface SortableTask {
  priority: number | null;
  /** Creation time, ms since epoch */
  createdAt: number;
  /** Last modification time, ms since epoch */
  modifiedAt: number;
  typeIds: string[];
  /** The task's current state, or null/absent if it has none */
  stateId?: string | null;
  /** Hashtags with the leading `#`, e.g. `#pr-83095` */
  hashtags: string[];
}

export const MAX_COLUMN_SORT_CRITERIA = 2;

const SORT_KEYS: readonly ColumnSortKey[] = [
  'priority',
  'created',
  'modified',
  'type',
  'state',
  'tag',
];
const TAG_MODES: readonly TagSortMode[] = ['numeric', 'natural', 'lexical'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCriterion(raw: unknown): ColumnSortCriterion | null {
  if (!isRecord(raw)) return null;
  const { key, direction } = raw;
  if (!SORT_KEYS.includes(key as ColumnSortKey)) return null;
  if (direction !== 'asc' && direction !== 'desc') return null;
  const criterion: ColumnSortCriterion = { key: key as ColumnSortKey, direction };
  if (criterion.key === 'tag') {
    if (typeof raw['tagPrefix'] === 'string') criterion.tagPrefix = raw['tagPrefix'];
    criterion.tagMode = TAG_MODES.includes(raw['tagMode'] as TagSortMode)
      ? (raw['tagMode'] as TagSortMode)
      : 'numeric';
  }
  return criterion;
}

/**
 * Parse a column's sort from its JSON string.
 * Returns null when there is no usable criterion, which means "not sorted".
 */
export function parseColumnSort(json: string | undefined): ColumnSort | null {
  if (!json) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['criteria'])) return null;
  const criteria = (parsed['criteria'] as unknown[])
    .map(parseCriterion)
    .filter((c): c is ColumnSortCriterion => c !== null)
    .slice(0, MAX_COLUMN_SORT_CRITERIA);
  return criteria.length > 0 ? { criteria } : null;
}

export function serializeColumnSort(sort: ColumnSort): string {
  return JSON.stringify(sort);
}

/** Display names of the sort keys, shared by every UI that shows or edits a column sort */
export const COLUMN_SORT_KEY_LABELS: Record<ColumnSortKey, string> = {
  priority: 'Priority',
  created: 'Created',
  modified: 'Last modified',
  type: 'Type',
  state: 'State',
  tag: 'Tag',
};

const DIRECTION_LABELS: Record<ColumnSortKey, Record<ColumnSortDirection, string>> = {
  priority: { asc: 'Highest first', desc: 'Lowest first' },
  created: { asc: 'Oldest first', desc: 'Newest first' },
  modified: { asc: 'Oldest first', desc: 'Newest first' },
  type: { asc: 'Type list order', desc: 'Reverse type list order' },
  state: { asc: 'State list order', desc: 'Reverse state list order' },
  tag: { asc: 'Smallest first', desc: 'Largest first' },
};

/** The direction in words for a key, e.g. priority `asc` is "Highest first" */
export function columnSortDirectionLabel(
  key: ColumnSortKey,
  direction: ColumnSortDirection
): string {
  return DIRECTION_LABELS[key][direction];
}

function describeCriterion(criterion: ColumnSortCriterion): string {
  const direction = columnSortDirectionLabel(criterion.key, criterion.direction).toLowerCase();
  if (criterion.key !== 'tag') {
    return `${COLUMN_SORT_KEY_LABELS[criterion.key]} (${direction})`;
  }
  const prefix = normalizePrefix(criterion.tagPrefix ?? '');
  const name = prefix === '' ? 'Tag' : `Tag ${prefix}`;
  return `${name} (${direction}, ${criterion.tagMode ?? 'numeric'})`;
}

/** One-line summary for a column header, e.g. "Sorted by Priority (highest first), then ..." */
export function describeColumnSort(sort: ColumnSort): string {
  return `Sorted by ${sort.criteria.map(describeCriterion).join(', then ')}`;
}

/** A sort value that is present. `null` means missing, which always sorts last. */
type SortValue = number | string | null;

type Compare = (a: number | string, b: number | string) => number;

const compareNumbers: Compare = (a, b) => (a as number) - (b as number);

/** Lexical compare on lower-cased text, by UTF-16 code unit (the Swift port is ASCII-equivalent) */
const compareLexical: Compare = (a, b) => {
  const x = (a as string).toLowerCase();
  const y = (b as string).toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Split into alternating text and digit runs: `a10b` gives `a`, `10`, `b` */
function chunks(text: string): string[] {
  return text.toLowerCase().match(/\d+|\D+/g) ?? [];
}

const compareNatural: Compare = (a, b) => {
  const x = chunks(a as string);
  const y = chunks(b as string);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const cx = x[i] ?? '';
    const cy = y[i] ?? '';
    const bothDigits = /^\d/.test(cx) && /^\d/.test(cy);
    const diff = bothDigits ? Number(cx) - Number(cy) : compareLexical(cx, cy);
    if (diff !== 0) return diff;
  }
  return x.length - y.length;
};

/** Numbers before non-numbers; numbers by value, non-numbers as text */
const compareNumericThenText: Compare = (a, b) => {
  const na = typeof a === 'number';
  const nb = typeof b === 'number';
  if (na && nb) return compareNumbers(a, b);
  if (na) return -1;
  if (nb) return 1;
  return compareLexical(a, b);
};

const TAG_COMPARATORS: Record<TagSortMode, Compare> = {
  numeric: compareNumericThenText,
  natural: compareNatural,
  lexical: compareLexical,
};

function normalizePrefix(prefix: string): string {
  return prefix.replace(/^#/, '').toLowerCase();
}

function tagValue(task: SortableTask, criterion: ColumnSortCriterion): SortValue {
  const prefix = normalizePrefix(criterion.tagPrefix ?? '');
  if (prefix === '') return null;
  const mode = criterion.tagMode ?? 'numeric';
  const compare = TAG_COMPARATORS[mode];
  let best: number | string | null = null;
  for (const tag of task.hashtags) {
    const name = tag.replace(/^#/, '');
    if (!name.toLowerCase().startsWith(prefix)) continue;
    const suffix = name.slice(prefix.length);
    const candidate: number | string =
      mode === 'numeric' && /^\d+(\.\d+)?$/.test(suffix) ? Number(suffix) : suffix;
    if (best === null || compare(candidate, best) < 0) best = candidate;
  }
  return best;
}

function sortValue(
  task: SortableTask,
  criterion: ColumnSortCriterion,
  typeIndex: ReadonlyMap<string, number>,
  stateIndex: ReadonlyMap<string, number>
): SortValue {
  switch (criterion.key) {
    case 'priority':
      return task.priority;
    case 'created':
      return task.createdAt;
    case 'modified':
      return task.modifiedAt;
    case 'type': {
      const first = task.typeIds[0];
      return first === undefined ? null : (typeIndex.get(first) ?? null);
    }
    case 'state': {
      const stateId = task.stateId;
      return stateId === undefined || stateId === null ? null : (stateIndex.get(stateId) ?? null);
    }
    case 'tag':
      return tagValue(task, criterion);
  }
}

function comparatorFor(criterion: ColumnSortCriterion): Compare {
  if (criterion.key === 'tag') return TAG_COMPARATORS[criterion.tagMode ?? 'numeric'];
  return compareNumbers;
}

/**
 * Return a new array ordered by the column sort. `toSortable` is called once per item.
 * `typeOrder` is the project's type IDs in display order; `stateOrder` is the project's state
 * IDs in display order (defaults to none, in which case every state sorts last).
 */
export function sortTasksByColumnSort<T>(
  items: readonly T[],
  toSortable: (item: T) => SortableTask,
  sort: ColumnSort,
  typeOrder: readonly string[],
  stateOrder: readonly string[] = []
): T[] {
  const typeIndex = new Map(typeOrder.map((id, index) => [id, index]));
  const stateIndex = new Map(stateOrder.map((id, index) => [id, index]));
  const comparators = sort.criteria.map(comparatorFor);

  // Decorate, sort, undecorate: compute every key once instead of once per comparison.
  const decorated = items.map((item, index) => {
    const task = toSortable(item);
    return {
      item,
      index,
      modifiedAt: task.modifiedAt,
      values: sort.criteria.map((criterion) => sortValue(task, criterion, typeIndex, stateIndex)),
    };
  });

  decorated.sort((a, b) => {
    for (let i = 0; i < sort.criteria.length; i++) {
      const va = a.values[i] ?? null;
      const vb = b.values[i] ?? null;
      if (va === null && vb === null) continue;
      if (va === null) return 1;
      if (vb === null) return -1;
      const compare = comparators[i];
      const criterion = sort.criteria[i];
      if (!compare || !criterion) continue;
      const diff = compare(va, vb);
      if (diff !== 0) return criterion.direction === 'asc' ? diff : -diff;
    }
    return b.modifiedAt - a.modifiedAt || a.index - b.index;
  });

  return decorated.map((d) => d.item);
}
