/**
 * useProjectAdhocFilter - combines typed search-box operators with the popover filter
 * and applies them to a task list.
 */

import { renderHook } from '@testing-library/react';
import { useProjectAdhocFilter } from '../useProjectAdhocFilter';

const task = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  stateId: 's-todo',
  typeId: null,
  typeIds: [],
  priority: 3,
  parentTaskId: null,
  childCount: 0,
  created: 1,
  modified: 2,
  slug: { full: `PRJ-${id}:x`, short: `PRJ-${id}`, uniquePrefix: id, rest: '' },
  ...over,
});

const mockTasks = [task('a'), task('b', { parentTaskId: 'a' }), task('c', { stateId: 's-done' })];
const mockUseNoteTags = jest.fn((_ids: string[]): Record<string, unknown> => ({}));

jest.mock('../useTasks', () => ({
  useProjectStates: () => ({
    states: [
      { id: 's-todo', name: 'Todo', isTerminal: false },
      { id: 's-done', name: 'Done', isTerminal: true },
    ],
  }),
  useProjectTypes: () => ({ types: [] }),
  useProjectTasks: () => ({ tasks: mockTasks, loading: false }),
}));
jest.mock('../useNoteTags', () => ({
  useNoteTags: (ids: string[]) => mockUseNoteTags(ids),
}));

describe('useProjectAdhocFilter', () => {
  beforeEach(() => {
    mockUseNoteTags.mockClear();
  });

  it('is inactive for plain text and passes the text through', () => {
    const { result } = renderHook(() => useProjectAdhocFilter('p', 'hello', {}));
    expect(result.current.active).toBe(false);
    expect(result.current.text).toBe('hello');
    expect(result.current.apply(mockTasks as never)).toBe(mockTasks);
  });

  it('applies typed operators and strips them from the text', () => {
    const { result } = renderHook(() => useProjectAdhocFilter('p', 'foo state:done', {}));
    expect(result.current.active).toBe(true);
    expect(result.current.text).toBe('foo');
    expect(result.current.apply(mockTasks as never).map((t) => t.id)).toEqual(['c']);
  });

  it('applies the popover filter', () => {
    const { result } = renderHook(() => useProjectAdhocFilter('p', '', { subtreeTaskId: 'a' }));
    expect(result.current.apply(mockTasks as never).map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('ANDs typed operators with the popover filter', () => {
    const { result } = renderHook(() =>
      useProjectAdhocFilter('p', 'state:todo', { subtreeTaskId: 'a' })
    );
    expect(result.current.apply(mockTasks as never).map((t) => t.id)).toEqual(['a', 'b']);
    const { result: r2 } = renderHook(() =>
      useProjectAdhocFilter('p', 'state:done', { subtreeTaskId: 'a' })
    );
    expect(r2.current.apply(mockTasks as never)).toEqual([]);
  });

  it('reports unresolved operators', () => {
    const { result } = renderHook(() => useProjectAdhocFilter('p', 'state:nope', {}));
    expect(result.current.unresolved).toEqual(['state:nope']);
    expect(result.current.active).toBe(false);
  });

  it('only fetches tags when a tag criterion is active', () => {
    renderHook(() => useProjectAdhocFilter('p', 'hello', {}));
    expect(mockUseNoteTags).toHaveBeenLastCalledWith([]);
    renderHook(() => useProjectAdhocFilter('p', 'tag:urgent', {}));
    expect(mockUseNoteTags).toHaveBeenLastCalledWith(['a', 'b', 'c']);
  });

  it('fetches tags when only an excluded-tag criterion is active', () => {
    renderHook(() => useProjectAdhocFilter('p', '', { excludeTagIds: ['urgent'] }));
    expect(mockUseNoteTags).toHaveBeenLastCalledWith(['a', 'b', 'c']);
  });

  it('exposes tasks for the subtree picker', () => {
    const { result } = renderHook(() => useProjectAdhocFilter('p', '', {}));
    expect(result.current.pickerTasks.map((t) => t.slug)).toEqual(['PRJ-a', 'PRJ-b', 'PRJ-c']);
  });
});
