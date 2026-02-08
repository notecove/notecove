/**
 * useTrashContextMenu Hook
 *
 * Handles trash context menu operations:
 * - Context menu show/hide
 * - Empty trash dialog
 * - Trash item counts
 */

import { useState, useCallback, type MouseEvent } from 'react';

interface TrashContextMenuState {
  anchorEl: HTMLElement;
  sdId: string;
}

interface EmptyTrashDialogState {
  open: boolean;
  sdId: string;
  noteCount: number;
  taskCount: number;
}

interface UseTrashContextMenuReturn {
  // Context menu
  trashContextMenu: TrashContextMenuState | null;
  handleTrashContextMenu: (event: MouseEvent<HTMLElement>, sdId: string) => Promise<void>;
  handleCloseTrashContextMenu: () => void;

  // Trash counts
  trashNoteCount: number;
  trashTaskCount: number;

  // Empty trash dialog
  emptyTrashDialog: EmptyTrashDialogState;
  handleEmptyTrashClick: () => void;
  handleEmptyTrashConfirm: () => Promise<void>;
  handleEmptyTrashCancel: () => void;
}

const initialEmptyTrashDialog: EmptyTrashDialogState = {
  open: false,
  sdId: '',
  noteCount: 0,
  taskCount: 0,
};

export function useTrashContextMenu(): UseTrashContextMenuReturn {
  const [trashContextMenu, setTrashContextMenu] = useState<TrashContextMenuState | null>(null);
  const [trashNoteCount, setTrashNoteCount] = useState<number>(0);
  const [trashTaskCount, setTrashTaskCount] = useState<number>(0);
  const [emptyTrashDialog, setEmptyTrashDialog] =
    useState<EmptyTrashDialogState>(initialEmptyTrashDialog);

  const handleTrashContextMenu = useCallback(
    async (event: MouseEvent<HTMLElement>, sdId: string): Promise<void> => {
      // Capture anchor element immediately before any async operations
      const anchorEl = event.currentTarget;

      // Show menu immediately with loading state (count 0)
      setTrashNoteCount(0);
      setTrashTaskCount(0);
      setTrashContextMenu({
        anchorEl,
        sdId,
      });

      // Fetch the current trash counts and update
      try {
        const noteCount = await window.electronAPI.note.getDeletedNoteCount(sdId);
        setTrashNoteCount(noteCount);
      } catch (err) {
        console.error('Failed to get deleted note count:', err);
        setTrashNoteCount(0);
      }

      try {
        const taskCount = await window.electronAPI.task.getDeletedTaskCount(sdId);
        setTrashTaskCount(taskCount);
      } catch (err) {
        console.error('Failed to get deleted task count:', err);
        setTrashTaskCount(0);
      }
    },
    []
  );

  const handleCloseTrashContextMenu = useCallback((): void => {
    setTrashContextMenu(null);
  }, []);

  const handleEmptyTrashClick = useCallback((): void => {
    if (!trashContextMenu) return;
    setEmptyTrashDialog({
      open: true,
      sdId: trashContextMenu.sdId,
      noteCount: trashNoteCount,
      taskCount: trashTaskCount,
    });
    setTrashContextMenu(null);
  }, [trashContextMenu, trashNoteCount, trashTaskCount]);

  const handleEmptyTrashConfirm = useCallback(async (): Promise<void> => {
    try {
      // Empty both notes and tasks
      await Promise.all([
        window.electronAPI.note.emptyTrash(emptyTrashDialog.sdId),
        window.electronAPI.task.emptyTrash(emptyTrashDialog.sdId),
      ]);
      setEmptyTrashDialog(initialEmptyTrashDialog);
      // The lists will update via note:permanentDeleted and task:permanentDeleted events
    } catch (err) {
      console.error('Failed to empty trash:', err);
      setEmptyTrashDialog(initialEmptyTrashDialog);
    }
  }, [emptyTrashDialog.sdId]);

  const handleEmptyTrashCancel = useCallback((): void => {
    setEmptyTrashDialog(initialEmptyTrashDialog);
  }, []);

  return {
    // Context menu
    trashContextMenu,
    handleTrashContextMenu,
    handleCloseTrashContextMenu,

    // Trash counts
    trashNoteCount,
    trashTaskCount,

    // Empty trash dialog
    emptyTrashDialog,
    handleEmptyTrashClick,
    handleEmptyTrashConfirm,
    handleEmptyTrashCancel,
  };
}
