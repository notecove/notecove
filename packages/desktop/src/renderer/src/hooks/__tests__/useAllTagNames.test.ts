/**
 * useAllTagNames - loads every hashtag name while enabled.
 */

import { renderHook, waitFor } from '@testing-library/react';
import { useAllTagNames } from '../useAllTagNames';

const mockGetAll = jest.fn();

beforeEach(() => {
  mockGetAll.mockReset();
  Object.defineProperty(window, 'electronAPI', {
    value: { tag: { getAll: mockGetAll } },
    writable: true,
    configurable: true,
  });
});

describe('useAllTagNames', () => {
  it('loads tag names when enabled', async () => {
    mockGetAll.mockResolvedValue([
      { id: '1', name: 'urgent' },
      { id: '2', name: 'review' },
    ]);
    const { result } = renderHook(() => useAllTagNames(true));
    await waitFor(() => {
      expect(result.current).toEqual(['urgent', 'review']);
    });
  });

  it('does not load while disabled', () => {
    const { result } = renderHook(() => useAllTagNames(false));
    expect(result.current).toEqual([]);
    expect(mockGetAll).not.toHaveBeenCalled();
  });

  it('loads once it becomes enabled', async () => {
    mockGetAll.mockResolvedValue([{ id: '1', name: 'urgent' }]);
    const { result, rerender } = renderHook(({ on }) => useAllTagNames(on), {
      initialProps: { on: false },
    });
    expect(result.current).toEqual([]);
    rerender({ on: true });
    await waitFor(() => {
      expect(result.current).toEqual(['urgent']);
    });
  });

  it('returns an empty list when loading fails', async () => {
    mockGetAll.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAllTagNames(true));
    await waitFor(() => {
      expect(mockGetAll).toHaveBeenCalled();
    });
    expect(result.current).toEqual([]);
  });
});
