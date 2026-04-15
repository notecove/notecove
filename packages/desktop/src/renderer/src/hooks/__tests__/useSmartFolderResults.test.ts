/**
 * useSmartFolderResults Hook Tests
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSmartFolderResults } from '../useSmartFolderResults';

const noop = () => {};

const mockSmartFolderAPI = {
  list: jest.fn().mockResolvedValue([]),
  get: jest.fn(),
  create: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  query: jest.fn(),
  count: jest.fn().mockResolvedValue(0),
  updatePosition: jest.fn(),
  duplicate: jest.fn(),
  onUpdated: jest.fn().mockReturnValue(noop),
};

const mockNoteAPI = {
  onDeleted: jest.fn().mockReturnValue(noop),
  onRestored: jest.fn().mockReturnValue(noop),
};

const mockTaskAPI = {
  onUpdated: jest.fn().mockReturnValue(noop),
};

beforeAll(() => {
  Object.defineProperty(window, 'electronAPI', {
    value: { smartFolder: mockSmartFolderAPI, note: mockNoteAPI, task: mockTaskAPI },
    writable: true,
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockSmartFolderAPI.get.mockResolvedValue(null);
  mockSmartFolderAPI.query.mockResolvedValue([]);
  mockSmartFolderAPI.onUpdated.mockReturnValue(noop);
  mockNoteAPI.onDeleted.mockReturnValue(noop);
  mockNoteAPI.onRestored.mockReturnValue(noop);
  mockTaskAPI.onUpdated.mockReturnValue(noop);
});

const mockSmartFolder = {
  id: 'sf-1',
  sdId: 'sd-1',
  name: 'Test Smart Folder',
  icon: 'filter',
  filterJson:
    '{"version":1,"itemTypes":["note","task"],"folderIds":null,"includeSubfolders":true,"tagFilter":null,"textSearch":null,"createdAfter":null,"createdBefore":null,"modifiedAfter":null,"modifiedBefore":null,"combineMode":"and"}',
  sortJson: '{"field":"modified","direction":"desc"}',
  created: Date.now(),
  modified: Date.now(),
  deleted: false,
};

const mockResults = [
  { item_type: 'note', id: 'n-1', title: 'Note 1', sd_id: 'sd-1' },
  { item_type: 'task', id: 't-1', title: 'Task 1', sd_id: 'sd-1' },
];

describe('useSmartFolderResults', () => {
  it('returns empty state when smartFolderId is null', () => {
    const { result } = renderHook(() => useSmartFolderResults(null));

    expect(result.current.items).toEqual([]);
    expect(result.current.smartFolder).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('fetches smart folder metadata and query results', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    const { result } = renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(mockSmartFolderAPI.get).toHaveBeenCalledWith('sf-1');
    expect(mockSmartFolderAPI.query).toHaveBeenCalledWith('sf-1');
    expect(result.current.smartFolder).toEqual(mockSmartFolder);
    expect(result.current.items).toEqual(mockResults);
  });

  it('sets loading to true while fetching', async () => {
    let resolveGet: (value: unknown) => void;
    mockSmartFolderAPI.get.mockReturnValue(
      new Promise((resolve) => {
        resolveGet = resolve;
      })
    );
    mockSmartFolderAPI.query.mockResolvedValue([]);

    const { result } = renderHook(() => useSmartFolderResults('sf-1'));

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolveGet!(mockSmartFolder);
    });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
  });

  it('handles fetch error', async () => {
    mockSmartFolderAPI.get.mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    expect(result.current.error).toBeTruthy();
    expect(result.current.items).toEqual([]);
  });

  it('subscribes to onUpdated and re-fetches on matching events', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    let capturedCallback:
      | ((data: { sdId: string; operation: string; smartFolderId: string }) => void)
      | null = null;
    mockSmartFolderAPI.onUpdated.mockImplementation(
      (cb: (data: { sdId: string; operation: string; smartFolderId: string }) => void) => {
        capturedCallback = cb;
        return noop;
      }
    );

    renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(1);
    });

    // Trigger update event
    await act(async () => {
      capturedCallback!({ sdId: 'sd-1', operation: 'update', smartFolderId: 'sf-1' });
    });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(2);
    });
  });

  it('cleans up subscription on unmount', async () => {
    const unsubscribe = jest.fn();
    mockSmartFolderAPI.onUpdated.mockReturnValue(unsubscribe);
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue([]);

    const { unmount } = renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockSmartFolderAPI.onUpdated).toHaveBeenCalled();
    });

    unmount();

    expect(unsubscribe).toHaveBeenCalled();
  });

  it('re-fetches when smartFolderId changes', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    const { rerender } = renderHook(({ id }) => useSmartFolderResults(id), {
      initialProps: { id: 'sf-1' as string | null },
    });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledWith('sf-1');
    });

    const otherFolder = { ...mockSmartFolder, id: 'sf-2', name: 'Other Folder' };
    mockSmartFolderAPI.get.mockResolvedValue(otherFolder);

    rerender({ id: 'sf-2' });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledWith('sf-2');
    });
  });

  it('resets to empty when smartFolderId becomes null', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    const { result, rerender } = renderHook(({ id }) => useSmartFolderResults(id), {
      initialProps: { id: 'sf-1' as string | null },
    });

    await waitFor(() => {
      expect(result.current.items).toEqual(mockResults);
    });

    rerender({ id: null });

    expect(result.current.items).toEqual([]);
    expect(result.current.smartFolder).toBeNull();
  });

  it('re-fetches when a note is deleted', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    let capturedDeletedCallback: ((noteId: string) => void) | null = null;
    mockNoteAPI.onDeleted.mockImplementation((cb: (noteId: string) => void) => {
      capturedDeletedCallback = cb;
      return noop;
    });

    renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(1);
    });

    // Simulate a note deletion
    await act(async () => {
      capturedDeletedCallback!('n-1');
    });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(2);
    });
  });

  it('re-fetches when a note is restored', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    let capturedRestoredCallback: ((noteId: string) => void) | null = null;
    mockNoteAPI.onRestored.mockImplementation((cb: (noteId: string) => void) => {
      capturedRestoredCallback = cb;
      return noop;
    });

    renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(1);
    });

    // Simulate a note restore
    await act(async () => {
      capturedRestoredCallback!('n-1');
    });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(2);
    });
  });

  it('cleans up note.onDeleted and note.onRestored subscriptions on unmount', async () => {
    const unsubscribeDeleted = jest.fn();
    const unsubscribeRestored = jest.fn();
    mockNoteAPI.onDeleted.mockReturnValue(unsubscribeDeleted);
    mockNoteAPI.onRestored.mockReturnValue(unsubscribeRestored);
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue([]);

    const { unmount } = renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockNoteAPI.onDeleted).toHaveBeenCalled();
    });

    unmount();

    expect(unsubscribeDeleted).toHaveBeenCalled();
    expect(unsubscribeRestored).toHaveBeenCalled();
  });

  it('re-fetches when a task is updated', async () => {
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue(mockResults);

    let capturedTaskUpdatedCallback: (() => void) | null = null;
    mockTaskAPI.onUpdated.mockImplementation((cb: () => void) => {
      capturedTaskUpdatedCallback = cb;
      return noop;
    });

    renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(1);
    });

    // Simulate a task update
    await act(async () => {
      capturedTaskUpdatedCallback!();
    });

    await waitFor(() => {
      expect(mockSmartFolderAPI.get).toHaveBeenCalledTimes(2);
    });
  });

  it('cleans up task.onUpdated subscription on unmount', async () => {
    const unsubscribeTaskUpdated = jest.fn();
    mockTaskAPI.onUpdated.mockReturnValue(unsubscribeTaskUpdated);
    mockSmartFolderAPI.get.mockResolvedValue(mockSmartFolder);
    mockSmartFolderAPI.query.mockResolvedValue([]);

    const { unmount } = renderHook(() => useSmartFolderResults('sf-1'));

    await waitFor(() => {
      expect(mockTaskAPI.onUpdated).toHaveBeenCalled();
    });

    unmount();

    expect(unsubscribeTaskUpdated).toHaveBeenCalled();
  });
});
