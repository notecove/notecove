/**
 * useSmartFolders Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSmartFolders } from '../useSmartFolders';
import type { SmartFolderCacheData } from '../../types/electron';

// Mock electronAPI
let onUpdatedCallback:
  ((data: { sdId: string; operation: string; smartFolderId: string }) => void) | null = null;
let onReorderedCallbacks: Array<(data: { sdId: string; folderIds: string[] }) => void> = [];
const mockList = jest.fn();
const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallback = cb;
  return () => {
    onUpdatedCallback = null;
  };
});
const mockOnReordered = jest.fn().mockImplementation((cb) => {
  onReorderedCallbacks.push(cb);
  return () => {
    onReorderedCallbacks = onReorderedCallbacks.filter((c) => c !== cb);
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    smartFolder: {
      list: mockList,
      listAll: jest.fn().mockResolvedValue([]),
      onUpdated: mockOnUpdated,
      onReordered: mockOnReordered,
    },
  },
});

function createMockSmartFolder(
  overrides: Partial<SmartFolderCacheData> = {}
): SmartFolderCacheData {
  return {
    id: 'sf-1',
    sdId: 'sd-1',
    name: 'Test Folder',
    icon: 'star',
    filterJson:
      '{"version":1,"itemTypes":["note"],"folderIds":null,"includeSubfolders":false,"tagFilter":null,"textSearch":null,"createdAfter":null,"createdBefore":null,"modifiedAfter":null,"modifiedBefore":null,"combineMode":"and"}',
    sortJson: '{"field":"modified","direction":"desc"}',
    created: 1000,
    modified: 2000,
    deleted: false,
    order: 0,
    ...overrides,
  };
}

describe('useSmartFolders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onUpdatedCallback = null;
    onReorderedCallbacks = [];
    mockList.mockResolvedValue([]);
  });

  it('returns empty array and loading false when sdId is null', () => {
    const { result } = renderHook(() => useSmartFolders(null));

    expect(result.current.smartFolders).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(mockList).not.toHaveBeenCalled();
  });

  it('returns empty array when sdId is undefined', () => {
    const { result } = renderHook(() => useSmartFolders(undefined));

    expect(result.current.smartFolders).toEqual([]);
    expect(result.current.loading).toBe(false);
    expect(mockList).not.toHaveBeenCalled();
  });

  it('fetches smart folders for given sdId', async () => {
    const folders = [
      createMockSmartFolder({ id: 'sf-1', name: 'Alpha' }),
      createMockSmartFolder({ id: 'sf-2', name: 'Beta' }),
    ];
    mockList.mockResolvedValue(folders);

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockList).toHaveBeenCalledWith('sd-1');
    expect(result.current.smartFolders).toHaveLength(2);
    expect(result.current.error).toBeNull();
  });

  it('sorts results by order then name ascending', async () => {
    const folders = [
      createMockSmartFolder({ id: 'sf-1', name: 'Zeta', order: 2 }),
      createMockSmartFolder({ id: 'sf-2', name: 'Alpha', order: 0 }),
      createMockSmartFolder({ id: 'sf-3', name: 'Mu', order: 1 }),
    ];
    mockList.mockResolvedValue(folders);

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(result.current.smartFolders).toHaveLength(3);
    });

    expect(result.current.smartFolders[0]!.name).toBe('Alpha');
    expect(result.current.smartFolders[1]!.name).toBe('Mu');
    expect(result.current.smartFolders[2]!.name).toBe('Zeta');
  });

  it('filters out deleted smart folders', async () => {
    const folders = [
      createMockSmartFolder({ id: 'sf-1', name: 'Active', deleted: false }),
      createMockSmartFolder({ id: 'sf-2', name: 'Deleted', deleted: true }),
    ];
    mockList.mockResolvedValue(folders);

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(result.current.smartFolders).toHaveLength(1);
    });

    expect(result.current.smartFolders[0]!.name).toBe('Active');
  });

  it('returns error when IPC throws', async () => {
    // Use a deferred promise so the rejection fires AFTER the effect has stabilized
    // (i.e., after isActive is definitely true). A pre-rejected mockRejectedValue can
    // settle before React finishes the effect setup under heavy test-suite + coverage load.
    let rejectLoad!: (err: Error) => void;
    mockList.mockImplementation(
      () =>
        new Promise<SmartFolderCacheData[]>((_resolve, reject) => {
          rejectLoad = reject;
        })
    );

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    // Flush pending effects so isActive is set to true before we trigger the rejection.
    await act(async () => {
      await Promise.resolve();
    });

    // Reject the promise — isActive is now guaranteed to be true.
    await act(async () => {
      rejectLoad(new Error('IPC failure'));
      await Promise.resolve();
    });

    expect(result.current.error?.message).toBe('IPC failure');
    expect(result.current.smartFolders).toEqual([]);
    expect(result.current.loading).toBe(false);
  });

  it('re-fetches when sdId changes', async () => {
    const foldersA = [createMockSmartFolder({ id: 'sf-1', sdId: 'sd-1', name: 'A' })];
    const foldersB = [createMockSmartFolder({ id: 'sf-2', sdId: 'sd-2', name: 'B' })];

    mockList.mockResolvedValueOnce(foldersA).mockResolvedValueOnce(foldersB);

    const { result, rerender } = renderHook(({ sdId }) => useSmartFolders(sdId), {
      initialProps: { sdId: 'sd-1' as string | null },
    });

    await waitFor(() => {
      expect(result.current.smartFolders[0]?.name).toBe('A');
    });

    rerender({ sdId: 'sd-2' });

    await waitFor(() => {
      expect(result.current.smartFolders[0]?.name).toBe('B');
    });

    expect(mockList).toHaveBeenCalledTimes(2);
  });

  it('subscribes to onUpdated and re-fetches when event fires', async () => {
    const initialFolders = [createMockSmartFolder({ id: 'sf-1', name: 'Initial' })];
    const updatedFolders = [
      createMockSmartFolder({ id: 'sf-1', name: 'Initial' }),
      createMockSmartFolder({ id: 'sf-2', name: 'New' }),
    ];

    mockList.mockResolvedValueOnce(initialFolders).mockResolvedValueOnce(updatedFolders);

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(result.current.smartFolders).toHaveLength(1);
    });

    expect(mockOnUpdated).toHaveBeenCalled();

    // Fire update event
    act(() => {
      onUpdatedCallback?.({ sdId: 'sd-1', operation: 'create', smartFolderId: 'sf-2' });
    });

    await waitFor(() => {
      expect(result.current.smartFolders).toHaveLength(2);
    });
  });

  it('ignores onUpdated events for different sdId', async () => {
    const folders = [createMockSmartFolder({ id: 'sf-1', name: 'Mine' })];
    mockList.mockResolvedValue(folders);

    const { result } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(result.current.smartFolders).toHaveLength(1);
    });

    // Fire event for different SD
    act(() => {
      onUpdatedCallback?.({ sdId: 'sd-other', operation: 'create', smartFolderId: 'sf-2' });
    });

    // Should not have re-fetched
    expect(mockList).toHaveBeenCalledTimes(1);
  });

  it('unsubscribes onUpdated on unmount', async () => {
    mockList.mockResolvedValue([]);

    const { unmount } = renderHook(() => useSmartFolders('sd-1'));

    await waitFor(() => {
      expect(mockOnUpdated).toHaveBeenCalled();
    });

    expect(onUpdatedCallback).not.toBeNull();

    unmount();

    expect(onUpdatedCallback).toBeNull();
  });

  describe('onReordered', () => {
    it('sorts folders directly using folderIds without calling list API', async () => {
      const folders = [
        createMockSmartFolder({ id: 'sf-1', name: 'Alpha', order: 0 }),
        createMockSmartFolder({ id: 'sf-2', name: 'Beta', order: 1 }),
        createMockSmartFolder({ id: 'sf-3', name: 'Gamma', order: 2 }),
      ];
      mockList.mockResolvedValue(folders);

      const { result } = renderHook(() => useSmartFolders('sd-1'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      // Reset call count after initial load
      mockList.mockClear();

      // Fire onReordered with reversed order
      act(() => {
        for (const cb of onReorderedCallbacks) {
          cb({ sdId: 'sd-1', folderIds: ['sf-3', 'sf-2', 'sf-1'] });
        }
      });

      // Should NOT have called the list API again
      expect(mockList).not.toHaveBeenCalled();

      // Should have sorted folders to match folderIds order
      expect(result.current.smartFolders[0]!.id).toBe('sf-3');
      expect(result.current.smartFolders[1]!.id).toBe('sf-2');
      expect(result.current.smartFolders[2]!.id).toBe('sf-1');
    });

    it('places folders not in folderIds at the end', async () => {
      const folders = [
        createMockSmartFolder({ id: 'sf-1', name: 'Alpha', order: 0 }),
        createMockSmartFolder({ id: 'sf-2', name: 'Beta', order: 1 }),
        createMockSmartFolder({ id: 'sf-3', name: 'Gamma', order: 2 }),
      ];
      mockList.mockResolvedValue(folders);

      const { result } = renderHook(() => useSmartFolders('sd-1'));

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      mockList.mockClear();

      // Only sf-2 and sf-1 in the new order — sf-3 not included
      act(() => {
        for (const cb of onReorderedCallbacks) {
          cb({ sdId: 'sd-1', folderIds: ['sf-2', 'sf-1'] });
        }
      });

      expect(mockList).not.toHaveBeenCalled();

      expect(result.current.smartFolders[0]!.id).toBe('sf-2');
      expect(result.current.smartFolders[1]!.id).toBe('sf-1');
      expect(result.current.smartFolders[2]!.id).toBe('sf-3');
    });
  });
});
