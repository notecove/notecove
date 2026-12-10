/**
 * useTasks Hook Tests
 *
 * Tests for task reactivity, particularly slug updates after move-to-project.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import {
  useFolderTasks,
  useAllTasks,
  useProjectTasks,
  useSearchTasks,
  useDiscoveredFromTasks,
  useExposedTasks,
  useBlockedByTasks,
  useChildTasks,
} from '../useTasks';
import type { TaskCache } from '../../types/electron';

// Capture event callbacks for simulating IPC events
let onUpdatedCallbacks: Array<(data: { task: TaskCache }) => void> = [];
let onSyncedCallbacks: Array<(data: { task: TaskCache }) => void> = [];
let onCreatedCallbacks: Array<(data: { projectId: string; task: TaskCache }) => void> = [];
let onDeletedCallbacks: Array<(data: { taskId: string }) => void> = [];
let onPinnedCallbacks: Array<(data: { taskId: string; pinned: boolean }) => void> = [];
let onPermanentDeletedCallbacks: Array<(taskId: string) => void> = [];
let onDiscoveredFromAddedCallbacks: Array<
  (data: { taskId: string; sourceTaskId: string }) => void
> = [];
let onDiscoveredFromRemovedCallbacks: Array<
  (data: { taskId: string; sourceTaskId: string }) => void
> = [];
let onBlockerAddedCallbacks: Array<(data: { taskId: string; blockerTaskId: string }) => void> = [];
let onBlockerRemovedCallbacks: Array<(data: { taskId: string; blockerTaskId: string }) => void> =
  [];
let onStateChangedCallbacks: Array<(data: { task: TaskCache }) => void> = [];
let onStateRemovedCallbacks: Array<(data: { projectId: string; stateId: string }) => void> = [];
let onTypeRemovedCallbacks: Array<(data: { projectId: string; typeId: string }) => void> = [];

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
const mockOnSynced = jest.fn().mockImplementation((cb) => {
  onSyncedCallbacks.push(cb);
  return () => {
    onSyncedCallbacks = onSyncedCallbacks.filter((c) => c !== cb);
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
const mockOnDiscoveredFromAdded = jest.fn().mockImplementation((cb) => {
  onDiscoveredFromAddedCallbacks.push(cb);
  return () => {
    onDiscoveredFromAddedCallbacks = onDiscoveredFromAddedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnDiscoveredFromRemoved = jest.fn().mockImplementation((cb) => {
  onDiscoveredFromRemovedCallbacks.push(cb);
  return () => {
    onDiscoveredFromRemovedCallbacks = onDiscoveredFromRemovedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnBlockerAdded = jest.fn().mockImplementation((cb) => {
  onBlockerAddedCallbacks.push(cb);
  return () => {
    onBlockerAddedCallbacks = onBlockerAddedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnBlockerRemoved = jest.fn().mockImplementation((cb) => {
  onBlockerRemovedCallbacks.push(cb);
  return () => {
    onBlockerRemovedCallbacks = onBlockerRemovedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnStateChanged = jest.fn().mockImplementation((cb) => {
  onStateChangedCallbacks.push(cb);
  return () => {
    onStateChangedCallbacks = onStateChangedCallbacks.filter((c) => c !== cb);
  };
});

const mockTaskListByProject = jest.fn();
const mockOnStateRemoved = jest.fn().mockImplementation((cb) => {
  onStateRemovedCallbacks.push(cb);
  return () => {
    onStateRemovedCallbacks = onStateRemovedCallbacks.filter((c) => c !== cb);
  };
});
const mockOnTypeRemoved = jest.fn().mockImplementation((cb) => {
  onTypeRemovedCallbacks.push(cb);
  return () => {
    onTypeRemovedCallbacks = onTypeRemovedCallbacks.filter((c) => c !== cb);
  };
});

const mockGetDiscoveredFrom = jest.fn();
const mockGetChildren = jest.fn();
const mockAddDiscoveredFrom = jest.fn();
const mockRemoveDiscoveredFrom = jest.fn();
const mockGetExposed = jest.fn();
const mockGetBlockedBy = jest.fn();
const mockAddBlocker = jest.fn();
const mockRemoveBlocker = jest.fn();

// Legacy single-callback accessor for useFolderTasks tests
const getOnUpdatedCallback = () => onUpdatedCallbacks[0] ?? null;

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    task: {
      list: mockTaskList,
      listByProject: mockTaskListByProject,
      search: mockTaskSearch,
      onCreated: mockOnCreated,
      onUpdated: mockOnUpdated,
      onSynced: mockOnSynced,
      onDeleted: mockOnDeleted,
      onPinned: mockOnPinned,
      onPermanentDeleted: mockOnPermanentDeleted,
      onStateChanged: mockOnStateChanged,
      onDiscoveredFromAdded: mockOnDiscoveredFromAdded,
      onDiscoveredFromRemoved: mockOnDiscoveredFromRemoved,
      onBlockerAdded: mockOnBlockerAdded,
      onBlockerRemoved: mockOnBlockerRemoved,
      getChildren: mockGetChildren,
      getDiscoveredFrom: mockGetDiscoveredFrom,
      addDiscoveredFrom: mockAddDiscoveredFrom,
      removeDiscoveredFrom: mockRemoveDiscoveredFrom,
      getExposed: mockGetExposed,
      getBlockedBy: mockGetBlockedBy,
      addBlocker: mockAddBlocker,
      removeBlocker: mockRemoveBlocker,
    },
    project: {
      onStateRemoved: mockOnStateRemoved,
      onTypeRemoved: mockOnTypeRemoved,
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
    typeIds: [],
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,

    assigneeId: null,
    contentPreview: 'Preview text',
    stateName: 'Todo',
    stateColor: '#cccccc',
    isTerminal: false,
    typeNames: [],
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    hasUncompletedBlockers: false,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    projectSlugPrefix: 'OLD',
    slug: {
      full: 'OLD-tas:k-1',
      short: 'OLD-tas',
      uniquePrefix: 'tas',
      rest: 'k-1',
    },
    ...overrides,
  };
}

function resetCallbacks() {
  onUpdatedCallbacks = [];
  onSyncedCallbacks = [];
  onCreatedCallbacks = [];
  onDeletedCallbacks = [];
  onPinnedCallbacks = [];
  onPermanentDeletedCallbacks = [];
  onDiscoveredFromAddedCallbacks = [];
  onDiscoveredFromRemovedCallbacks = [];
  onBlockerAddedCallbacks = [];
  onBlockerRemovedCallbacks = [];
  onStateChangedCallbacks = [];
  onStateRemovedCallbacks = [];
  onTypeRemovedCallbacks = [];
}

describe('useFolderTasks', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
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
    resetCallbacks();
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

describe('useDiscoveredFromTasks', () => {
  const TASK_ID = 'task-main';
  const SOURCE_ID = 'task-source';

  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockGetDiscoveredFrom.mockResolvedValue([]);
    mockAddDiscoveredFrom.mockResolvedValue(undefined);
    mockRemoveDiscoveredFrom.mockResolvedValue(undefined);
  });

  it('loads discovered-from tasks on mount', async () => {
    const sourceTask = createMockTask({ id: SOURCE_ID });
    mockGetDiscoveredFrom.mockResolvedValue([sourceTask]);

    const { result } = renderHook(() => useDiscoveredFromTasks(TASK_ID));

    await waitFor(() => {
      expect(result.current.discoveredFrom).toEqual([sourceTask]);
      expect(result.current.loading).toBe(false);
    });

    expect(mockGetDiscoveredFrom).toHaveBeenCalledWith(TASK_ID);
  });

  it('refreshes when onDiscoveredFromAdded fires for this task', async () => {
    mockGetDiscoveredFrom.mockResolvedValue([]);
    const { result } = renderHook(() => useDiscoveredFromTasks(TASK_ID));

    await waitFor(() => expect(result.current.loading).toBe(false));

    // Simulate a new source being added
    const updatedSources = [createMockTask({ id: SOURCE_ID })];
    mockGetDiscoveredFrom.mockResolvedValue(updatedSources);

    act(() => {
      for (const cb of onDiscoveredFromAddedCallbacks) {
        cb({ taskId: TASK_ID, sourceTaskId: SOURCE_ID });
      }
    });

    await waitFor(() => {
      expect(result.current.discoveredFrom).toEqual(updatedSources);
    });
  });

  it('does not refresh when onDiscoveredFromAdded fires for a different task', async () => {
    const { result } = renderHook(() => useDiscoveredFromTasks(TASK_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const callCount = mockGetDiscoveredFrom.mock.calls.length;

    act(() => {
      for (const cb of onDiscoveredFromAddedCallbacks) {
        cb({ taskId: 'other-task', sourceTaskId: SOURCE_ID });
      }
    });

    expect(mockGetDiscoveredFrom).toHaveBeenCalledTimes(callCount);
  });

  it('refreshes when onDiscoveredFromRemoved fires for this task', async () => {
    const sourceTask = createMockTask({ id: SOURCE_ID });
    mockGetDiscoveredFrom.mockResolvedValue([sourceTask]);
    const { result } = renderHook(() => useDiscoveredFromTasks(TASK_ID));

    await waitFor(() => expect(result.current.discoveredFrom).toHaveLength(1));

    mockGetDiscoveredFrom.mockResolvedValue([]);

    act(() => {
      for (const cb of onDiscoveredFromRemovedCallbacks) {
        cb({ taskId: TASK_ID, sourceTaskId: SOURCE_ID });
      }
    });

    await waitFor(() => {
      expect(result.current.discoveredFrom).toHaveLength(0);
    });
  });

  it('subscribes to onDiscoveredFromAdded and onDiscoveredFromRemoved', async () => {
    renderHook(() => useDiscoveredFromTasks(TASK_ID));
    await waitFor(() => expect(mockGetDiscoveredFrom).toHaveBeenCalled());

    expect(mockOnDiscoveredFromAdded).toHaveBeenCalled();
    expect(mockOnDiscoveredFromRemoved).toHaveBeenCalled();
  });
});

describe('useExposedTasks', () => {
  const TASK_ID = 'task-source';
  const EXPOSED_ID = 'task-exposed';

  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockGetExposed.mockResolvedValue([]);
    mockAddDiscoveredFrom.mockResolvedValue(undefined);
    mockRemoveDiscoveredFrom.mockResolvedValue(undefined);
  });

  it('loads exposed tasks on mount', async () => {
    const exposedTask = createMockTask({ id: EXPOSED_ID });
    mockGetExposed.mockResolvedValue([exposedTask]);

    const { result } = renderHook(() => useExposedTasks(TASK_ID));

    await waitFor(() => {
      expect(result.current.exposedTasks).toEqual([exposedTask]);
      expect(result.current.loading).toBe(false);
    });

    expect(mockGetExposed).toHaveBeenCalledWith(TASK_ID);
  });

  it('refreshes when onDiscoveredFromAdded fires with sourceTaskId === taskId', async () => {
    mockGetExposed.mockResolvedValue([]);
    const { result } = renderHook(() => useExposedTasks(TASK_ID));

    await waitFor(() => expect(result.current.loading).toBe(false));

    const newExposed = [createMockTask({ id: EXPOSED_ID })];
    mockGetExposed.mockResolvedValue(newExposed);

    act(() => {
      for (const cb of onDiscoveredFromAddedCallbacks) {
        cb({ taskId: EXPOSED_ID, sourceTaskId: TASK_ID });
      }
    });

    await waitFor(() => {
      expect(result.current.exposedTasks).toEqual(newExposed);
    });
  });

  it('does not refresh when onDiscoveredFromAdded fires with different sourceTaskId', async () => {
    const { result } = renderHook(() => useExposedTasks(TASK_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const callCount = mockGetExposed.mock.calls.length;

    act(() => {
      for (const cb of onDiscoveredFromAddedCallbacks) {
        cb({ taskId: EXPOSED_ID, sourceTaskId: 'other-source' });
      }
    });

    expect(mockGetExposed).toHaveBeenCalledTimes(callCount);
  });

  it('refreshes when onDiscoveredFromRemoved fires with sourceTaskId === taskId', async () => {
    const exposedTask = createMockTask({ id: EXPOSED_ID });
    mockGetExposed.mockResolvedValue([exposedTask]);
    const { result } = renderHook(() => useExposedTasks(TASK_ID));

    await waitFor(() => expect(result.current.exposedTasks).toHaveLength(1));

    mockGetExposed.mockResolvedValue([]);

    act(() => {
      for (const cb of onDiscoveredFromRemovedCallbacks) {
        cb({ taskId: EXPOSED_ID, sourceTaskId: TASK_ID });
      }
    });

    await waitFor(() => {
      expect(result.current.exposedTasks).toHaveLength(0);
    });
  });

  it('addExposed calls addDiscoveredFrom(newTaskId, taskId) and reloads', async () => {
    const { result } = renderHook(() => useExposedTasks(TASK_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const newExposed = [createMockTask({ id: EXPOSED_ID })];
    mockGetExposed.mockResolvedValue(newExposed);

    await act(async () => {
      await result.current.addExposed(EXPOSED_ID);
    });

    expect(mockAddDiscoveredFrom).toHaveBeenCalledWith(EXPOSED_ID, TASK_ID);
    expect(result.current.exposedTasks).toEqual(newExposed);
  });

  it('removeExposed calls removeDiscoveredFrom(taskId, sourceTaskId) and reloads', async () => {
    const exposedTask = createMockTask({ id: EXPOSED_ID });
    mockGetExposed.mockResolvedValue([exposedTask]);
    const { result } = renderHook(() => useExposedTasks(TASK_ID));

    await waitFor(() => expect(result.current.exposedTasks).toHaveLength(1));

    mockGetExposed.mockResolvedValue([]);

    await act(async () => {
      await result.current.removeExposed(EXPOSED_ID);
    });

    expect(mockRemoveDiscoveredFrom).toHaveBeenCalledWith(EXPOSED_ID, TASK_ID);
    expect(result.current.exposedTasks).toHaveLength(0);
  });
});

describe('useBlockedByTasks mutations', () => {
  const TASK_ID = 'task-blocker';
  const BLOCKED_ID = 'task-blocked';

  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockGetBlockedBy.mockResolvedValue([]);
    mockAddBlocker.mockResolvedValue(undefined);
    mockRemoveBlocker.mockResolvedValue(undefined);
  });

  it('addBlockedBy calls addBlocker(newTaskId, taskId) and reloads', async () => {
    const { result } = renderHook(() => useBlockedByTasks(TASK_ID));
    await waitFor(() => expect(result.current.loading).toBe(false));

    const newBlocked = [createMockTask({ id: BLOCKED_ID })];
    mockGetBlockedBy.mockResolvedValue(newBlocked);

    await act(async () => {
      await result.current.addBlockedBy(BLOCKED_ID);
    });

    expect(mockAddBlocker).toHaveBeenCalledWith(BLOCKED_ID, TASK_ID);
    expect(result.current.blockedTasks).toEqual(newBlocked);
  });

  it('removeBlockedBy calls removeBlocker(taskId, blockerTaskId) and reloads', async () => {
    const blockedTask = createMockTask({ id: BLOCKED_ID });
    mockGetBlockedBy.mockResolvedValue([blockedTask]);
    const { result } = renderHook(() => useBlockedByTasks(TASK_ID));

    await waitFor(() => expect(result.current.blockedTasks).toHaveLength(1));

    mockGetBlockedBy.mockResolvedValue([]);

    await act(async () => {
      await result.current.removeBlockedBy(BLOCKED_ID);
    });

    expect(mockRemoveBlocker).toHaveBeenCalledWith(BLOCKED_ID, TASK_ID);
    expect(result.current.blockedTasks).toHaveLength(0);
  });
});

describe('useChildTasks', () => {
  const PARENT_ID = 'parent-task-1';

  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockGetChildren.mockResolvedValue([]);
  });

  it('loads children on mount', async () => {
    const child = createMockTask({ id: 'child-1', parentTaskId: PARENT_ID });
    mockGetChildren.mockResolvedValue([child]);

    const { result } = renderHook(() => useChildTasks(PARENT_ID));

    await waitFor(() => {
      expect(result.current.children).toHaveLength(1);
    });
    expect(result.current.children[0]!.id).toBe('child-1');
  });

  it('adds new child when task:created fires with matching parentTaskId', async () => {
    mockGetChildren.mockResolvedValue([]);

    const { result } = renderHook(() => useChildTasks(PARENT_ID));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const newChild = createMockTask({ id: 'child-new', parentTaskId: PARENT_ID });

    act(() => {
      for (const cb of onCreatedCallbacks) {
        cb({ projectId: 'project-1', task: newChild });
      }
    });

    expect(result.current.children).toHaveLength(1);
    expect(result.current.children[0]!.id).toBe('child-new');
  });

  it('does not add child when task:created fires with different parentTaskId', async () => {
    mockGetChildren.mockResolvedValue([]);

    const { result } = renderHook(() => useChildTasks(PARENT_ID));

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const unrelated = createMockTask({ id: 'child-other', parentTaskId: 'other-parent' });

    act(() => {
      for (const cb of onCreatedCallbacks) {
        cb({ projectId: 'project-1', task: unrelated });
      }
    });

    expect(result.current.children).toHaveLength(0);
  });

  it('does not duplicate child if task:created fires for already-loaded child', async () => {
    const existing = createMockTask({ id: 'child-1', parentTaskId: PARENT_ID });
    mockGetChildren.mockResolvedValue([existing]);

    const { result } = renderHook(() => useChildTasks(PARENT_ID));

    await waitFor(() => {
      expect(result.current.children).toHaveLength(1);
    });

    act(() => {
      for (const cb of onCreatedCallbacks) {
        cb({ projectId: 'project-1', task: existing });
      }
    });

    expect(result.current.children).toHaveLength(1);
  });

  it('removes child when task:deleted fires', async () => {
    const child = createMockTask({ id: 'child-1', parentTaskId: PARENT_ID });
    mockGetChildren.mockResolvedValue([child]);

    const { result } = renderHook(() => useChildTasks(PARENT_ID));

    await waitFor(() => {
      expect(result.current.children).toHaveLength(1);
    });

    act(() => {
      for (const cb of onDeletedCallbacks) {
        cb({ taskId: 'child-1' });
      }
    });

    expect(result.current.children).toHaveLength(0);
  });
});

describe('useFolderTasks - project event reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockTaskList.mockReset();
    mockTaskList.mockResolvedValue([]);
  });

  it('re-fetches tasks when onStateRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', stateName: 'Old State' })];
    const updated = [createMockTask({ id: 'task-1', stateName: 'To Do' })];
    mockTaskList.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('Old State');
    });

    act(() => {
      for (const cb of onStateRemovedCallbacks) {
        cb({ projectId: 'project-1', stateId: 'old-state-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('To Do');
    });

    expect(mockTaskList).toHaveBeenCalledTimes(2);
  });

  it('re-fetches tasks when onTypeRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', typeNames: ['Bug'] })];
    const updated = [createMockTask({ id: 'task-1', typeNames: [] })];
    mockTaskList.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useFolderTasks('folder-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual(['Bug']);
    });

    act(() => {
      for (const cb of onTypeRemovedCallbacks) {
        cb({ projectId: 'project-1', typeId: 'bug-type-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual([]);
    });

    expect(mockTaskList).toHaveBeenCalledTimes(2);
  });
});

describe('useAllTasks - project event reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockTaskList.mockReset();
    mockTaskList.mockResolvedValue([]);
  });

  it('re-fetches tasks when onStateRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', stateName: 'Old State' })];
    const updated = [createMockTask({ id: 'task-1', stateName: 'To Do' })];
    mockTaskList.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useAllTasks('sd-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('Old State');
    });

    act(() => {
      for (const cb of onStateRemovedCallbacks) {
        cb({ projectId: 'project-1', stateId: 'old-state-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('To Do');
    });

    expect(mockTaskList).toHaveBeenCalledTimes(2);
  });

  it('re-fetches tasks when onTypeRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', typeNames: ['Bug'] })];
    const updated = [createMockTask({ id: 'task-1', typeNames: [] })];
    mockTaskList.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useAllTasks('sd-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual(['Bug']);
    });

    act(() => {
      for (const cb of onTypeRemovedCallbacks) {
        cb({ projectId: 'project-1', typeId: 'bug-type-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual([]);
    });

    expect(mockTaskList).toHaveBeenCalledTimes(2);
  });
});

describe('useProjectTasks - project event reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetCallbacks();
    mockTaskListByProject.mockReset();
    mockTaskListByProject.mockResolvedValue([]);
  });

  it('re-fetches tasks when onStateRemoved fires for same project', async () => {
    const initial = [createMockTask({ id: 'task-1', projectId: 'project-1', stateName: 'Old' })];
    const updated = [createMockTask({ id: 'task-1', projectId: 'project-1', stateName: 'To Do' })];
    mockTaskListByProject.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('Old');
    });

    act(() => {
      for (const cb of onStateRemovedCallbacks) {
        cb({ projectId: 'project-1', stateId: 'old-state-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('To Do');
    });

    expect(mockTaskListByProject).toHaveBeenCalledTimes(2);
  });

  it('does not re-fetch when onStateRemoved fires for a different project', async () => {
    const initial = [createMockTask({ id: 'task-1', projectId: 'project-1' })];
    mockTaskListByProject.mockResolvedValue(initial);

    renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(mockTaskListByProject).toHaveBeenCalledTimes(1);
    });

    act(() => {
      for (const cb of onStateRemovedCallbacks) {
        cb({ projectId: 'project-other', stateId: 'some-state' });
      }
    });

    // Still only 1 call — no reload triggered for different project
    expect(mockTaskListByProject).toHaveBeenCalledTimes(1);
  });

  it('re-fetches tasks when onTypeRemoved fires for same project', async () => {
    const initial = [createMockTask({ id: 'task-1', projectId: 'project-1', typeNames: ['Bug'] })];
    const updated = [createMockTask({ id: 'task-1', projectId: 'project-1', typeNames: [] })];
    mockTaskListByProject.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual(['Bug']);
    });

    act(() => {
      for (const cb of onTypeRemovedCallbacks) {
        cb({ projectId: 'project-1', typeId: 'bug-type-id' });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual([]);
    });

    expect(mockTaskListByProject).toHaveBeenCalledTimes(2);
  });

  it('does not re-fetch when onTypeRemoved fires for a different project', async () => {
    const initial = [createMockTask({ id: 'task-1', projectId: 'project-1', typeNames: ['Bug'] })];
    mockTaskListByProject.mockResolvedValue(initial);

    renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(mockTaskListByProject).toHaveBeenCalledTimes(1);
    });

    act(() => {
      for (const cb of onTypeRemovedCallbacks) {
        cb({ projectId: 'project-other', typeId: 'some-type' });
      }
    });

    expect(mockTaskListByProject).toHaveBeenCalledTimes(1);
  });

  it('updates commentCount when task:updated fires with a changed count (GH#122 regression guard)', async () => {
    const initial = [createMockTask({ id: 'task-1', projectId: 'project-1', commentCount: 0 })];
    mockTaskListByProject.mockResolvedValue(initial);

    const { result } = renderHook(() => useProjectTasks('project-1'));

    await waitFor(() => {
      expect(result.current.tasks[0]!.commentCount).toBe(0);
    });

    const updatedTask = createMockTask({ id: 'task-1', projectId: 'project-1', commentCount: 1 });
    act(() => {
      for (const cb of onUpdatedCallbacks) {
        cb({ task: updatedTask });
      }
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.commentCount).toBe(1);
    });
  });
});

describe('useSearchTasks - project event reactivity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    resetCallbacks();
    mockTaskSearch.mockReset();
    mockTaskSearch.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('re-executes search when onStateRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', stateName: 'Old State' })];
    const updated = [createMockTask({ id: 'task-1', stateName: 'To Do' })];
    mockTaskSearch.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useSearchTasks('matching'));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('Old State');
    });

    act(() => {
      for (const cb of onStateRemovedCallbacks) {
        cb({ projectId: 'project-1', stateId: 'old-state-id' });
      }
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.stateName).toBe('To Do');
    });

    expect(mockTaskSearch).toHaveBeenCalledTimes(2);
  });

  it('re-executes search when onTypeRemoved fires', async () => {
    const initial = [createMockTask({ id: 'task-1', typeNames: ['Bug'] })];
    const updated = [createMockTask({ id: 'task-1', typeNames: [] })];
    mockTaskSearch.mockResolvedValueOnce(initial).mockResolvedValueOnce(updated);

    const { result } = renderHook(() => useSearchTasks('matching'));

    act(() => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual(['Bug']);
    });

    act(() => {
      for (const cb of onTypeRemovedCallbacks) {
        cb({ projectId: 'project-1', typeId: 'bug-type-id' });
      }
      jest.advanceTimersByTime(500);
    });

    await waitFor(() => {
      expect(result.current.tasks[0]!.typeNames).toEqual([]);
    });

    expect(mockTaskSearch).toHaveBeenCalledTimes(2);
  });
});
