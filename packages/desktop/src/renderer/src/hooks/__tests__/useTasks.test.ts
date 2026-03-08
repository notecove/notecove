/**
 * useTasks Hook Tests
 *
 * Tests for task reactivity, particularly slug updates after move-to-project.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useFolderTasks } from '../useTasks';
import type { TaskCache } from '../../types/electron';

// Capture event callbacks for simulating IPC events
let onUpdatedCallback: ((data: { task: TaskCache }) => void) | null = null;

const mockTaskList = jest.fn();
const mockOnCreated = jest.fn().mockImplementation(() => {
  return () => {};
});
const mockOnUpdated = jest.fn().mockImplementation((cb) => {
  onUpdatedCallback = cb;
  return () => {
    onUpdatedCallback = null;
  };
});
const mockOnDeleted = jest.fn().mockImplementation(() => {
  return () => {};
});
const mockOnPinned = jest.fn().mockImplementation(() => {
  return () => {};
});
const mockOnPermanentDeleted = jest.fn().mockImplementation(() => {
  return () => {};
});

const mockOnPermanentDeleted = jest.fn().mockImplementation(() => {
  return () => {};
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    task: {
      list: mockTaskList,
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
    onUpdatedCallback = null;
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
      onUpdatedCallback!({ task: updatedTask });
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
      onUpdatedCallback!({ task: updatedTask });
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
      onUpdatedCallback!({ task: newTask });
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
