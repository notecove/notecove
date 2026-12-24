/**
 * Hook for managing task context menu state and handlers.
 * Handles task delete and move operations.
 */

import { useState, useCallback } from 'react';
import { formatTaskLinkSyntax } from '@notecove/shared';
import type { TaskCache } from '../../../types/electron';

interface SimpleFolderGroup {
  sdId: string;
  sdName: string;
  folders: {
    id: string;
    name: string;
    parentId: string | null;
    sdId: string;
    order: number;
    deleted: boolean;
  }[];
}

interface UseTaskContextMenuOptions {
  /** Available tasks */
  tasks: TaskCache[];
  /** Error setter */
  setError: React.Dispatch<React.SetStateAction<string | null>>;
  /** Set of selected task IDs for multi-select batch operations */
  selectedTaskIds: Set<string>;
  /** Setter for selectedTaskIds */
  setSelectedTaskIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /**
   * Called with the first newly-created task ID after a successful duplicate.
   * Used to navigate to the duplicate in the current panel.
   */
  onTaskSelect?: (taskId: string) => void;
}

interface TaskContextMenuState {
  mouseX: number;
  mouseY: number;
  taskId: string;
}

export function useTaskContextMenu({
  tasks,
  setError,
  selectedTaskIds,
  setSelectedTaskIds,
  onTaskSelect,
}: UseTaskContextMenuOptions) {
  // Task context menu state
  const [taskContextMenu, setTaskContextMenu] = useState<TaskContextMenuState | null>(null);

  // Task delete confirmation dialog state
  const [taskDeleteDialogOpen, setTaskDeleteDialogOpen] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<string | null>(null);

  // Task move to project dialog state
  const [taskMoveToProjectDialogOpen, setTaskMoveToProjectDialogOpen] = useState(false);
  const [taskToMoveToProject, setTaskToMoveToProject] = useState<string | null>(null);

  // Task move to folder dialog state
  const [taskMoveDialogOpen, setTaskMoveDialogOpen] = useState(false);
  const [taskToMove, setTaskToMove] = useState<string | null>(null);
  const [selectedDestinationFolder, setSelectedDestinationFolder] = useState<string | null>(null);
  const [selectedDestinationSdId, setSelectedDestinationSdId] = useState<string | null>(null);
  const [availableFolders, setAvailableFolders] = useState<SimpleFolderGroup[]>([]);

  // Handle task context menu open
  const handleTaskContextMenu = useCallback(
    (event: React.MouseEvent, taskId: string) => {
      event.preventDefault();

      // If right-clicking on a task that's not in the multi-select, add it
      if (selectedTaskIds.size > 0 && !selectedTaskIds.has(taskId)) {
        setSelectedTaskIds((prev) => new Set([...prev, taskId]));
      }

      // Clamp position to keep context menu within viewport
      const menuWidth = 220;
      const menuHeight = 350;
      const x = Math.min(event.clientX - 2, window.innerWidth - menuWidth);
      const y = Math.min(event.clientY - 4, window.innerHeight - menuHeight);

      setTaskContextMenu({
        mouseX: Math.max(0, x),
        mouseY: Math.max(0, y),
        taskId,
      });
    },
    [selectedTaskIds, setSelectedTaskIds]
  );

  // Handle task context menu close
  const handleTaskContextMenuClose = useCallback(() => {
    setTaskContextMenu(null);
  }, []);

  // Handle toggle pin from menu (supports batch for multi-select)
  const handleTogglePinFromMenu = useCallback(() => {
    if (!taskContextMenu) return;

    const { taskId } = taskContextMenu;
    handleTaskContextMenuClose();

    const taskIds = selectedTaskIds.size > 0 ? Array.from(selectedTaskIds) : [taskId];

    Promise.all(taskIds.map((id) => window.electronAPI.task.togglePin(id)))
      .then(() => {
        console.log('[useTaskContextMenu] Task pin toggled:', taskIds);
        setSelectedTaskIds(new Set());
      })
      .catch((err: unknown) => {
        console.error('[useTaskContextMenu] Failed to toggle pin:', err);
        setError(err instanceof Error ? err.message : 'Failed to toggle pin');
      });
  }, [taskContextMenu, handleTaskContextMenuClose, setError, selectedTaskIds, setSelectedTaskIds]);

  // Handle duplicate task from menu (supports batch for multi-select)
  const handleDuplicateTaskFromMenu = useCallback(() => {
    if (!taskContextMenu) return;

    const { taskId } = taskContextMenu;
    handleTaskContextMenuClose();

    const taskIds = selectedTaskIds.size > 0 ? Array.from(selectedTaskIds) : [taskId];

    Promise.all(taskIds.map((id) => window.electronAPI.task.duplicate(id)))
      .then((newTasks) => {
        console.log('[useTaskContextMenu] Task(s) duplicated:', taskIds);
        // Navigate to the first duplicated task
        const firstNew = newTasks[0];
        if (firstNew) {
          onTaskSelect?.(firstNew.id);
        }
        setSelectedTaskIds(new Set());
      })
      .catch((err: unknown) => {
        console.error('[useTaskContextMenu] Failed to duplicate task(s):', err);
        setError(err instanceof Error ? err.message : 'Failed to duplicate task(s)');
      });
  }, [
    taskContextMenu,
    handleTaskContextMenuClose,
    selectedTaskIds,
    setSelectedTaskIds,
    onTaskSelect,
    setError,
  ]);

  // Handle delete task from menu
  const handleDeleteTaskFromMenu = useCallback(() => {
    if (taskContextMenu) {
      setTaskToDelete(taskContextMenu.taskId);
      setTaskDeleteDialogOpen(true);
      handleTaskContextMenuClose();
    }
  }, [taskContextMenu, handleTaskContextMenuClose]);

  // Handle confirm task delete (supports batch for multi-select)
  const handleConfirmTaskDelete = useCallback(async () => {
    if (!taskToDelete) return;

    try {
      const tasksToDelete = selectedTaskIds.size > 0 ? Array.from(selectedTaskIds) : [taskToDelete];

      await Promise.all(tasksToDelete.map((id) => window.electronAPI.task.delete(id)));

      setTaskDeleteDialogOpen(false);
      setTaskToDelete(null);

      // Clear multi-select
      setSelectedTaskIds(new Set());
    } catch (err) {
      console.error('[NotesListPanel] Failed to delete task(s):', err);
    }
  }, [taskToDelete, selectedTaskIds, setSelectedTaskIds]);

  // Handle cancel task delete
  const handleCancelTaskDelete = useCallback(() => {
    setTaskDeleteDialogOpen(false);
    setTaskToDelete(null);
  }, []);

  // Handle move task to project from menu
  const handleMoveTaskToProjectFromMenu = useCallback(() => {
    if (!taskContextMenu) return;
    setTaskToMoveToProject(taskContextMenu.taskId);
    setTaskMoveToProjectDialogOpen(true);
    handleTaskContextMenuClose();
  }, [taskContextMenu, handleTaskContextMenuClose]);

  // Handle close move to project dialog
  const handleCloseMoveToProjectDialog = useCallback(() => {
    setTaskMoveToProjectDialogOpen(false);
    setTaskToMoveToProject(null);
  }, []);

  // Handle move task from menu
  const handleMoveTaskFromMenu = useCallback(async () => {
    if (!taskContextMenu) return;

    setTaskToMove(taskContextMenu.taskId);
    setTaskMoveDialogOpen(true);
    handleTaskContextMenuClose();

    // Load available folders
    try {
      const sds = await window.electronAPI.sd.list();
      const foldersGroupedBySd = await Promise.all(
        sds.map(async (sd) => {
          const allFolders = await window.electronAPI.folder.list(sd.id);
          return {
            sdId: sd.id,
            sdName: sd.name,
            folders: allFolders,
          };
        })
      );
      setAvailableFolders(foldersGroupedBySd);
    } catch (err) {
      console.error('Failed to load folders:', err);
      setError(err instanceof Error ? err.message : 'Failed to load folders');
    }
  }, [taskContextMenu, handleTaskContextMenuClose, setError]);

  // Handle confirm task move (supports batch for multi-select)
  const handleConfirmTaskMove = useCallback(async () => {
    if (!taskToMove || selectedDestinationSdId === null) return;

    try {
      const tasksToMove = selectedTaskIds.size > 0 ? Array.from(selectedTaskIds) : [taskToMove];

      // Check cross-SD constraint for all tasks
      for (const id of tasksToMove) {
        const task = tasks.find((t) => t.id === id);
        if (task && task.sdId !== selectedDestinationSdId) {
          setError('Cannot move tasks across storage directories');
          return;
        }
      }

      // Move all tasks to new folder
      await Promise.all(
        tasksToMove.map((id) => window.electronAPI.task.move(id, selectedDestinationFolder))
      );

      setTaskMoveDialogOpen(false);
      setTaskToMove(null);
      setSelectedDestinationFolder(null);
      setSelectedDestinationSdId(null);

      // Clear multi-select
      setSelectedTaskIds(new Set());
    } catch (err) {
      console.error('[NotesListPanel] Failed to move task(s):', err);
      setError(err instanceof Error ? err.message : 'Failed to move task(s)');
    }
  }, [
    taskToMove,
    selectedDestinationFolder,
    selectedDestinationSdId,
    tasks,
    selectedTaskIds,
    setSelectedTaskIds,
    setError,
  ]);

  // Handle confirm task move with direct selection (used by FolderPickerDialog.onConfirm)
  const handleConfirmTaskMoveWithFolder = useCallback(
    async (destSdId: string, destFolderId: string | null) => {
      if (!taskToMove) return;

      try {
        const tasksToMove = selectedTaskIds.size > 0 ? Array.from(selectedTaskIds) : [taskToMove];

        // Check cross-SD constraint for all tasks
        for (const id of tasksToMove) {
          const task = tasks.find((t) => t.id === id);
          if (task && task.sdId !== destSdId) {
            setError('Cannot move tasks across storage directories');
            return;
          }
        }

        await Promise.all(tasksToMove.map((id) => window.electronAPI.task.move(id, destFolderId)));

        setTaskMoveDialogOpen(false);
        setTaskToMove(null);
        setSelectedDestinationFolder(null);
        setSelectedDestinationSdId(null);

        setSelectedTaskIds(new Set());
      } catch (err) {
        console.error('[useTaskContextMenu] Failed to move task(s):', err);
        setError(err instanceof Error ? err.message : 'Failed to move task(s)');
      }
    },
    [taskToMove, tasks, selectedTaskIds, setSelectedTaskIds, setError]
  );

  // Handle cancel task move
  const handleCancelTaskMove = useCallback(() => {
    setTaskMoveDialogOpen(false);
    setTaskToMove(null);
    setSelectedDestinationFolder(null);
    setSelectedDestinationSdId(null);
  }, []);

  // Handle selection change for move dialog
  const handleMoveSelectionChange = useCallback((sdId: string | null, folderId: string | null) => {
    setSelectedDestinationSdId(sdId);
    setSelectedDestinationFolder(folderId);
  }, []);

  // Handle "Open in new window" from context menu
  const handleOpenInNewWindowFromTaskMenu = useCallback(() => {
    if (!taskContextMenu) return;
    const taskIds =
      selectedTaskIds.size > 0 && selectedTaskIds.has(taskContextMenu.taskId)
        ? Array.from(selectedTaskIds)
        : [taskContextMenu.taskId];
    handleTaskContextMenuClose();
    taskIds.forEach((id) => {
      void window.electronAPI.window.openTaskInNewWindow(id);
    });
  }, [taskContextMenu, selectedTaskIds, handleTaskContextMenuClose]);

  // Handle "Open in new tab" from context menu (macOS only)
  const handleOpenInNewTabFromTaskMenu = useCallback(() => {
    if (!taskContextMenu) return;
    const taskIds =
      selectedTaskIds.size > 0 && selectedTaskIds.has(taskContextMenu.taskId)
        ? Array.from(selectedTaskIds)
        : [taskContextMenu.taskId];
    handleTaskContextMenuClose();
    taskIds.forEach((id) => {
      void window.electronAPI.window.openTaskInNewTab(id);
    });
  }, [taskContextMenu, selectedTaskIds, handleTaskContextMenuClose]);

  // Copy task slug (e.g. "NOTE-095") to clipboard
  const handleCopyTaskSlug = useCallback(async () => {
    if (!taskContextMenu) return;
    const task = tasks.find((t) => t.id === taskContextMenu.taskId);
    if (!task) return;
    handleTaskContextMenuClose();
    await navigator.clipboard.writeText(task.slug.short);
  }, [taskContextMenu, tasks, handleTaskContextMenuClose]);

  // Copy task link ([[T:taskId|title]]) to clipboard
  const handleCopyTaskLink = useCallback(async () => {
    if (!taskContextMenu) return;
    const task = tasks.find((t) => t.id === taskContextMenu.taskId);
    if (!task) return;
    handleTaskContextMenuClose();
    await navigator.clipboard.writeText(formatTaskLinkSyntax(task.id, task.title || 'Untitled'));
  }, [taskContextMenu, tasks, handleTaskContextMenuClose]);

  return {
    // Context menu state
    taskContextMenu,
    handleTaskContextMenu,
    handleTaskContextMenuClose,

    // Open in new window / tab
    handleOpenInNewWindowFromTaskMenu,
    handleOpenInNewTabFromTaskMenu,

    // Copy task slug
    handleCopyTaskSlug,
    // Copy task link
    handleCopyTaskLink,

    // Pin toggle
    handleTogglePinFromMenu,

    // Duplicate
    handleDuplicateTaskFromMenu,

    // Delete dialog
    taskDeleteDialogOpen,
    taskToDelete,
    handleDeleteTaskFromMenu,
    handleConfirmTaskDelete,
    handleCancelTaskDelete,

    // Move to project dialog
    taskMoveToProjectDialogOpen,
    taskToMoveToProject,
    handleMoveTaskToProjectFromMenu,
    handleCloseMoveToProjectDialog,

    // Move dialog
    taskMoveDialogOpen,
    taskToMove,
    availableFolders,
    selectedDestinationSdId,
    selectedDestinationFolder,
    handleMoveTaskFromMenu,
    handleConfirmTaskMove,
    handleConfirmTaskMoveWithFolder,
    handleCancelTaskMove,
    handleMoveSelectionChange,
  };
}
