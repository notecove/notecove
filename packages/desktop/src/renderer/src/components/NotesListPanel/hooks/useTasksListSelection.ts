/**
 * Hook for managing multi-select behavior in the tasks list.
 * Handles Cmd/Ctrl+Click (toggle), Shift+Click (range), and normal click selection.
 *
 * Mirrors useNotesListSelection but for tasks.
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import type { TaskCache } from '../../../types/electron';

interface UseTasksListSelectionOptions {
  /** The full list of tasks for range selection */
  tasks: TaskCache[];
  /** Callback when a single task is selected (normal click) */
  onTaskSelect: (taskId: string) => void;
  /** Selected folder ID - selection clears when this changes */
  selectedFolderId: string | null;
}

interface UseTasksListSelectionReturn {
  /** Set of selected task IDs for multi-select */
  selectedTaskIds: Set<string>;
  /** Direct setter for selectedTaskIds (used by other handlers) */
  setSelectedTaskIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Ref to track last selected index for shift-click range selection */
  lastSelectedIndexRef: React.MutableRefObject<number>;
  /** Handle click on a task item with modifier key support */
  handleTaskClick: (taskId: string, index: number, event: React.MouseEvent) => void;
  /** Clear multi-select and reset lastSelectedIndex */
  clearSelection: () => void;
}

export function useTasksListSelection({
  tasks,
  onTaskSelect,
  selectedFolderId,
}: UseTasksListSelectionOptions): UseTasksListSelectionReturn {
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const lastSelectedIndexRef = useRef<number>(-1);

  // Clear multi-select when folder changes
  useEffect(() => {
    setSelectedTaskIds(new Set());
    lastSelectedIndexRef.current = -1;
  }, [selectedFolderId]);

  // Handle multi-select click
  const handleTaskClick = useCallback(
    (taskId: string, index: number, event: React.MouseEvent) => {
      const isCmdOrCtrl = event.metaKey || event.ctrlKey;
      const isShift = event.shiftKey;

      if (isCmdOrCtrl) {
        // Cmd/Ctrl+Click: Toggle individual task selection
        setSelectedTaskIds((prev) => {
          const newSet = new Set(prev);
          if (newSet.has(taskId)) {
            newSet.delete(taskId);
          } else {
            newSet.add(taskId);
          }
          return newSet;
        });
        lastSelectedIndexRef.current = index;
      } else if (isShift && lastSelectedIndexRef.current !== -1) {
        // Shift+Click: Select range
        const start = Math.min(lastSelectedIndexRef.current, index);
        const end = Math.max(lastSelectedIndexRef.current, index);
        const rangeIds = tasks.slice(start, end + 1).map((task) => task.id);
        setSelectedTaskIds((prev) => {
          const newSet = new Set(prev);
          rangeIds.forEach((id) => newSet.add(id));
          return newSet;
        });
      } else {
        // Normal click: Clear multi-select and select single task for editing
        setSelectedTaskIds(new Set());
        onTaskSelect(taskId);
        lastSelectedIndexRef.current = index;
      }
    },
    [tasks, onTaskSelect]
  );

  // Convenience function to clear selection
  const clearSelection = useCallback(() => {
    setSelectedTaskIds(new Set());
    lastSelectedIndexRef.current = -1;
  }, []);

  return {
    selectedTaskIds,
    setSelectedTaskIds,
    lastSelectedIndexRef,
    handleTaskClick,
    clearSelection,
  };
}
