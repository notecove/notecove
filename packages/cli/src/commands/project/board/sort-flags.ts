/**
 * Maps `project board` column sort flags to a column sort object (GH #54).
 *
 * `--sort key[:asc|desc]` is repeatable (at most 2, ordered most significant first). The
 * direction is the stored value: priority asc puts priority 1 (highest) first. Tag criteria take
 * their prefix and mode from `--sort-tag-prefix` / `--sort-tag-mode`.
 */

export interface SortFlagOptions {
  sort?: string[];
  sortTagPrefix?: string;
  sortTagMode?: string;
}

const KEYS = ['priority', 'created', 'modified', 'type', 'tag'];
const DIRECTIONS = ['asc', 'desc'];
const TAG_MODES = ['numeric', 'natural', 'lexical'];
const MAX_CRITERIA = 2;

export function hasSortFlags(opts: SortFlagOptions): boolean {
  return (
    opts.sort !== undefined || opts.sortTagPrefix !== undefined || opts.sortTagMode !== undefined
  );
}

interface Criterion {
  key: string;
  direction: string;
  tagPrefix?: string;
  tagMode?: string;
}

/** Returns undefined when no sort flag was given. Throws Error with a user-facing message. */
export function buildSortFromFlags(opts: SortFlagOptions): { criteria: Criterion[] } | undefined {
  if (!hasSortFlags(opts)) return undefined;

  const specs = opts.sort ?? [];
  if (specs.length > MAX_CRITERIA) {
    throw new Error(`--sort can be given at most ${MAX_CRITERIA} times`);
  }

  const seen = new Set<string>();
  const criteria = specs.map((spec): Criterion => {
    const [key = '', direction = 'asc', ...rest] = spec.split(':');
    if (!KEYS.includes(key)) {
      throw new Error(`--sort: unknown key "${key}" (use ${KEYS.join(', ')})`);
    }
    if (!DIRECTIONS.includes(direction) || rest.length > 0) {
      throw new Error(
        `--sort: direction "${rest.length > 0 ? spec : direction}" must be asc or desc`
      );
    }
    if (seen.has(key)) throw new Error(`--sort: "${key}" given twice`);
    seen.add(key);
    return { key, direction };
  });

  const tag = criteria.find((c) => c.key === 'tag');
  if (!tag) {
    if (opts.sortTagPrefix !== undefined || opts.sortTagMode !== undefined) {
      throw new Error('--sort-tag-prefix and --sort-tag-mode only apply to --sort tag');
    }
    return { criteria };
  }
  if (opts.sortTagPrefix === undefined || opts.sortTagPrefix.replace(/^#/, '').trim() === '') {
    throw new Error('--sort tag needs --sort-tag-prefix (e.g. --sort-tag-prefix "#pr-")');
  }
  const mode = opts.sortTagMode ?? 'numeric';
  if (!TAG_MODES.includes(mode)) {
    throw new Error(`--sort-tag-mode must be one of: ${TAG_MODES.join(', ')}`);
  }
  tag.tagPrefix = opts.sortTagPrefix;
  tag.tagMode = mode;
  return { criteria };
}

/** One-line human summary of a column's JSON-encoded sort string. */
export function summarizeSort(sort: string | undefined): string {
  if (sort === undefined || sort === '') return 'manual order';
  let parsed: unknown;
  try {
    parsed = JSON.parse(sort);
  } catch {
    return sort;
  }
  const criteria = (parsed as { criteria?: unknown } | null)?.criteria;
  if (!Array.isArray(criteria) || criteria.length === 0) return sort;
  return criteria
    .map((c: Criterion) =>
      c.key === 'tag'
        ? `tag(${c.tagPrefix ?? ''},${c.tagMode ?? 'numeric'}):${c.direction}`
        : `${c.key}:${c.direction}`
    )
    .join(', ');
}
