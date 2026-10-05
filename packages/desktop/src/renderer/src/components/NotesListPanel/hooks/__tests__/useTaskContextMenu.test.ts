/**
 * Tests for useTaskContextMenu hook.
 *
 * Tests batch delete and batch move operations for task multiselect.
 */

import { renderHook, act } from '@testing-library/react';
import { useTaskContextMenu } from '../useTaskContextMenu';
import type { TaskCache } from '../../../../types/electron';
import { setWindowElectronAPI } from '../../../../__tests__/test-utils';

// Mock clipboard API
const mockWriteText = jest.fn().mockResolvedValue(undefined);
Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: mockWriteText },
  writable: true,
  configurable: true,
});

// Mock electronAPI
const mockDelete = jest.fn().mockResolvedValue(undefined);
const mockMove = jest.fn().mockResolvedValue(undefined);
const mockTogglePin = jest.fn().mockResolvedValue(undefined);
const mockSdList = jest.fn().mockResolvedValue([]);
const mockFolderList = jest.fn().mockResolvedValue([]);

beforeAll(() => {
  setWindowElectronAPI({
    task: {
      delete: mockDelete,
      move: mockMove,
      togglePin: mockTogglePin,
    },
    sd: { list: mockSdList },
    folder: { list: mockFolderList },
  });
});

afterEach(() => {
  jest.clearAllMocks();
});

function mockTask(id: string, overrides: Partial<TaskCache> = {}): TaskCache {
  return {
    id,
    title: `Task ${id}`,
    sdId: 'sd-1',
    projectId: 'proj-1',
    projectSlugPrefix: 'tst',
    stateId: 'state-1',
    stateName: 'To Do',
    stateColor: '#ccc',
    priority: 3,
    typeNames: [],
    typeId: null,
    color: null,
    hasUncompletedBlockers: false,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    folderId: null,
    parentTaskId: null,
    pinned: false,
    modified: Date.now(),
    created: Date.now(),
    isTerminal: false,
    slug: {
      full: `TST-${id}:rest`,
      short: `TST-${id}`,
      uniquePrefix: id,
      rest: 'rest',
    },
    ...overrides,
  } as TaskCache;
}

