/**
 * Ad hoc project filter
 *
 * Session-only filtering for the project window (Kanban and List views). Criteria
 * reuse the shared KanbanColumnFilter model, so ad hoc filters and custom board column
 * filters behave identically. Typed operators in the search box
 * (`state:todo tag:urgent under:PRJ-12 created:>=2026-01-01 modified:7d`) are parsed into
 * that model. `created:`/`modified:` accept either an absolute date
 * (`[>|>=|<|<=]YYYY-MM-DD`) or a relative day count (`<N>d`, e.g. `7d`, `30d`).
 */

import {
  matchesFilter,
  isFilterEmpty,
  KANBAN_NO_TYPE_SENTINEL,
  type FilterableTask,
  type KanbanColumnFilter,
  type BlockerFilterValue,
  type TaskDepthFilter,
} from '@notecove/shared';

/** The subset of task fields the ad hoc filter reads (satisfied by TaskCache) */
export interface AdhocTask {
  id: string;
  stateId: string;
  typeId: string | null;
  typeIds?: string[];
  priority: 1 | 2 | 3 | 4 | 5;
  parentTaskId: string | null;
  childCount?: number;
  hasGrandchildren?: boolean;
  hasGreatGrandchildren?: boolean;
  hasUncompletedBlockers?: boolean;
  blockerCount?: number;
  created: number;
  modified: number;
  slug: { full: string; short: string; uniquePrefix: string; rest: string };
}

export interface AdhocContext {
  states: Array<{ id: string; name: string; isTerminal: boolean }>;
  types: Array<{ id: string; name: string }>;
  /** All project tasks (used to resolve `under:` and to compute ancestors) */
  tasks: ReadonlyArray<AdhocTask>;
  /** Hashtags per task ID, as returned by useNoteTags */
  tagsMap?: Record<string, Array<{ id: string; name: string }>>;
}

export interface ParsedAdhocQuery {
  /** Remaining free text (operators removed), for text search */
  text: string;
  filter: KanbanColumnFilter;
  /** Operator tokens that could not be resolved; they stay in `text` */
  unresolved: string[];
}

const OPERATORS = new Set([
  'state',
  'type',
  'tag',
  'priority',
  'blocked',
  'depth',
  'under',
  'created',
  'modified',
]);

const BLOCKED_VALUES: Record<string, BlockerFilterValue> = {
  none: 'none',
  completed: 'all-completed',
  open: 'has-uncompleted',
};

const DEPTH_VALUES: ReadonlySet<string> = new Set<TaskDepthFilter>([
  'root',
  'leaf',
  'parent',
  'has-parent',
  'has-grandchildren',
  'has-great-grandchildren',
]);

/** Split on whitespace, keeping `op:"quoted value"` tokens together */
function tokenize(input: string): string[] {
  const tokens: string[] = [];
  const re = /(?:[^\s"]+:"[^"]*"|"[^"]*"|\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    tokens.push(m[0]);
  }
  return tokens;
}

function unquote(value: string): string {
  return value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1)
    : value;
}

function startOfLocalDay(y: number, m: number, d: number): number | null {
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null;
  }
  return date.getTime();
}

/** Parse `<N>d` (non-negative integer day count) into a relative-days value */
function parseRelativeDays(value: string): number | null {
  const m = /^(\d+)d$/i.exec(value);
  if (!m) return null;
  return Number(m[1]);
}

