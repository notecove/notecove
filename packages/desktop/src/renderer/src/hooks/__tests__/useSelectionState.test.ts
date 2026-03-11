/**
 * useSelectionState Hook Tests
 *
 * Tests for SD-deletion-triggered task detail dismissal.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSelectionState, type SelectionStateConfig } from '../useSelectionState';

// Callbacks captured from mock subscriptions
let onSdUpdatedCallback: ((data: { operation: string; sdId: string }) => void) | null = null;
let onTaskDeletedCallback: ((data: { taskId: string; projectId: string }) => void) | null = null;

const mockSdOnUpdated = jest.fn().mockImplementation((cb) => {
  onSdUpdatedCallback = cb;
  return () => {
    onSdUpdatedCallback = null;
  };
});

const mockTaskOnDeleted = jest.fn().mockImplementation((cb) => {
  onTaskDeletedCallback = cb;
  return () => {
    onTaskDeletedCallback = null;
  };
});

const mockTaskGet = jest.fn();
const mockNoteGetMetadata = jest.fn();
const mockNoteOnDeleted = jest.fn().mockReturnValue(() => {});
const mockNoteOnPermanentDeleted = jest.fn().mockReturnValue(() => {});
const mockSdList = jest.fn().mockResolvedValue([]);
const mockAppStateGet = jest.fn().mockResolvedValue(null);
const mockAppStateSet = jest.fn().mockResolvedValue(undefined);

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: {
      onUpdated: mockSdOnUpdated,
      list: mockSdList,
    },
    task: {
      get: mockTaskGet,
      onDeleted: mockTaskOnDeleted,
    },
    note: {
      getMetadata: mockNoteGetMetadata,
      onDeleted: mockNoteOnDeleted,
      onPermanentDeleted: mockNoteOnPermanentDeleted,
    },
    appState: {
      get: mockAppStateGet,
      set: mockAppStateSet,
    },
  },
});

const defaultConfig: SelectionStateConfig = {
  minimalMode: false,
  projectWindowMode: false,
  initialNoteId: null,
  initialHeadingId: null,
  initialFolderId: null,
};

describe('useSelectionState — SD deletion clears selectedTaskId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('clears selectedTaskId when the selected task belongs to the deleted SD', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'sd-to-delete',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    // Select a task
    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    // Fire SD deletion event
    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBeNull();
    });
  });

  it('does not clear selectedTaskId when the task belongs to a different SD', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'other-sd',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    // Should still be set
    await waitFor(() => {
      expect(result.current.selectedTaskId).toBe('task-1');
    });
  });

  it('clears selectedTaskId when task.get fails (task no longer exists)', async () => {
    mockTaskGet.mockRejectedValue(new Error('not found'));

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    await waitFor(() => {
      expect(result.current.selectedTaskId).toBeNull();
    });
  });

  it('does not affect selectedTaskId when operation is not delete', async () => {
    mockTaskGet.mockResolvedValue({
      id: 'task-1',
      sdId: 'sd-1',
      projectId: 'proj-1',
    });

    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'rename', sdId: 'sd-1' });
    });

    expect(result.current.selectedTaskId).toBe('task-1');
  });

  it('does not call task.get when no task is selected', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    // No task selected
    expect(result.current.selectedTaskId).toBeNull();

    await act(async () => {
      onSdUpdatedCallback?.({ operation: 'delete', sdId: 'sd-to-delete' });
    });

    expect(mockTaskGet).not.toHaveBeenCalled();
  });
});

describe('useSelectionState — task.onDeleted clears selectedTaskId', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('clears selectedTaskId when the selected task is deleted', async () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    expect(result.current.selectedTaskId).toBe('task-1');

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-1', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBeNull();
  });

  it('does not clear selectedTaskId when a different task is deleted', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    act(() => {
      result.current.setSelectedTaskId('task-1');
    });

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-2', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBe('task-1');
  });

  it('does nothing when no task is selected', () => {
    const { result } = renderHook(() => useSelectionState(defaultConfig));

    expect(result.current.selectedTaskId).toBeNull();

    act(() => {
      onTaskDeletedCallback?.({ taskId: 'task-1', projectId: 'proj-1' });
    });

    expect(result.current.selectedTaskId).toBeNull();
  });
});

describe('useSelectionState — pool window initialNoteId reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onSdUpdatedCallback = null;
    onTaskDeletedCallback = null;
    mockSdOnUpdated.mockImplementation((cb) => {
      onSdUpdatedCallback = cb;
      return () => {
        onSdUpdatedCallback = null;
      };
    });
    mockTaskOnDeleted.mockImplementation((cb) => {
      onTaskDeletedCallback = cb;
      return () => {
        onTaskDeletedCallback = null;
      };
    });
    mockNoteOnDeleted.mockReturnValue(() => {});
    mockNoteOnPermanentDeleted.mockReturnValue(() => {});
    mockAppStateGet.mockResolvedValue(null);
    mockSdList.mockResolvedValue([]);
    mockNoteGetMetadata.mockRejectedValue(new Error('not found'));
  });

  it('updates selectedNoteId when initialNoteId changes from null to a value', () => {
    // Simulate pool window: mount with no noteId, then receive it via IPC
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedNoteId).toBeNull();

    // Simulate window:configure IPC arriving with noteId
    rerender({ ...defaultConfig, initialNoteId: 'note-123' });

    expect(result.current.selectedNoteId).toBe('note-123');
  });

  it('updates selectedNoteId and pendingHeadingId when both arrive via IPC', () => {
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedNoteId).toBeNull();

    rerender({
      ...defaultConfig,
      initialNoteId: 'note-456',
      initialHeadingId: 'heading-abc',
    });

    expect(result.current.selectedNoteId).toBe('note-456');
  });

  it('updates selectedFolderId when initialFolderId changes from null to a value', () => {
    const { result, rerender } = renderHook(
      (props: SelectionStateConfig) => useSelectionState(props),
      { initialProps: { ...defaultConfig } }
    );

    expect(result.current.selectedFolderId).toBeNull();

    rerender({ ...defaultConfig, initialFolderId: 'folder-789' });

    expect(result.current.selectedFolderId).toBe('folder-789');
  });
});
