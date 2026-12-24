/**
 * Hook for managing note context menu state and handlers.
 * Handles context menu display, delete, duplicate, move, pin, restore, and export operations.
 */

import { useState, useCallback, useRef } from 'react';
import { formatNoteIdLinkSyntax } from '@notecove/shared';
import type { Note } from '../NotesListPanelUtils';

interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
  sdId: string;
  order: number;
  deleted: boolean;
}

interface FolderGroup {
  sdId: string;
  sdName: string;
  folders: FolderInfo[];
}

interface UseNoteContextMenuOptions {
  notes: Note[];
  selectedNoteIds: Set<string>;
  selectedNoteId: string | null;
  activeSdId: string | undefined;
  selectedFolderId: string | null;
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  onNoteSelect: (noteId: string | null) => void;
  fetchNotes: (folderId: string | null) => Promise<void>;
  setError: React.Dispatch<React.SetStateAction<string | null>>;
}

interface ContextMenuState {
  mouseX: number;
  mouseY: number;
  noteId: string;
}

export function useNoteContextMenu({
  notes,
  selectedNoteIds,
  selectedNoteId,
  activeSdId,
  selectedFolderId,
  setSelectedNoteIds,
  onNoteSelect,
  fetchNotes,
  setError,
}: UseNoteContextMenuOptions) {
  // Context menu state
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  // Ref to always read the latest selectedNoteIds without recreating handleContextMenu.
  // DraggableNoteItem is memoized and may skip re-renders (e.g. when only a different
  // note's isMultiSelected changes), leaving onContextMenuRef.current pointing to a
  // stale closure. By reading selectedNoteIds through a ref, handleContextMenu can be
  // stable and the stale closure still sees the current selection state.
  const selectedNoteIdsRef = useRef(selectedNoteIds);
  selectedNoteIdsRef.current = selectedNoteIds;

  // Delete confirmation dialog state
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [noteToDelete, setNoteToDelete] = useState<string | null>(null);

  // Permanent delete confirmation dialog state
  const [permanentDeleteDialogOpen, setPermanentDeleteDialogOpen] = useState(false);
  const [noteToPermanentDelete, setNoteToPermanentDelete] = useState<string | null>(null);

  // Move to folder dialog state
  const [moveDialogOpen, setMoveDialogOpen] = useState(false);
  const [noteToMove, setNoteToMove] = useState<string | null>(null);
  const [moveFolders, setMoveFolders] = useState<FolderGroup[]>([]);
  const [movePreSelectedSdId, setMovePreSelectedSdId] = useState<string>('');
  const [movePreSelectedFolderId, setMovePreSelectedFolderId] = useState<string | null>(null);

  // Cross-SD move confirmation dialog state
  const [crossSDConfirmOpen, setCrossSDConfirmOpen] = useState(false);
  const [crossSDMoveTarget, setCrossSDMoveTarget] = useState<{
    sdId: string;
    folderId: string | null;
  } | null>(null);

  // Duplicate to folder dialog state
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [noteToDuplicate, setNoteToDuplicate] = useState<string | null>(null);
  const [duplicateFolders, setDuplicateFolders] = useState<FolderGroup[]>([]);
  const [duplicatePreSelectedSdId, setDuplicatePreSelectedSdId] = useState<string>('');
  const [duplicatePreSelectedFolderId, setDuplicatePreSelectedFolderId] = useState<string | null>(
    null
  );

  // Handle context menu open
  const handleContextMenu = useCallback(
    (event: React.MouseEvent, noteId: string) => {
      event.preventDefault();

      // Read selectedNoteIds via ref so this callback stays stable even when the
      // selection changes (DraggableNoteItem may not re-render for unselected items,
      // leaving onContextMenuRef pointing to a stale closure).
      const currentSelectedNoteIds = selectedNoteIdsRef.current;

      // If right-clicking on a note that's not in the multi-select, add it
      if (currentSelectedNoteIds.size > 0 && !currentSelectedNoteIds.has(noteId)) {
        setSelectedNoteIds((prev) => new Set([...prev, noteId]));
      }

      // Clamp position to keep context menu within viewport
      const menuWidth = 220;
      const menuHeight = 300;
      const x = Math.min(event.clientX - 2, window.innerWidth - menuWidth);
      const y = Math.min(event.clientY - 4, window.innerHeight - menuHeight);

      setContextMenu({
        mouseX: Math.max(0, x),
        mouseY: Math.max(0, y),
        noteId,
      });
    },
    [setSelectedNoteIds]
  );

  // Handle context menu close
  const handleContextMenuClose = useCallback(() => {
    setContextMenu(null);
  }, []);

  // Handle "Delete" from context menu
  const handleDeleteFromMenu = useCallback(() => {
    if (contextMenu) {
      setNoteToDelete(contextMenu.noteId);
      setDeleteDialogOpen(true);
      handleContextMenuClose();
    }
  }, [contextMenu, handleContextMenuClose]);

  // Handle delete confirmation
  const handleConfirmDelete = useCallback(async () => {
    if (!noteToDelete) return;

    try {
      // If multi-select is active, delete all selected notes
      const notesToDelete = selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : [noteToDelete];

      // Clear selection BEFORE the delete so App.tsx can auto-select when the event fires
      if (selectedNoteId && notesToDelete.includes(selectedNoteId)) {
        onNoteSelect('');
      }

      // Delete all notes
      await Promise.all(notesToDelete.map((id) => window.electronAPI.note.delete(id)));

      // Close dialog
      setDeleteDialogOpen(false);
      setNoteToDelete(null);

      // Clear multi-select
      setSelectedNoteIds(new Set());
    } catch (err) {
      console.error('Failed to delete note:', err);
      setError(err instanceof Error ? err.message : 'Failed to delete note');
    }
  }, [noteToDelete, selectedNoteId, selectedNoteIds, onNoteSelect, setSelectedNoteIds, setError]);

  // Handle delete cancellation
  const handleCancelDelete = useCallback(() => {
    setDeleteDialogOpen(false);
    setNoteToDelete(null);
  }, []);

  // Handle restore from menu
  const handleRestoreFromMenu = useCallback(() => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    handleContextMenuClose();

    window.electronAPI.note
      .restore(noteId)
      .then(() => {
        console.log('[NotesListPanel] Note restored:', noteId);
        if (selectedNoteId === noteId) {
          onNoteSelect('');
        }
      })
      .catch((err) => {
        console.error('Failed to restore note:', err);
        setError(err instanceof Error ? err.message : 'Failed to restore note');
      });
  }, [contextMenu, handleContextMenuClose, selectedNoteId, onNoteSelect, setError]);

  // Handle permanent delete from menu
  const handlePermanentDeleteFromMenu = useCallback(() => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    setNoteToPermanentDelete(noteId);
    setPermanentDeleteDialogOpen(true);
    handleContextMenuClose();
  }, [contextMenu, handleContextMenuClose]);

  // Handle cancel permanent delete
  const handleCancelPermanentDelete = useCallback(() => {
    setPermanentDeleteDialogOpen(false);
    setNoteToPermanentDelete(null);
  }, []);

  // Handle confirm permanent delete
  const handleConfirmPermanentDelete = useCallback(async () => {
    if (!noteToPermanentDelete) return;

    try {
      const notesToDelete =
        selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : [noteToPermanentDelete];

      if (selectedNoteId && notesToDelete.includes(selectedNoteId)) {
        onNoteSelect('');
      }

      await Promise.all(notesToDelete.map((id) => window.electronAPI.note.permanentDelete(id)));
      console.log('[NotesListPanel] Notes permanently deleted:', notesToDelete);

      setSelectedNoteIds(new Set());

      if (selectedFolderId !== null) {
        await fetchNotes(selectedFolderId);
      }
    } catch (err) {
      console.error('Failed to permanently delete note:', err);
      setError(err instanceof Error ? err.message : 'Failed to permanently delete note');
    } finally {
      handleCancelPermanentDelete();
    }
  }, [
    noteToPermanentDelete,
    selectedNoteIds,
    handleCancelPermanentDelete,
    selectedNoteId,
    onNoteSelect,
    setSelectedNoteIds,
    selectedFolderId,
    fetchNotes,
    setError,
  ]);

  // Handle toggle pin from menu
  const handleTogglePinFromMenu = useCallback(() => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    handleContextMenuClose();

    window.electronAPI.note
      .togglePin(noteId)
      .then(() => {
        console.log('[NotesListPanel] Note pin toggled:', noteId);
      })
      .catch((err) => {
        console.error('Failed to toggle pin:', err);
        setError(err instanceof Error ? err.message : 'Failed to toggle pin');
      });
  }, [contextMenu, handleContextMenuClose, setError]);

  // Handle "Duplicate" from context menu
  const handleDuplicateFromMenu = useCallback(() => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    handleContextMenuClose();

    window.electronAPI.note
      .duplicate(noteId)
      .then((newNoteId) => {
        console.log('[NotesListPanel] Note duplicated:', noteId, '-> New ID:', newNoteId);
        onNoteSelect(newNoteId);
        if (selectedFolderId !== null) {
          void fetchNotes(selectedFolderId);
        }
      })
      .catch((err) => {
        console.error('Failed to duplicate note:', err);
        setError(err instanceof Error ? err.message : 'Failed to duplicate note');
      });
  }, [contextMenu, handleContextMenuClose, onNoteSelect, selectedFolderId, fetchNotes, setError]);

  // Handle "Duplicate to..." from context menu
  const handleDuplicateToFromMenu = useCallback(async () => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    handleContextMenuClose();

    try {
      const allFolders = await window.electronAPI.folder.listAll();
      const filtered = allFolders.map((sd) => ({
        ...sd,
        folders: sd.folders.filter((f: FolderInfo) => !f.deleted),
      }));
      setDuplicateFolders(filtered);
      setNoteToDuplicate(noteId);

      const note = notes.find((n) => n.id === noteId);
      setDuplicatePreSelectedSdId(note?.sdId ?? activeSdId ?? '');
      setDuplicatePreSelectedFolderId(note?.folderId ?? null);
      setDuplicateDialogOpen(true);
    } catch (err) {
      console.error('Failed to load folders for duplicate:', err);
      setError(err instanceof Error ? err.message : 'Failed to load folders');
    }
  }, [contextMenu, handleContextMenuClose, activeSdId, notes, setError]);

  // Handle duplicate-to confirmation
  const handleConfirmDuplicate = useCallback(
    async (sdId: string, folderId: string | null) => {
      if (!noteToDuplicate) return;

      try {
        const newNoteId = await window.electronAPI.note.duplicate(noteToDuplicate, sdId, folderId);
        console.log(
          '[NotesListPanel] Note duplicated to:',
          noteToDuplicate,
          '->',
          newNoteId,
          'in SD',
          sdId,
          'folder',
          folderId
        );

        if (sdId === activeSdId) {
          onNoteSelect(newNoteId);
          if (selectedFolderId !== null) {
            void fetchNotes(selectedFolderId);
          }
        }

        setDuplicateDialogOpen(false);
        setNoteToDuplicate(null);
      } catch (err) {
        console.error('Failed to duplicate note:', err);
        setError(err instanceof Error ? err.message : 'Failed to duplicate note');
      }
    },
    [noteToDuplicate, activeSdId, onNoteSelect, selectedFolderId, fetchNotes, setError]
  );

  // Handle duplicate dialog close
  const handleCancelDuplicate = useCallback(() => {
    setDuplicateDialogOpen(false);
    setNoteToDuplicate(null);
  }, []);

  // Handle "Move to..." from context menu — loads all SDs for cross-SD support
  const handleMoveToFromMenu = useCallback(async () => {
    if (!contextMenu) return;

    const { noteId } = contextMenu;
    handleContextMenuClose();

    const note = notes.find((n) => n.id === noteId);
    const noteSdId = note?.sdId ?? activeSdId ?? '';

    try {
      const allFolders = await window.electronAPI.folder.listAll();
      const filtered = allFolders.map((sd) => ({
        ...sd,
        folders: sd.folders.filter((f: FolderInfo) => !f.deleted),
      }));
      setMoveFolders(filtered);
      setNoteToMove(noteId);
      setMovePreSelectedSdId(noteSdId);
      setMovePreSelectedFolderId(note?.folderId ?? null);
      setMoveDialogOpen(true);
    } catch (err) {
      console.error('Failed to load folders:', err);
      setError(err instanceof Error ? err.message : 'Failed to load folders');
    }
  }, [contextMenu, handleContextMenuClose, activeSdId, notes, setError]);

  // Handle move confirmation — detects cross-SD and prompts for confirmation
  const handleConfirmMove = useCallback(
    async (sdId: string, folderId: string | null) => {
      if (!noteToMove) return;

      const note = notes.find((n) => n.id === noteToMove);
      const noteSdId = note?.sdId ?? movePreSelectedSdId;
      const isCrossSD = sdId !== noteSdId;

      if (isCrossSD) {
        // Show cross-SD confirmation dialog before proceeding
        setMoveDialogOpen(false);
        setCrossSDMoveTarget({ sdId, folderId });
        setCrossSDConfirmOpen(true);
        return;
      }

      try {
        const notesToMove = selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : [noteToMove];
        await Promise.all(notesToMove.map((id) => window.electronAPI.note.move(id, folderId)));
        console.log('[NotesListPanel] Notes moved:', notesToMove, 'to', folderId);
        setMoveDialogOpen(false);
        setNoteToMove(null);
        setSelectedNoteIds(new Set());
      } catch (err) {
        console.error('Failed to move note:', err);
        setError(err instanceof Error ? err.message : 'Failed to move note');
      }
    },
    [noteToMove, notes, movePreSelectedSdId, selectedNoteIds, setSelectedNoteIds, setError]
  );

  // Execute confirmed cross-SD move
  const handleConfirmCrossSDMove = useCallback(async () => {
    if (!noteToMove || !crossSDMoveTarget) return;

    const { sdId: targetSdId, folderId } = crossSDMoveTarget;

    try {
      const notesToMove = selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : [noteToMove];
      await Promise.all(
        notesToMove.map((id) => window.electronAPI.note.move(id, folderId, targetSdId))
      );
      console.log(
        '[NotesListPanel] Notes cross-SD moved:',
        notesToMove,
        'to SD',
        targetSdId,
        'folder',
        folderId
      );
      setCrossSDConfirmOpen(false);
      setCrossSDMoveTarget(null);
      setNoteToMove(null);
      setSelectedNoteIds(new Set());
    } catch (err) {
      console.error('Failed to cross-SD move note:', err);
      setError(err instanceof Error ? err.message : 'Failed to move note');
      setCrossSDConfirmOpen(false);
    }
  }, [noteToMove, crossSDMoveTarget, selectedNoteIds, setSelectedNoteIds, setError]);

  const handleCancelCrossSDMove = useCallback(() => {
    setCrossSDConfirmOpen(false);
    setCrossSDMoveTarget(null);
    // Re-open the folder picker so user can choose a different destination
    setMoveDialogOpen(true);
  }, []);

  // Handle move dialog close
  const handleCancelMove = useCallback(() => {
    setMoveDialogOpen(false);
    setNoteToMove(null);
    setSelectedNoteIds(new Set());
  }, [setSelectedNoteIds]);

  // Handle "Open in new window" from context menu
  const handleOpenInNewWindowFromMenu = useCallback(() => {
    if (!contextMenu) return;
    const noteIds =
      selectedNoteIds.size > 0 && selectedNoteIds.has(contextMenu.noteId)
        ? Array.from(selectedNoteIds)
        : [contextMenu.noteId];
    handleContextMenuClose();
    noteIds.forEach((id) => {
      void window.electronAPI.window.openNoteInNewWindow(id);
    });
  }, [contextMenu, selectedNoteIds, handleContextMenuClose]);

  // Handle "Open in new tab" from context menu (macOS only)
  const handleOpenInNewTabFromMenu = useCallback(() => {
    if (!contextMenu) return;
    const noteIds =
      selectedNoteIds.size > 0 && selectedNoteIds.has(contextMenu.noteId)
        ? Array.from(selectedNoteIds)
        : [contextMenu.noteId];
    handleContextMenuClose();
    noteIds.forEach((id) => {
      void window.electronAPI.window.openNoteInNewTab(id);
    });
  }, [contextMenu, selectedNoteIds, handleContextMenuClose]);

  // Copy note id to clipboard
  const handleCopyNoteId = useCallback(async () => {
    if (!contextMenu) return;
    const { noteId } = contextMenu;
    handleContextMenuClose();
    await navigator.clipboard.writeText(noteId);
  }, [contextMenu, handleContextMenuClose]);

  // Copy note link to clipboard. Uses the bare [[noteId|title]] form (not the [[N:..]] alias).
  const handleCopyNoteLink = useCallback(async () => {
    if (!contextMenu) return;
    const { noteId } = contextMenu;
    const title = notes.find((n) => n.id === noteId)?.title || 'Untitled';
    handleContextMenuClose();
    await navigator.clipboard.writeText(formatNoteIdLinkSyntax(noteId, title));
  }, [contextMenu, notes, handleContextMenuClose]);

  return {
    // Context menu state
    contextMenu,
    handleContextMenu,
    handleContextMenuClose,

    // Delete dialog
    deleteDialogOpen,
    handleDeleteFromMenu,
    handleConfirmDelete,
    handleCancelDelete,

    // Permanent delete dialog
    permanentDeleteDialogOpen,
    handlePermanentDeleteFromMenu,
    handleConfirmPermanentDelete,
    handleCancelPermanentDelete,

    // Restore
    handleRestoreFromMenu,

    // Pin
    handleTogglePinFromMenu,

    // Duplicate
    handleDuplicateFromMenu,

    // Duplicate to folder dialog
    duplicateDialogOpen,
    duplicateFolders,
    duplicatePreSelectedSdId,
    duplicatePreSelectedFolderId,
    handleDuplicateToFromMenu,
    handleConfirmDuplicate,
    handleCancelDuplicate,

    // Move to folder dialog
    moveDialogOpen,
    moveFolders,
    movePreSelectedSdId,
    movePreSelectedFolderId,
    handleMoveToFromMenu,
    handleConfirmMove,
    handleCancelMove,

    // Cross-SD move confirmation dialog
    crossSDConfirmOpen,
    crossSDMoveTarget,
    handleConfirmCrossSDMove,
    handleCancelCrossSDMove,

    // Open in new window / tab
    handleOpenInNewWindowFromMenu,
    handleOpenInNewTabFromMenu,

    // Copy note id
    handleCopyNoteId,
    handleCopyNoteLink,
  };
}