/** Parse `[>|>=|<|<=]YYYY-MM-DD` into after/before bounds (after inclusive, before exclusive) */
function parseDateValue(value: string): { after?: number; before?: number } | null {
  const m = /^(>=|<=|>|<)?(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const y = Number(m[2]);
  const mo = Number(m[3]);
  const d = Number(m[4]);
  const start = startOfLocalDay(y, mo, d);
  if (start === null) return null;
  const nextDay = new Date(y, mo - 1, d + 1).getTime();
  switch (m[1]) {
    case '>=':
      return { after: start };
    case '>':
      return { after: nextDay };
    case '<':
      return { before: start };
    case '<=':
      return { before: nextDay };
    default:
      return { after: start, before: nextDay };
  }
}

function pushUnique<T>(list: T[] | undefined, value: T): T[] {
  const out = list ?? [];
  if (!out.includes(value)) out.push(value);
  return out;
}

function findByName<T extends { name: string }>(items: T[], name: string): T | undefined {
  const lower = name.toLowerCase();
  return items.find((i) => i.name.toLowerCase() === lower);
}

function findTaskBySlug(tasks: ReadonlyArray<AdhocTask>, value: string): AdhocTask | undefined {
  const lower = value.toLowerCase();
  return tasks.find(
    (t) =>
      t.slug.full.toLowerCase() === lower ||
      t.slug.short.toLowerCase() === lower ||
      t.id.toLowerCase() === lower
  );
}

/**
 * Parse a search-box string into free text plus structured criteria.
 * Unknown operators (e.g. `http:`) are plain text; known operators with values that
 * cannot be resolved stay in the text and are reported in `unresolved`.
 */
export function parseAdhocQuery(input: string, ctx: AdhocContext): ParsedAdhocQuery {
  const filter: KanbanColumnFilter = {};
  const textParts: string[] = [];
  const unresolved: string[] = [];

  for (const token of tokenize(input)) {
    const colon = token.indexOf(':');
    const op = colon > 0 ? token.slice(0, colon).toLowerCase() : '';
    if (!OPERATORS.has(op)) {
      textParts.push(token);
      continue;
    }
    const value = unquote(token.slice(colon + 1));
    if (!applyOperator(filter, op, value, ctx)) {
      textParts.push(token);
      unresolved.push(token);
    }
  }

  return { text: textParts.join(' '), filter, unresolved };
}

/** Apply one operator to the filter. Returns false if the value could not be resolved. */
function applyOperator(
  filter: KanbanColumnFilter,
  op: string,
  value: string,
  ctx: AdhocContext
): boolean {
  switch (op) {
    case 'state': {
      const s = findByName(ctx.states, value);
      if (!s) return false;
      filter.stateIds = pushUnique(filter.stateIds, s.id);
      return true;
    }
    case 'type': {
      if (value.toLowerCase() === 'none') {
        filter.typeIds = pushUnique(filter.typeIds, KANBAN_NO_TYPE_SENTINEL);
        return true;
      }
      const t = findByName(ctx.types, value);
      if (!t) return false;
      filter.typeIds = pushUnique(filter.typeIds, t.id);
      return true;
    }
    case 'tag': {
      if (!value.replace(/^#/, '')) return false;
      // Stored tag names are lowercase without the leading '#'
      filter.tagIds = pushUnique(filter.tagIds, value.replace(/^#/, '').toLowerCase());
      return true;
    }
    case 'priority': {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > 5) return false;
      filter.priorities = pushUnique(filter.priorities, n as 1 | 2 | 3 | 4 | 5);
      return true;
    }
    case 'blocked': {
      const b = BLOCKED_VALUES[value.toLowerCase()];
      if (!b) return false;
      filter.blockerFilter = pushUnique(filter.blockerFilter, b);
      return true;
    }
    case 'depth': {
      const d = value.toLowerCase();
      if (!DEPTH_VALUES.has(d)) return false;
      filter.depths = pushUnique(filter.depths, d as TaskDepthFilter);
      return true;
    }
    case 'under': {
      const t = findTaskBySlug(ctx.tasks, value);
      if (!t) return false;
      filter.subtreeTaskId = t.id;
      return true;
    }
    case 'created':
    case 'modified': {
      const prefix = op;
      const days = parseRelativeDays(value);
      if (days !== null) {
        filter[`${prefix}WithinDays`] = days;
        return true;
      }
      const range = parseDateValue(value);
      if (!range) return false;
      if (range.after !== undefined) {
        filter[`${prefix}After`] = range.after;
      }
      if (range.before !== undefined) {
        filter[`${prefix}Before`] = range.before;
      }
      return true;
    }
    default:
      return false;
  }
}

/** True if the filter has at least one criterion */
export function hasAdhocCriteria(filter: KanbanColumnFilter | null | undefined): boolean {
  return !isFilterEmpty(filter);
}

/** Map task ID to its ancestor IDs, nearest first, excluding the task itself */
export function buildAncestorMap(
  tasks: ReadonlyArray<{ id: string; parentTaskId: string | null }>
): Map<string, string[]> {
  const parentOf = new Map<string, string | null>();
  for (const t of tasks) {
    parentOf.set(t.id, t.parentTaskId);
  }
  const result = new Map<string, string[]>();
  for (const t of tasks) {
    const chain: string[] = [];
    const seen = new Set<string>([t.id]);
    let cur = t.parentTaskId;
    while (cur && !seen.has(cur)) {
      chain.push(cur);
      seen.add(cur);
      cur = parentOf.get(cur) ?? null;
    }
    result.set(t.id, chain);
  }
  return result;
}

/** Build the shared FilterableTask for a task. Used by ad hoc filters and board columns. */
export function toFilterableTask(
  t: AdhocTask,
  opts: {
    states: ReadonlyArray<{ id: string; isTerminal: boolean }>;
    ancestors: Map<string, string[]>;
    tagsMap?: Record<string, Array<{ id: string; name: string }>> | undefined;
  }
): FilterableTask {
  const state = opts.states.find((s) => s.id === t.stateId);
  return {
    stateId: t.stateId,
    typeId: t.typeId ?? null,
    typeIds: t.typeIds ?? (t.typeId ? [t.typeId] : []),
    priority: t.priority,
    hasUncompletedBlockers: t.hasUncompletedBlockers ?? false,
    blockerCount: t.blockerCount ?? 0,
    isTerminal: state?.isTerminal ?? false,
    parentTaskId: t.parentTaskId,
    ...(t.childCount !== undefined && { childCount: t.childCount }),
    ...(t.hasGrandchildren !== undefined && { hasGrandchildren: t.hasGrandchildren }),
    ...(t.hasGreatGrandchildren !== undefined && {
      hasGreatGrandchildren: t.hasGreatGrandchildren,
    }),
    hashtags: (opts.tagsMap?.[t.id] ?? []).map((tag) => tag.name),
    taskId: t.id,
    ancestorIds: opts.ancestors.get(t.id) ?? [],
    createdAt: t.created,
    modifiedAt: t.modified,
  };
}

/** Keep only the tasks matching the ad hoc filter. Returns the input array when no criteria. */
export function applyAdhocFilter<T extends AdhocTask>(
  tasksToFilter: T[],
  filter: KanbanColumnFilter,
  ctx: AdhocContext
): T[] {
  if (!hasAdhocCriteria(filter)) return tasksToFilter;
  const ancestors = buildAncestorMap(ctx.tasks);
  return tasksToFilter.filter((t) =>
    matchesFilter(
      toFilterableTask(t, { states: ctx.states, ancestors, tagsMap: ctx.tagsMap }),
      filter
    )
  );
}
