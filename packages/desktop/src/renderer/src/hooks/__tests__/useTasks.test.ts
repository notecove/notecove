/**
 * useTasks Hook Tests
 *
 * Tests for task reactivity, particularly slug updates after move-to-project.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useFolderTasks, useSearchTasks } from '../useTasks';
import type { TaskCache } from '../../types/electron';

// Capture event callbacks for simulating IPC events
let onUpdatedCallbacks: Array<(data: { task: TaskCache }) => void> = [];
let onCreatedCallbacks: Array<(data: { projectId: string; task: TaskCache }) => void> = [];
let onDeletedCallbacks: Array<(data: { taskId: string }) => void> = [];
let onPinnedCallbacks: Array<(data: { taskId: string; pinned: boolean }) => void> = [];
let onPermanentDeletedCallbacks: Array<(taskId: string) => void> = [];

const mockTaskList = jest.fn();
const mockTaskSearch = jest.fn();
const mockOnCreated = jest.fn().mockImplementation((cb) => {
  onCreatedCallbacks.push(cb);
  return () => {
    onCreatedCallbacks = onCreatedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallbacks.push(cb);
  return () => {
    onUpdatedCallbacks = onUpdatedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnDeleted = jest.fn().mockImplementation((cb) => {
  onDeletedCallbacks.push(cb);
  return () => {
    onDeletedCallbacks = onDeletedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnPinned = jest.fn().mockImplementation((cb) => {
  onPinnedCallbacks.push(cb);
  return () => {
    onPinnedCallbacks = onPinnedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnPermanentDeleted = jest.fn().mockImplementation((cb) => {
  onPermanentDeletedCallbacks.push(cb);
  return () => {
    onPermanentDeletedCallbacks = onPermanentDeletedCallbacks.filter((c) => c !== cb);
  };
});

// Legacy single-callback accessor for useFolderTasks tests
const getOnUpdatedCallback = () => onUpdatedCallbacks[0] ?? null;

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    task: {
      list: mockTaskList,
      search: mockTaskSearch,
      onCreated: mockOnCreated,
      onUpdated: mockOnUpdated,
      onDeleted: mockOnDeleted,
      onPinned: mockOnPinned,
      onPermanentDeleted: mockOnPermanentDeleted,
    },
  },
});

function createMockTask(overrides: Partial<TaskCache> = {}): TaskCache {
  return {
    id: 'task-1',
    title: 'Test Task',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 2000,
    deleted: false,
    pinned: false,
    projectId: 'project-1',
    stateId: 'state-1',
    priority: 3 as const,
    typeId: null,
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,

    assigneeId: null,
    contentPreview: 'Preview text',
    stateName: 'Todo',
    stateColor: '#cccccc',
    isTerminal: false,
    typeName: null,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    projectSlugPrefix: 'OLD',
    ...overrides,
  };
}

describe('useFolderTasks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    onUpdatedCallbacks = [];
    onCreatedCallbacks = [];
    onDeletedCallbacks = [];
    onPinnedCallbacks = [];
    onPermanentDeletedCallbacks = [];
    mockTaskList.mockResolvedValue([]);
  });

  it('should load tasks for a folder', async () => {
    const tasks = [createMockTask({ id: 'task-1' }), createMockTask({ id: 'task-2' })];
    mockTaskList.mockResolvedValue(tasks);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks).toEqual(tasks);
      expect(result.current.loading).toBe(false);
    });
  });

  it('should update projectSlugPrefix when task:updated event fires with changed slug prefix', async () => {
    const originalTask = createMockTask({
      id: 'task-1',
      folderId: 'folder-1',
      projectId: 'project-1',
      projectSlugPrefix: 'OLD',
    });
    mockTaskList.mockResolvedValue([originalTask]);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    // Wait for initial load
    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
      expect(result.current.tasks[0]!.projectSlugPrefix).toBe('OLD');
    });

    // Simulate task:updated event after move-to-project
    // Task stays in same folder but project (and slug prefix) changed
    const updatedTask = createMockTask({
      id: 'task-1',
      folderId: 'folder-1', // Same folder — target project has null default_folder_id
      projectId: 'project-2', // Different project
      projectSlugPrefix: 'NEW', // New slug prefix from new project
    });

    act(() => {
      getOnUpdatedCallback()!({ task: updatedTask });
    });

    // The task in the list should have the updated projectSlugPrefix
    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]!.projectSlugPrefix).toBe('NEW');
    expect(result.current.tasks[0]!.projectId).toBe('project-2');
  });

  it('should remove task from folder when task:updated event shows different folderId', async () => {
    const originalTask = createMockTask({
      id: 'task-1',
      folderId: 'folder-1',
    });
    mockTaskList.mockResolvedValue([originalTask]);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    // Task moved to different folder
    const updatedTask = createMockTask({
      id: 'task-1',
      folderId: 'folder-2', // Different folder
    });

    act(() => {
      getOnUpdatedCallback()!({ task: updatedTask });
    });

    expect(result.current.tasks).toHaveLength(0);
  });

  it('should add task when task:updated event shows task moved to this folder', async () => {
    mockTaskList.mockResolvedValue([]);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(0);
    });

    const newTask = createMockTask({
      id: 'task-new',
      folderId: 'folder-1',
    });

    act(() => {
      getOnUpdatedCallback()!({ task: newTask });
    });

    expect(result.current.tasks).toHaveLength(1);
    expect(result.current.tasks[0]!.id).toBe('task-new');
  });

  it('should re-fetch tasks from DB when refresh is called', async () => {
    const originalTask = createMockTask({
      id: 'task-1',
      projectSlugPrefix: 'OLD',
    });
    mockTaskList.mockResolvedValue([originalTask]);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
      expect(result.current.tasks[0]!.projectSlugPrefix).toBe('OLD');
    });

    // Simulate DB having updated data after a move-to-project
    const updatedTask = createMockTask({
      id: 'task-1',
      projectSlugPrefix: 'NEW',
      projectId: 'project-2',
    });
    mockTaskList.mockResolvedValue([updatedTask]);

    // Call refresh
    act(() => {
      result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.projectSlugPrefix).toBe('NEW');
    });

    // Verify list was called again
    expect(mockTaskList).toHaveBeenCalledTimes(2);
  });
});

describe('useSearchTasks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    onUpdatedCallbacks = [];
    onCreatedCallbacks = [];
    onDeletedCallbacks = [];
    onPinnedCallbacks = [];
    onPermanentDeletedCallbacks = [];
    mockTaskSearch.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should load search results', async () => {
    const tasks = [createMockTask({ id: 'task-1', title: 'matching task' })];
    mockTaskSearch.mockResolvedValue(tasks);

    const { result } = renderHook(() => useSearchTasks('matching'));

    // Advance past debounce
    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks).toEqual(tasks);
      expect(result.current.loading).toBe(false);
    });
  });

  it('should re-execute search when task:updated event fires', async () => {
    const initialTasks = [
      createMockTask({ id: 'task-1', title: 'matching task', stateId: 'todo' }),
    ];
    mockTaskSearch.mockResolvedValue(initialTasks);

    const { result } = renderHook(() => useSearchTasks('matching', { projectId: 'project-1' }));

    // Advance past initial debounce (300ms)
    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    // Now simulate a task update — the search should re-execute with fresh results
    const updatedTasks = [
      createMockTask({ id: 'task-1', title: 'matching task', stateId: 'done' }),
    ];
    mockTaskSearch.mockResolvedValue(updatedTasks);

    act(() => {
      // Fire the onUpdated event (useSearchTasks should be subscribed)
      for (const cb of onUpdatedCallbacks) {
        cb({ task: createMockTask({ id: 'task-1', stateId: 'done' }) });
      }
      // Advance past refresh debounce (500ms)
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateId).toBe('done');
    });

    // search should have been called twice: initial + after event
    expect(mockTaskSearch).toHaveBeenCalledTimes(2);
  });

  it('should re-execute search when task:created event fires', async () => {
    mockTaskSearch.mockResolvedValue([]);

    const { result } = renderHook(() => useSearchTasks('matching', { projectId: 'project-1' }));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(0);
    });

    // New task created that matches search
    const newTasks = [createMockTask({ id: 'task-new', title: 'matching new task' })];
    mockTaskSearch.mockResolvedValue(newTasks);

    act(() => {
      for (const cb of onCreatedCallbacks) {
        cb({ projectId: 'project-1', task: createMockTask({ id: 'task-new' }) });
      }
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    expect(mockTaskSearch).toHaveBeenCalledTimes(2);
  });

  it('should re-execute search when task:deleted event fires', async () => {
    const initialTasks = [createMockTask({ id: 'task-1', title: 'matching task' })];
    mockTaskSearch.mockResolvedValue(initialTasks);

    const { result } = renderHook(() => useSearchTasks('matching'));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(1);
    });

    // Task deleted — search should return empty
    mockTaskSearch.mockResolvedValue([]);

    act(() => {
      for (const cb of onDeletedCallbacks) {
        cb({ taskId: 'task-1' });
      }
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(result.current.tasks).toHaveLength(0);
    });

    expect(mockTaskSearch).toHaveBeenCalledTimes(2);
  });

  it('should debounce multiple rapid events into a single re-search', async () => {
    const tasks = [createMockTask({ id: 'task-1', title: 'matching task' })];
    mockTaskSearch.mockResolvedValue(tasks);

    renderHook(() => useSearchTasks('matching'));

    // Advance past initial debounce
    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(mockTaskSearch).toHaveBeenCalledTimes(1);
    });

    // Fire multiple events rapidly — should coalesce into a single re-search
    act(() => {
      for (const cb of onUpdatedCallbacks) {
        cb({ task: createMockTask({ id: 'task-1' }) });
      }
    });
    act(() => {
      for (const cb of onUpdatedCallbacks) {
        cb({ task: createMockTask({ id: 'task-2' }) });
      }
    });
    act(() => {
      for (const cb of onUpdatedCallbacks) {
        cb({ task: createMockTask({ id: 'task-3' }) });
      }
    });

    // Advance past refresh debounce
    act(() => {
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      // Only 2 calls total: initial + one debounced refresh (not 4)
      expect(mockTaskSearch).toHaveBeenCalledTimes(2);
    });
  });

  it('should not subscribe to events when query is too short', () => {
    renderHook(() => useSearchTasks('a'));

    // With query < 2 chars, no subscriptions should be set up
    expect(mockOnUpdated).not.toHaveBeenCalled();
    expect(mockOnCreated).not.toHaveBeenCalled();
    expect(mockOnDeleted).not.toHaveBeenCalled();
  });
});
