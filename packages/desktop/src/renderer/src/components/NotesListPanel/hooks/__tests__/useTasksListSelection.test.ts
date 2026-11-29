/**
 * Tests for useTasksListSelection hook.
 *
 * Mirrors note multiselect behavior: Cmd/Ctrl+Click toggle, Shift+Click range,
 * normal click clears selection, folder change clears selection.
 */

import { renderHook, act } from '@testing-library/react';
import { useTasksListSelection } from '../useTasksListSelection';
import type { TaskCache } from '../../../../types/electron';

// Helper to create mock tasks
function mockTask(id: string, title: string): TaskCache {
  return {
    id,
    title,
    sdId: 'sd-1',
    projectId: 'proj-1',
    projectSlugPrefix: 'tst',
    stateId: 'state-1',
    stateName: 'To Do',
    stateColor: '#ccc',
    priority: 3,
    typeNames: [],
    typeId: null,
    typeIds: [],
    hasUncompletedBlockers: false,
    childCount: 0,
    hasGrandchildren: false,
    hasGreatGrandchildren: false,
    folderId: null,
    parentTaskId: null,
    position: null,
    listPosition: null,
    folderListPosition: null,
    blockerCount: 0,
    discoveredFromCount: 0,
    commentCount: 0,
    assigneeId: null,
    pinned: false,
    deleted: false,
    modified: Date.now(),
    created: Date.now(),
    isTerminal: false,
    contentPreview: '',
    slug: {
      full: `tst-${id}`,
      short: `tst-${id}`,
      uniquePrefix: id,
      rest: '',
    },
  } as TaskCache;
}

describe('useTasksListSelection', () => {
  const tasks = [
    mockTask('task-1', 'Task 1'),
    mockTask('task-2', 'Task 2'),
    mockTask('task-3', 'Task 3'),
    mockTask('task-4', 'Task 4'),
    mockTask('task-5', 'Task 5'),
  ];

  const onTaskSelect = jest.fn();

  beforeEach(() => {
    onTaskSelect.mockClear();
  });

  it('should start with empty selection', () => {
    const { result } = renderHook(() =>
      useTasksListSelection({
        tasks,
        onTaskSelect,
        selectedFolderId: 'folder-1',
      })
    );

    expect(result.current.selectedTaskIds.size).toBe(0);
  });

  describe('Normal click', () => {
    it('should clear selection and call onTaskSelect', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // First Cmd+Click to select a task
      act(() => {
        result.current.handleTaskClick('task-1', 0, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.size).toBe(1);

      // Normal click should clear and call onTaskSelect
      act(() => {
        result.current.handleTaskClick('task-2', 1, {
          metaKey: false,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.size).toBe(0);
      expect(onTaskSelect).toHaveBeenCalledWith('task-2');
    });
  });

  describe('Cmd/Ctrl+Click', () => {
    it('should toggle task selection with Cmd+Click', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Cmd+Click first task
      act(() => {
        result.current.handleTaskClick('task-1', 0, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-1')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(1);

      // Cmd+Click second task - adds to selection
      act(() => {
        result.current.handleTaskClick('task-2', 1, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-1')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-2')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(2);

      // Cmd+Click first task again - removes from selection
      act(() => {
        result.current.handleTaskClick('task-1', 0, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-1')).toBe(false);
      expect(result.current.selectedTaskIds.has('task-2')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(1);
    });

    it('should toggle task selection with Ctrl+Click', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Ctrl+Click
      act(() => {
        result.current.handleTaskClick('task-3', 2, {
          metaKey: false,
          ctrlKey: true,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-3')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(1);
    });
  });

  describe('Shift+Click range selection', () => {
    it('should select range from last clicked to current', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Cmd+Click task at index 1 to set lastSelectedIndex
      act(() => {
        result.current.handleTaskClick('task-2', 1, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.size).toBe(1);

      // Shift+Click task at index 4 - should select range 1..4
      act(() => {
        result.current.handleTaskClick('task-5', 4, {
          metaKey: false,
          ctrlKey: false,
          shiftKey: true,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-2')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-3')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-4')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-5')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(4);
    });

    it('should select range in reverse direction', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Cmd+Click at index 3
      act(() => {
        result.current.handleTaskClick('task-4', 3, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });

      // Shift+Click at index 1 - reverse range
      act(() => {
        result.current.handleTaskClick('task-2', 1, {
          metaKey: false,
          ctrlKey: false,
          shiftKey: true,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.has('task-2')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-3')).toBe(true);
      expect(result.current.selectedTaskIds.has('task-4')).toBe(true);
      expect(result.current.selectedTaskIds.size).toBe(3);
    });

    it('should not range select when no previous index', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Shift+Click with no previous selection - treated as normal click
      act(() => {
        result.current.handleTaskClick('task-3', 2, {
          metaKey: false,
          ctrlKey: false,
          shiftKey: true,
        } as React.MouseEvent);
      });
      // Should fall through to normal click behavior
      expect(result.current.selectedTaskIds.size).toBe(0);
      expect(onTaskSelect).toHaveBeenCalledWith('task-3');
    });
  });

  describe('Folder change clears selection', () => {
    it('should clear selection when selectedFolderId changes', () => {
      let folderId = 'folder-1';
      const { result, rerender } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: folderId,
        })
      );

      // Select some tasks
      act(() => {
        result.current.handleTaskClick('task-1', 0, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      act(() => {
        result.current.handleTaskClick('task-2', 1, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.size).toBe(2);

      // Change folder
      folderId = 'folder-2';
      rerender();
      expect(result.current.selectedTaskIds.size).toBe(0);
    });
  });

  describe('clearSelection', () => {
    it('should clear all selected tasks', () => {
      const { result } = renderHook(() =>
        useTasksListSelection({
          tasks,
          onTaskSelect,
          selectedFolderId: 'folder-1',
        })
      );

      // Select some tasks
      act(() => {
        result.current.handleTaskClick('task-1', 0, {
          metaKey: true,
          ctrlKey: false,
          shiftKey: false,
        } as React.MouseEvent);
      });
      expect(result.current.selectedTaskIds.size).toBe(1);

      // Clear
      act(() => {
        result.current.clearSelection();
      });
      expect(result.current.selectedTaskIds.size).toBe(0);
    });
  });
});
