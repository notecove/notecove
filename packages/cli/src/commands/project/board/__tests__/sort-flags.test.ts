import { buildSortFromFlags, hasSortFlags, summarizeSort } from '../sort-flags';

describe('buildSortFromFlags', () => {
  it('returns undefined when no sort flags are given', () => {
    expect(buildSortFromFlags({})).toBeUndefined();
    expect(hasSortFlags({})).toBe(false);
  });

  it('maps key:direction specs in order, defaulting to asc', () => {
    const opts = { sort: ['priority', 'modified:desc'] };
    expect(hasSortFlags(opts)).toBe(true);
    expect(buildSortFromFlags(opts)).toEqual({
      criteria: [
        { key: 'priority', direction: 'asc' },
        { key: 'modified', direction: 'desc' },
      ],
    });
  });

  it('gives the tag criterion its prefix and mode (numeric by default)', () => {
    expect(buildSortFromFlags({ sort: ['tag:desc'], sortTagPrefix: '#pr-' })).toEqual({
      criteria: [{ key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'numeric' }],
    });
    expect(
      buildSortFromFlags({ sort: ['tag'], sortTagPrefix: 'pr-', sortTagMode: 'natural' })
    ).toEqual({
      criteria: [{ key: 'tag', direction: 'asc', tagPrefix: 'pr-', tagMode: 'natural' }],
    });
  });

  it('rejects bad specs with a message naming the flag', () => {
    expect(() => buildSortFromFlags({ sort: ['colour'] })).toThrow(/--sort.*colour/);
    expect(() => buildSortFromFlags({ sort: ['priority:up'] })).toThrow(/--sort.*up/);
    expect(() => buildSortFromFlags({ sort: ['a', 'b', 'c'] })).toThrow(/at most 2/);
    expect(() => buildSortFromFlags({ sort: ['priority', 'priority:desc'] })).toThrow(/twice/);
  });

  it('requires a prefix for tag, and refuses tag options without a tag key', () => {
    expect(() => buildSortFromFlags({ sort: ['tag'] })).toThrow(/--sort-tag-prefix/);
    expect(() => buildSortFromFlags({ sort: ['priority'], sortTagPrefix: 'x' })).toThrow(
      /only apply to --sort tag/
    );
    expect(() => buildSortFromFlags({ sortTagMode: 'natural' })).toThrow(/--sort tag/);
  });

  it('validates the tag mode', () => {
    expect(() =>
      buildSortFromFlags({ sort: ['tag'], sortTagPrefix: 'x', sortTagMode: 'fuzzy' })
    ).toThrow(/--sort-tag-mode/);
  });
});

describe('summarizeSort', () => {
  it('says manual for no sort', () => {
    expect(summarizeSort(undefined)).toBe('manual order');
  });

  it('summarizes criteria compactly', () => {
    const sort = JSON.stringify({
      criteria: [
        { key: 'priority', direction: 'asc' },
        { key: 'tag', direction: 'desc', tagPrefix: '#pr-', tagMode: 'numeric' },
      ],
    });
    expect(summarizeSort(sort)).toBe('priority:asc, tag(#pr-,numeric):desc');
  });

  it('shows unparseable sorts verbatim', () => {
    expect(summarizeSort('garbage')).toBe('garbage');
  });
});
