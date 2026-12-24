import { getDescendantIds } from '../task-tree.js';

type MinimalTask = { id: string; parentTaskId?: string | null };

describe('getDescendantIds', () => {
  it('includes the focus task itself', () => {
    const tasks: MinimalTask[] = [{ id: 'a', parentTaskId: null }];
    expect(getDescendantIds('a', tasks)).toEqual(new Set(['a']));
  });

  it('returns only the focus task when it has no children', () => {
    const tasks: MinimalTask[] = [
      { id: 'a', parentTaskId: null },
      { id: 'b', parentTaskId: null },
    ];
    expect(getDescendantIds('a', tasks)).toEqual(new Set(['a']));
  });

  it('includes direct children', () => {
    const tasks: MinimalTask[] = [
      { id: 'parent', parentTaskId: null },
      { id: 'child1', parentTaskId: 'parent' },
      { id: 'child2', parentTaskId: 'parent' },
      { id: 'unrelated', parentTaskId: null },
    ];
    expect(getDescendantIds('parent', tasks)).toEqual(new Set(['parent', 'child1', 'child2']));
  });

  it('includes grandchildren and great-grandchildren (multi-level)', () => {
    const tasks: MinimalTask[] = [
      { id: 'root', parentTaskId: null },
      { id: 'child', parentTaskId: 'root' },
      { id: 'grandchild', parentTaskId: 'child' },
      { id: 'great', parentTaskId: 'grandchild' },
      { id: 'other', parentTaskId: null },
    ];
    expect(getDescendantIds('root', tasks)).toEqual(
      new Set(['root', 'child', 'grandchild', 'great'])
    );
  });

  it('handles wide fan-out (many direct children)', () => {
    const tasks: MinimalTask[] = [
      { id: 'root', parentTaskId: null },
      ...Array.from({ length: 10 }, (_, i) => ({ id: `child${i}`, parentTaskId: 'root' })),
    ];
    const result = getDescendantIds('root', tasks);
    expect(result.size).toBe(11);
    expect(result.has('root')).toBe(true);
    for (let i = 0; i < 10; i++) {
      expect(result.has(`child${i}`)).toBe(true);
    }
  });

  it('returns empty set for unknown focusId', () => {
    const tasks: MinimalTask[] = [{ id: 'a', parentTaskId: null }];
    expect(getDescendantIds('nonexistent', tasks)).toEqual(new Set(['nonexistent']));
  });

  it('handles empty task list', () => {
    expect(getDescendantIds('a', [])).toEqual(new Set(['a']));
  });

  it('does not include sibling subtrees', () => {
    const tasks: MinimalTask[] = [
      { id: 'root', parentTaskId: null },
      { id: 'a', parentTaskId: 'root' },
      { id: 'a1', parentTaskId: 'a' },
      { id: 'b', parentTaskId: 'root' },
      { id: 'b1', parentTaskId: 'b' },
    ];
    const result = getDescendantIds('a', tasks);
    expect(result).toEqual(new Set(['a', 'a1']));
    expect(result.has('b')).toBe(false);
    expect(result.has('b1')).toBe(false);
    expect(result.has('root')).toBe(false);
  });

  it('handles tasks with undefined parentTaskId', () => {
    const tasks: MinimalTask[] = [{ id: 'a' }, { id: 'b', parentTaskId: 'a' }];
    expect(getDescendantIds('a', tasks)).toEqual(new Set(['a', 'b']));
  });
});
