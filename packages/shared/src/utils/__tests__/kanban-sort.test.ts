// Jest is used in the shared package
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  parseColumnSort,
  serializeColumnSort,
  sortTasksByColumnSort,
  describeColumnSort,
  columnSortDirectionLabel,
  MAX_COLUMN_SORT_CRITERIA,
  type ColumnSort,
  type SortableTask,
} from '../kanban-sort.js';

interface SortCase {
  name: string;
  sort: ColumnSort;
  typeOrder: string[];
  stateOrder?: string[];
  tasks: (SortableTask & { id: string })[];
  expected: string[];
}

// Shared with the Swift port test: both must produce the same order for every case.
const cases = (
  JSON.parse(readFileSync(join(__dirname, '../__fixtures__/kanban-sort-cases.json'), 'utf8')) as {
    cases: SortCase[];
  }
).cases;

describe('sortTasksByColumnSort', () => {
  it.each(cases)('$name', ({ sort, typeOrder, stateOrder, tasks, expected }) => {
    const sorted = sortTasksByColumnSort(tasks, (t) => t, sort, typeOrder, stateOrder ?? []);
    expect(sorted.map((t) => t.id)).toEqual(expected);
  });

  it('does not mutate the input array', () => {
    const tasks = [
      { id: 'a', priority: 3, createdAt: 1, modifiedAt: 1, typeIds: [], hashtags: [] },
      { id: 'b', priority: 1, createdAt: 1, modifiedAt: 1, typeIds: [], hashtags: [] },
    ] as (SortableTask & { id: string })[];
    sortTasksByColumnSort(
      tasks,
      (t) => t,
      { criteria: [{ key: 'priority', direction: 'asc' }] },
      []
    );
    expect(tasks.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('reads each task once, not once per comparison', () => {
    const tasks = Array.from({ length: 2000 }, (_, i) => ({
      id: String(i),
      priority: ((i % 5) + 1) as 1 | 2 | 3 | 4 | 5,
      createdAt: i,
      modifiedAt: i,
      typeIds: [],
      hashtags: [`#pr-${i}`],
    }));
    const toSortable = jest.fn((t: (typeof tasks)[number]): SortableTask => t);
    sortTasksByColumnSort(
      tasks,
      toSortable,
      {
        criteria: [
          { key: 'tag', direction: 'asc', tagPrefix: 'pr-', tagMode: 'numeric' },
          { key: 'priority', direction: 'asc' },
        ],
      },
      []
    );
    expect(toSortable).toHaveBeenCalledTimes(tasks.length);
  });

  it('ignores a tag criterion with no prefix (every task has no match)', () => {
    const tasks = [
      { id: 'old', priority: 3, createdAt: 1, modifiedAt: 100, typeIds: [], hashtags: ['#pr-1'] },
      { id: 'new', priority: 3, createdAt: 1, modifiedAt: 200, typeIds: [], hashtags: ['#pr-2'] },
    ] as (SortableTask & { id: string })[];
    const sorted = sortTasksByColumnSort(
      tasks,
      (t) => t,
      { criteria: [{ key: 'tag', direction: 'asc', tagMode: 'numeric' }] },
      []
    );
    expect(sorted.map((t) => t.id)).toEqual(['new', 'old']);
  });
});

describe('parseColumnSort / serializeColumnSort', () => {
  const sort: ColumnSort = {
    criteria: [
      { key: 'tag', direction: 'desc', tagPrefix: 'pr-', tagMode: 'natural' },
      { key: 'priority', direction: 'asc' },
    ],
  };

  it('round trips', () => {
    expect(parseColumnSort(serializeColumnSort(sort))).toEqual(sort);
  });

  it('returns null for missing, empty, malformed or empty-criteria input', () => {
    expect(parseColumnSort(undefined)).toBeNull();
    expect(parseColumnSort('')).toBeNull();
    expect(parseColumnSort('not json')).toBeNull();
    expect(parseColumnSort('{}')).toBeNull();
    expect(parseColumnSort('{"criteria":[]}')).toBeNull();
    expect(parseColumnSort('[1,2]')).toBeNull();
  });

  it('drops criteria with an unknown key or direction and keeps the valid ones', () => {
    const parsed = parseColumnSort(
      JSON.stringify({
        criteria: [
          { key: 'bogus', direction: 'asc' },
          { key: 'priority', direction: 'sideways' },
          { key: 'created', direction: 'desc' },
        ],
      })
    );
    expect(parsed).toEqual({ criteria: [{ key: 'created', direction: 'desc' }] });
  });

  it(`keeps at most ${MAX_COLUMN_SORT_CRITERIA} criteria`, () => {
    const parsed = parseColumnSort(
      JSON.stringify({
        criteria: [
          { key: 'priority', direction: 'asc' },
          { key: 'created', direction: 'asc' },
          { key: 'modified', direction: 'asc' },
        ],
      })
    );
    expect(parsed?.criteria).toHaveLength(MAX_COLUMN_SORT_CRITERIA);
  });

  it('defaults a tag criterion to numeric mode and drops tag fields from other keys', () => {
    const parsed = parseColumnSort(
      JSON.stringify({
        criteria: [
          { key: 'tag', direction: 'asc', tagPrefix: '#pr-' },
          { key: 'priority', direction: 'asc', tagPrefix: 'x', tagMode: 'lexical' },
        ],
      })
    );
    expect(parsed).toEqual({
      criteria: [
        { key: 'tag', direction: 'asc', tagPrefix: '#pr-', tagMode: 'numeric' },
        { key: 'priority', direction: 'asc' },
      ],
    });
  });

  it('tolerates unknown extra fields so newer peers do not break older readers', () => {
    const parsed = parseColumnSort(
      JSON.stringify({ criteria: [{ key: 'created', direction: 'asc', future: true }], other: 1 })
    );
    expect(parsed).toEqual({ criteria: [{ key: 'created', direction: 'asc' }] });
  });
});

describe('columnSortDirectionLabel', () => {
  it('words the direction per key', () => {
    expect(columnSortDirectionLabel('priority', 'asc')).toBe('Highest first');
    expect(columnSortDirectionLabel('priority', 'desc')).toBe('Lowest first');
    expect(columnSortDirectionLabel('created', 'asc')).toBe('Oldest first');
    expect(columnSortDirectionLabel('created', 'desc')).toBe('Newest first');
    expect(columnSortDirectionLabel('modified', 'asc')).toBe('Oldest first');
    expect(columnSortDirectionLabel('modified', 'desc')).toBe('Newest first');
    expect(columnSortDirectionLabel('type', 'asc')).toBe('Type list order');
    expect(columnSortDirectionLabel('type', 'desc')).toBe('Reverse type list order');
    expect(columnSortDirectionLabel('tag', 'asc')).toBe('Smallest first');
    expect(columnSortDirectionLabel('tag', 'desc')).toBe('Largest first');
    expect(columnSortDirectionLabel('state', 'asc')).toBe('State list order');
    expect(columnSortDirectionLabel('state', 'desc')).toBe('Reverse state list order');
  });
});

describe('describeColumnSort', () => {
  it('summarises one criterion', () => {
    expect(describeColumnSort({ criteria: [{ key: 'priority', direction: 'asc' }] })).toBe(
      'Sorted by Priority (highest first)'
    );
  });

  it('summarises two criteria in order', () => {
    expect(
      describeColumnSort({
        criteria: [
          { key: 'priority', direction: 'asc' },
          { key: 'modified', direction: 'desc' },
        ],
      })
    ).toBe('Sorted by Priority (highest first), then Last modified (newest first)');
  });

  it('names the tag prefix without a leading # and the mode', () => {
    expect(
      describeColumnSort({
        criteria: [{ key: 'tag', direction: 'asc', tagPrefix: '#pr-', tagMode: 'numeric' }],
      })
    ).toBe('Sorted by Tag pr- (smallest first, numeric)');
    expect(
      describeColumnSort({
        criteria: [{ key: 'tag', direction: 'desc', tagPrefix: 'pr-', tagMode: 'lexical' }],
      })
    ).toBe('Sorted by Tag pr- (largest first, lexical)');
  });

  it('omits the prefix when none is set', () => {
    expect(
      describeColumnSort({ criteria: [{ key: 'tag', direction: 'asc', tagMode: 'natural' }] })
    ).toBe('Sorted by Tag (smallest first, natural)');
  });
});
