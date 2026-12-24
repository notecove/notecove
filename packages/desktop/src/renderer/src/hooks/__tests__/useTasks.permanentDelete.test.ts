/**
 * useTasks Hook Tests — permanentDeleted event handling
 *
 * Tests that useFolderTasks, useAllTasks, and useProjectTasks
 * remove tasks when task:onPermanentDeleted fires.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useFolderTasks, useAllTasks, useProjectTasks } from '../useTasks';

// Captured callback for the event under test
let onPermanentDeletedCallback: ((taskId: string) => void) | null = null;

const noop = () => {};
const mockTaskList = jest.fn();
const mockTaskListByProject = jest.fn();

const mockOnPermanentDeleted = jest.fn().mockImplementation((cb) => {
  onPermanentDeletedCallback = cb;
  return () => {
    onPermanentDeletedCallback = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    task: {
      list: mockTaskList,
      listByProject: mockTaskListByProject,
      onCreated: jest.fn().mockReturnValue(noop),
      onUpdated: jest.fn().mockReturnValue(noop),
      onSynced: jest.fn().mockReturnValue(noop),
      onDeleted: jest.fn().mockReturnValue(noop),
      onPermanentDeleted: mockOnPermanentDeleted,
      onPinned: jest.fn().mockReturnValue(noop),
    },
    project: {
      onStateRemoved: jest.fn().mockReturnValue(noop),
      onTypeRemoved: jest.fn().mockReturnValue(noop),
    },
  },
});

const sampleTasks = [
  {
    id: 'task-1',
    title: 'Task 1',
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    modified: 1000,
    pinned: false,
    deleted: false,
  },
  {
    id: 'task-2',
    title: 'Task 2',
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    modified: 2000,
    pinned: false,
    deleted: false,
  },
  {
    id: 'task-3',
    title: 'Task 3',
    sdId: 'sd-1',
    folderId: 'folder-1',
    projectId: 'project-1',
    modified: 3000,
    pinned: false,
    deleted: false,
  },
];

describe('useFolderTasks — onPermanentDeleted', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onPermanentDeletedCallback = null;
    mockTaskList.mockResolvedValue([...sampleTasks]);
  });

  it('removes task from list when onPermanentDeleted fires', async () => {
    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(3);
    });

    // Fire permanentDeleted event for task-2
    act(() => {
      onPermanentDeletedCallback?.('task-2');
    });

    expect(result.current.tasks).toHaveLength(2);
    expect(result.current.tasks.find((t) => t.id === 'task-2')).toBeUndefined();
  });

  it('subscribes to onPermanentDeleted on mount', () => {
    renderHook(() => useFolderTasks('folder-1'));
    expect(mockOnPermanentDeleted).toHaveBeenCalled();
  });
});

describe('useAllTasks — onPermanentDeleted', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onPermanentDeletedCallback = null;
    mockTaskList.mockResolvedValue([...sampleTasks]);
  });

  it('removes task from list when onPermanentDeleted fires', async () => {
    const { result } = renderHook(() => useAllTasks('sd-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(3);
    });

    act(() => {
      onPermanentDeletedCallback?.('task-1');
    });

    expect(result.current.tasks).toHaveLength(2);
    expect(result.current.tasks.find((t) => t.id === 'task-1')).toBeUndefined();
  });

  it('subscribes to onPermanentDeleted on mount', () => {
    renderHook(() => useAllTasks('sd-1'));
    expect(mockOnPermanentDeleted).toHaveBeenCalled();
  });
});

describe('useProjectTasks — onPermanentDeleted', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onPermanentDeletedCallback = null;
    mockTaskListByProject.mockResolvedValue([...sampleTasks]);
  });

  it('removes task from list when onPermanentDeleted fires', async () => {
    const { result } = renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(3);
    });

    act(() => {
      onPermanentDeletedCallback?.('task-3');
    });

    expect(result.current.tasks).toHaveLength(2);
    expect(result.current.tasks.find((t) => t.id === 'task-3')).toBeUndefined();
  });

  it('subscribes to onPermanentDeleted on mount', () => {
    renderHook(() => useProjectTasks('project-1'));
    expect(mockOnPermanentDeleted).toHaveBeenCalled();
  });
});
