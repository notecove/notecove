/**
 * Maps `project board` column filter flags to a KanbanColumnFilter object.
 * Structured flags cover today's schema; anything newer is reachable via --filter-json
 * (unknown keys are passed through to the server untouched).
 */

export interface FilterFlagOptions {
  filterJson?: string;
  filterState?: string;
  filterType?: string;
  filterTag?: string;
  filterPriority?: string;
  filterBlocker?: string;
  filterDepth?: string;
  filterTerminal?: boolean;
  filterCreatedWithinDays?: string;
  filterModifiedWithinDays?: string;
}

const FLAG_KEYS: Array<keyof FilterFlagOptions> = [
  'filterJson',
  'filterState',
  'filterType',
  'filterTag',
  'filterPriority',
  'filterBlocker',
  'filterDepth',
  'filterTerminal',
  'filterCreatedWithinDays',
  'filterModifiedWithinDays',
];

export function hasFilterFlags(opts: FilterFlagOptions): boolean {
  return FLAG_KEYS.some((k) => opts[k] !== undefined);
}

const csv = (value: string): string[] =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '');

/** Returns undefined when no filter flag was given. Throws Error with a user-facing message. */
export function buildFilterFromFlags(opts: FilterFlagOptions): Record<string, unknown> | undefined {
  if (!hasFilterFlags(opts)) return undefined;

  let filter: Record<string, unknown> = {};
  if (opts.filterJson !== undefined) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(opts.filterJson);
    } catch {
      throw new Error('--filter-json is not valid JSON');
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('--filter-json must be a JSON object');
    }
    filter = { ...(parsed as Record<string, unknown>) };
  }

  if (opts.filterState !== undefined) filter['stateIds'] = csv(opts.filterState);
  if (opts.filterType !== undefined) filter['typeIds'] = csv(opts.filterType);
  if (opts.filterTag !== undefined) filter['tagIds'] = csv(opts.filterTag);
  if (opts.filterPriority !== undefined) {
    const priorities = csv(opts.filterPriority).map(Number);
    if (priorities.some((p) => !Number.isInteger(p))) {
      throw new Error('--filter-priority must be comma-separated integers (1-5)');
    }
    filter['priorities'] = priorities;
  }
  if (opts.filterBlocker !== undefined) filter['blockerFilter'] = csv(opts.filterBlocker);
  if (opts.filterDepth !== undefined) filter['depths'] = csv(opts.filterDepth);
  if (opts.filterTerminal !== undefined) filter['isTerminal'] = opts.filterTerminal;
  if (opts.filterCreatedWithinDays !== undefined) {
    filter['createdWithinDays'] = parseWithinDays(
      opts.filterCreatedWithinDays,
      '--filter-created-within-days'
    );
  }
  if (opts.filterModifiedWithinDays !== undefined) {
    filter['modifiedWithinDays'] = parseWithinDays(
      opts.filterModifiedWithinDays,
      '--filter-modified-within-days'
    );
  }
  return filter;
}

function parseWithinDays(value: string, flagName: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${flagName} must be a non-negative integer (number of days)`);
  }
  return n;
}

/** One-line human summary of a column's JSON-encoded filter string. */
export function summarizeFilter(filter: string | undefined): string {
  if (filter === undefined || filter === '' || filter === '{}') return '(all tasks)';
  let parsed: unknown;
  try {
    parsed = JSON.parse(filter);
  } catch {
    return filter;
  }
  if (typeof parsed !== 'object' || parsed === null) return filter;
  const entries = Object.entries(parsed as Record<string, unknown>);
  if (entries.length === 0) return '(all tasks)';
  return entries.map(([k, v]) => `${k}=${Array.isArray(v) ? v.join(',') : String(v)}`).join(' ');
}
