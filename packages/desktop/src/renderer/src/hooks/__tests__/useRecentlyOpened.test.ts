import { renderHook, act, waitFor } from '@testing-library/react';
import { useRecentlyOpened } from '../useRecentlyOpened';

const mockAppStateGet = jest.fn();
const mockAppStateSet = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    appState: {
      get: mockAppStateGet,
      set: mockAppStateSet,
    },
  },
});

describe('useRecentlyOpened', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppStateGet.mockResolvedValue(null);
  });

  it('should start with empty list when no saved state', async () => {
    const { result } = renderHook(() => useRecentlyOpened());
    await waitFor(() => {
      expect(result.current.recentItems).toEqual([]);
    });
  });

  it('should load saved items from appState on mount', async () => {
    const saved = JSON.stringify([
      { id: 'note-1', type: 'note' },
      { id: 'task-1', type: 'task' },
    ]);
    mockAppStateGet.mockResolvedValue(saved);

    const { result } = renderHook(() => useRecentlyOpened());
    await waitFor(() => {
      expect(result.current.recentItems).toHaveLength(2);
    });
    expect(result.current.recentItems).toEqual([
      { id: 'note-1', type: 'note' },
      { id: 'task-1', type: 'task' },
    ]);
  });

  it('should add an item and persist to appState', async () => {
    const { result } = renderHook(() => useRecentlyOpened());

    await waitFor(() => {
      expect(mockAppStateGet).toHaveBeenCalled();
    });

    act(() => {
      result.current.addRecentItem('note-1', 'note');
    });

    expect(result.current.recentItems).toEqual([{ id: 'note-1', type: 'note' }]);

    await waitFor(() => {
      expect(mockAppStateSet).toHaveBeenCalledWith(
        'recentlyOpened',
        JSON.stringify([{ id: 'note-1', type: 'note' }])
      );
    });
  });

  it('should move existing item to front on re-add', async () => {
    const saved = JSON.stringify([
      { id: 'note-1', type: 'note' },
      { id: 'note-2', type: 'note' },
    ]);
    mockAppStateGet.mockResolvedValue(saved);

    const { result } = renderHook(() => useRecentlyOpened());
    await waitFor(() => {
      expect(result.current.recentItems).toHaveLength(2);
    });

    act(() => {
      result.current.addRecentItem('note-2', 'note');
    });

    expect(result.current.recentItems).toEqual([
      { id: 'note-2', type: 'note' },
      { id: 'note-1', type: 'note' },
    ]);
  });

  it('should handle appState load error gracefully', async () => {
    mockAppStateGet.mockRejectedValue(new Error('DB error'));

    const { result } = renderHook(() => useRecentlyOpened());
    await waitFor(() => {
      expect(result.current.recentItems).toEqual([]);
    });
  });
});
