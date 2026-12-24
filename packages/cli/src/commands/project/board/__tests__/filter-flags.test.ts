import { buildFilterFromFlags, hasFilterFlags, summarizeFilter } from '../filter-flags';

describe('buildFilterFromFlags', () => {
  it('returns undefined when no filter flags are given', () => {
    expect(buildFilterFromFlags({})).toBeUndefined();
    expect(hasFilterFlags({})).toBe(false);
  });

  it('maps comma-separated flags to filter keys', () => {
    const opts = {
      filterState: 's1,s2',
      filterType: 't1',
      filterTag: '#a, #b',
      filterPriority: '1,2',
      filterBlocker: 'none,has-uncompleted',
      filterDepth: 'root',
      filterTerminal: false,
    };
    expect(hasFilterFlags(opts)).toBe(true);
    expect(buildFilterFromFlags(opts)).toEqual({
      stateIds: ['s1', 's2'],
      typeIds: ['t1'],
      tagIds: ['#a', '#b'],
      priorities: [1, 2],
      blockerFilter: ['none', 'has-uncompleted'],
      depths: ['root'],
      isTerminal: false,
    });
  });

  it('merges --filter-json with flags, flags winning per key, unknown keys kept', () => {
    const result = buildFilterFromFlags({
      filterJson: '{"priorities":[5],"subtreeTaskId":"x","tagIds":["#z"]}',
      filterPriority: '1',
    });
    expect(result).toEqual({ priorities: [1], subtreeTaskId: 'x', tagIds: ['#z'] });
  });

  it('rejects invalid JSON, non-object JSON, and non-numeric priorities', () => {
    expect(() => buildFilterFromFlags({ filterJson: '{nope' })).toThrow(/--filter-json/);
    expect(() => buildFilterFromFlags({ filterJson: '[1]' })).toThrow(/object/);
    expect(() => buildFilterFromFlags({ filterPriority: 'high' })).toThrow(/--filter-priority/);
  });

  it('maps relative-date flags to createdWithinDays/modifiedWithinDays', () => {
    const opts = { filterCreatedWithinDays: '7', filterModifiedWithinDays: '30' };
    expect(hasFilterFlags(opts)).toBe(true);
    expect(buildFilterFromFlags(opts)).toEqual({
      createdWithinDays: 7,
      modifiedWithinDays: 30,
    });
  });

  it('allows 0 as a valid (degenerate) relative-date value', () => {
    expect(buildFilterFromFlags({ filterCreatedWithinDays: '0' })).toEqual({
      createdWithinDays: 0,
    });
  });

  it('rejects non-integer, negative, or non-numeric relative-date flags', () => {
    expect(() => buildFilterFromFlags({ filterCreatedWithinDays: 'abc' })).toThrow(
      /--filter-created-within-days/
    );
    expect(() => buildFilterFromFlags({ filterCreatedWithinDays: '-1' })).toThrow(
      /--filter-created-within-days/
    );
    expect(() => buildFilterFromFlags({ filterCreatedWithinDays: '1.5' })).toThrow(
      /--filter-created-within-days/
    );
    expect(() => buildFilterFromFlags({ filterModifiedWithinDays: 'abc' })).toThrow(
      /--filter-modified-within-days/
    );
  });

  it('relative-date flags combine with other flags and can override --filter-json', () => {
    const result = buildFilterFromFlags({
      filterJson: '{"createdWithinDays":99}',
      filterCreatedWithinDays: '7',
      filterTerminal: true,
    });
    expect(result).toEqual({ createdWithinDays: 7, isTerminal: true });
  });
});

describe('summarizeFilter', () => {
  it('describes empty/absent filters as matching all tasks', () => {
    expect(summarizeFilter(undefined)).toBe('(all tasks)');
    expect(summarizeFilter('{}')).toBe('(all tasks)');
  });

  it('summarizes keys compactly', () => {
    expect(summarizeFilter('{"priorities":[1,2],"isTerminal":false}')).toBe(
      'priorities=1,2 isTerminal=false'
    );
  });

  it('shows unparseable filters verbatim', () => {
    expect(summarizeFilter('garbage')).toBe('garbage');
  });
});