describe('useTaskContextMenu', () => {
  const tasks = [mockTask('task-1'), mockTask('task-2'), mockTask('task-3')];
  const setError = jest.fn();
  const setSelectedTaskIds = jest.fn();

  function makeMouseEvent(x = 100, y = 100): React.MouseEvent {
    return {
      preventDefault: jest.fn(),
      clientX: x,
      clientY: y,
    } as unknown as React.MouseEvent;
  }

  describe('right-click on unselected task adds it to selection', () => {
    it('should add right-clicked task to multi-selection', () => {
      const selectedTaskIds = new Set(['task-1', 'task-2']);

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-3');
      });

      // Should have called setSelectedTaskIds to add task-3
      expect(setSelectedTaskIds).toHaveBeenCalled();
      const updater = setSelectedTaskIds.mock.calls[0][0];
      const newSet = updater(selectedTaskIds);
      expect(newSet.has('task-3')).toBe(true);
      expect(newSet.has('task-1')).toBe(true);
      expect(newSet.has('task-2')).toBe(true);
    });

    it('should not modify selection when right-clicking on already-selected task', () => {
      const selectedTaskIds = new Set(['task-1', 'task-2']);

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-1');
      });

      // Should NOT have called setSelectedTaskIds
      expect(setSelectedTaskIds).not.toHaveBeenCalled();
    });
  });

  describe('batch delete', () => {
    it('should delete all selected tasks', async () => {
      const selectedTaskIds = new Set(['task-1', 'task-2', 'task-3']);

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      // Open context menu
      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-1');
      });

      // Click delete
      act(() => {
        result.current.handleDeleteTaskFromMenu();
      });

      // Confirm delete
      await act(async () => {
        await result.current.handleConfirmTaskDelete();
      });

      // Should have deleted all 3 tasks
      expect(mockDelete).toHaveBeenCalledTimes(3);
      expect(mockDelete).toHaveBeenCalledWith('task-1');
      expect(mockDelete).toHaveBeenCalledWith('task-2');
      expect(mockDelete).toHaveBeenCalledWith('task-3');

      // Should clear selection (called with new empty Set)
      const clearCalls = setSelectedTaskIds.mock.calls.filter(
        (call) => call[0] instanceof Set && (call[0] as Set<string>).size === 0
      );
      expect(clearCalls.length).toBeGreaterThanOrEqual(1);
    });

    it('should delete single task when no multiselect', async () => {
      const selectedTaskIds = new Set<string>();

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      // Open context menu on task-2
      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-2');
      });

      // Click delete
      act(() => {
        result.current.handleDeleteTaskFromMenu();
      });

      // Confirm
      await act(async () => {
        await result.current.handleConfirmTaskDelete();
      });

      // Should only delete task-2
      expect(mockDelete).toHaveBeenCalledTimes(1);
      expect(mockDelete).toHaveBeenCalledWith('task-2');
    });
  });

  describe('batch move', () => {
    it('should move all selected tasks', async () => {
      const selectedTaskIds = new Set(['task-1', 'task-2']);

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      // Open context menu
      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-1');
      });

      // Open move dialog
      await act(async () => {
        await result.current.handleMoveTaskFromMenu();
      });

      // Select destination
      act(() => {
        result.current.handleMoveSelectionChange('sd-1', 'folder-dest');
      });

      // Confirm move
      await act(async () => {
        await result.current.handleConfirmTaskMove();
      });

      // Should move both tasks
      expect(mockMove).toHaveBeenCalledTimes(2);
      expect(mockMove).toHaveBeenCalledWith('task-1', 'folder-dest');
      expect(mockMove).toHaveBeenCalledWith('task-2', 'folder-dest');

      // Should clear selection (called with new empty Set)
      const clearCalls = setSelectedTaskIds.mock.calls.filter(
        (call) => call[0] instanceof Set && (call[0] as Set<string>).size === 0
      );
      expect(clearCalls.length).toBeGreaterThanOrEqual(1);
    });

    it('should move single task when no multiselect', async () => {
      const selectedTaskIds = new Set<string>();

      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      // Open context menu on task-1
      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-1');
      });

      // Open move dialog
      await act(async () => {
        await result.current.handleMoveTaskFromMenu();
      });

      // Select destination
      act(() => {
        result.current.handleMoveSelectionChange('sd-1', 'folder-new');
      });

      // Confirm move
      await act(async () => {
        await result.current.handleConfirmTaskMove();
      });

      // Should only move task-1
      expect(mockMove).toHaveBeenCalledTimes(1);
      expect(mockMove).toHaveBeenCalledWith('task-1', 'folder-new');
    });
  });

  describe('handleCopyTaskSlug', () => {
    it('copies the task slug.short to clipboard', async () => {
      const selectedTaskIds = new Set<string>();
      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      // Open context menu on task-2
      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-2');
      });

      await act(async () => {
        await result.current.handleCopyTaskSlug();
      });

      expect(mockWriteText).toHaveBeenCalledTimes(1);
      expect(mockWriteText).toHaveBeenCalledWith('TST-task-2');
    });

    it('closes the context menu after copying', async () => {
      const selectedTaskIds = new Set<string>();
      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-1');
      });
      expect(result.current.taskContextMenu).not.toBeNull();

      await act(async () => {
        await result.current.handleCopyTaskSlug();
      });

      expect(result.current.taskContextMenu).toBeNull();
    });

    it('does nothing when no context menu is open', async () => {
      const selectedTaskIds = new Set<string>();
      const { result } = renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds,
          setSelectedTaskIds,
        })
      );

      await act(async () => {
        await result.current.handleCopyTaskSlug();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });

  describe('handleCopyTaskLink', () => {
    function setup() {
      return renderHook(() =>
        useTaskContextMenu({
          tasks,
          setError,
          selectedTaskIds: new Set<string>(),
          setSelectedTaskIds,
        })
      );
    }

    it('copies [[T:taskId|title]] to clipboard and closes the menu', async () => {
      const { result } = setup();

      act(() => {
        result.current.handleTaskContextMenu(makeMouseEvent(), 'task-2');
      });
      await act(async () => {
        await result.current.handleCopyTaskLink();
      });

      expect(mockWriteText).toHaveBeenCalledWith('[[T:task-2|Task task-2]]');
      expect(result.current.taskContextMenu).toBeNull();
    });

    it('does nothing when no context menu is open', async () => {
      const { result } = setup();

      await act(async () => {
        await result.current.handleCopyTaskLink();
      });

      expect(mockWriteText).not.toHaveBeenCalled();
    });
  });
});
