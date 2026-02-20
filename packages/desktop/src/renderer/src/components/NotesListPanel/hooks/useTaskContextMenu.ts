/**
 * Hook for managing task context menu state and handlers.
 * Handles task delete and move operations.
 */

import { useState, useCallback } from 'react';
import type { TaskCache } from '../../../types/electron';

interface SimpleFolderGroup {
  sdId: string;
  sdName: string;
  folders: {
    id: string;
    name: string;
    parentId: string | null;
  }[];
}

interface UseTaskContextMenuOptions {
  /** Available tasks */
  tasks: TaskCache[];
  /** Error setter */
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

interface TaskContextMenuState {
  mouseX: number;
  mouseY: number;
  taskId: string;
}

export function useTaskContextMenu({ tasks, setError }: UseTaskContextMenuOptions) {
  // Task context menu state
  const [taskContextMenu, setTaskContextMenu] = useState<TaskContextMenuState | null>(null);

  // Task delete confirmation dialog state
  const [taskDeleteDialogOpen, setTaskDeleteDialogOpen] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<string | null>(null);

  // Task move to folder dialog state
  const [taskMoveDialogOpen, setTaskMoveDialogOpen] = useState(false);
  const [taskToMove, setTaskToMove] = useState<string | null>(null);
  const [selectedDestinationFolder, setSelectedDestinationFolder] = useState<string | null>(null);
  const [selectedDestinationSdId, setSelectedDestinationSdId] = useState<string | null>(null);
  const [availableFolders, setAvailableFolders] = useState<SimpleFolderGroup[]>([]);

  // Handle task context menu open
  const handleTaskContextMenu = useCallback((event: React.MouseEvent, taskId: string) => {
    event.preventDefault();
    setTaskContextMenu({
      mouseX: event.clientX - 2,
      mouseY: event.clientY - 4,
      taskId,
    });
  }, []);

  // Handle task context menu close
  const handleTaskContextMenuClose = useCallback(() => {
    setTaskContextMenu(null);
  }, []);

  // Handle toggle pin from menu
  const handleTogglePinFromMenu = useCallback(() => {
    if (!taskContextMenu) return;

    const { taskId } = taskContextMenu;
    handleTaskContextMenuClose();

    window.electronAPI.task
      .togglePin(taskId)
      .then(() => {
        console.log('[useTaskContextMenu] Task pin toggled:', taskId);
      })
      .catch((err: unknown) => {
        console.error('[useTaskContextMenu] Failed to toggle pin:', err);
        setError(err instanceof Error ? err.message : 'Failed to toggle pin');
      });
  }, [taskContextMenu, handleTaskContextMenuClose, setError]);

  // Handle delete task from menu
  const handleDeleteTaskFromMenu = useCallback(() => {
    if (taskContextMenu) {
      setTaskToDelete(taskContextMenu.taskId);
      setTaskDeleteDialogOpen(true);
      handleTaskContextMenuClose();
    }
  }, [taskContextMenu, handleTaskContextMenuClose]);

  // Handle confirm task delete
  const handleConfirmTaskDelete = useCallback(async () => {
    if (!taskToDelete) return;

    try {
      await window.electronAPI.task.delete(taskToDelete);
      setTaskDeleteDialogOpen(false);
      setTaskToDelete(null);
    } catch (err) {
      console.error('[NotesListPanel] Failed to delete task:', err);
    }
  }, [taskToDelete]);

  // Handle cancel task delete
  const handleCancelTaskDelete = useCallback(() => {
    setTaskDeleteDialogOpen(false);
    setTaskToDelete(null);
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

  // Handle confirm task move
  const handleConfirmTaskMove = useCallback(async () => {
    if (!taskToMove || selectedDestinationSdId === null) return;

    try {
      const task = tasks.find((t) => t.id === taskToMove);
      if (!task) {
        throw new Error('Task not found');
      }

      // Tasks don't support cross-SD moves yet, only folder moves within same SD
      if (task.sdId !== selectedDestinationSdId) {
        setError('Cannot move tasks across storage directories');
        return;
      }

      // Move task to new folder
      await window.electronAPI.task.move(taskToMove, selectedDestinationFolder);

      setTaskMoveDialogOpen(false);
      setTaskToMove(null);
      setSelectedDestinationFolder(null);
      setSelectedDestinationSdId(null);
    } catch (err) {
      console.error('[NotesListPanel] Failed to move task:', err);
      setError(err instanceof Error ? err.message : 'Failed to move task');
    }
  }, [taskToMove, selectedDestinationFolder, selectedDestinationSdId, tasks, setError]);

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

  return {
    // Context menu state
    taskContextMenu,
    handleTaskContextMenu,
    handleTaskContextMenuClose,

    // Pin toggle
    handleTogglePinFromMenu,

    // Delete dialog
    taskDeleteDialogOpen,
    taskToDelete,
    handleDeleteTaskFromMenu,
    handleConfirmTaskDelete,
    handleCancelTaskDelete,

    // Move dialog
    taskMoveDialogOpen,
    taskToMove,
    availableFolders,
    selectedDestinationSdId,
    selectedDestinationFolder,
    handleMoveTaskFromMenu,
    handleConfirmTaskMove,
    handleCancelTaskMove,
    handleMoveSelectionChange,
  };
}
