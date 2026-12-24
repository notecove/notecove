/**
 * useFolderContextMenu Hook
 *
 * Handles folder context menu operations:
 * - Context menu show/hide
 * - Rename folder dialog
 * - Delete folder dialog
 * - Move to top level
 */

import { useState, useCallback, type MouseEvent } from 'react';
import { formatFolderLinkSyntax } from '@notecove/shared';
import type { FolderData, StorageDirectory } from '../FolderTreeUtils';

interface RenameDialogState {
  open: boolean;
  folderId: string;
  currentName: string;
  newName: string;
  error: string | null;
}

interface DeleteDialogState {
  open: boolean;
  folderId: string;
  folderName: string;
  sdId: string;
  hasChildren: boolean;
  childCount: number;
  descendantCount: number;
}

interface ContextMenuState {
  anchorEl: HTMLElement;
  folderId: string;
}

interface UseFolderContextMenuOptions {
  folders: FolderData[];
  activeSdId: string | undefined;
  sds: StorageDirectory[];
  onTrashContextMenu: (event: MouseEvent<HTMLElement>, sdId: string) => void | Promise<void>;
}

interface UseFolderContextMenuReturn {
  // Context menu
  contextMenu: ContextMenuState | null;
  handleContextMenu: (event: MouseEvent<HTMLElement>, folderId: string) => void;
  handleCloseContextMenu: () => void;

  // Rename dialog
  renameDialog: RenameDialogState;
  setRenameDialog: React.Dispatch<React.SetStateAction<RenameDialogState>>;
  handleRenameClick: () => void;
  handleRenameConfirm: () => Promise<void>;
  handleRenameCancel: () => void;

  // Delete dialog
  deleteDialog: DeleteDialogState;
  handleDeleteClick: () => Promise<void>;
  handleDeleteConfirm: (mode?: 'simple' | 'cascade' | 'reparent') => Promise<void>;
  handleDeleteCancel: () => void;

  // Move to top level
  handleMoveToTopLevel: () => Promise<void>;

  // Copy folder id
  handleCopyFolderId: () => Promise<void>;
  // Copy folder link ([[F:id|path]])
  handleCopyFolderLink: () => Promise<void>;
}

const initialRenameDialog: RenameDialogState = {
  open: false,
  folderId: '',
  currentName: '',
  newName: '',
  error: null,
};

const initialDeleteDialog: DeleteDialogState = {
  open: false,
  folderId: '',
  folderName: '',
  sdId: '',
  hasChildren: false,
  childCount: 0,
  descendantCount: 0,
};

export function useFolderContextMenu({
  folders,
  activeSdId,
  sds,
  onTrashContextMenu,
}: UseFolderContextMenuOptions): UseFolderContextMenuReturn {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renameDialog, setRenameDialog] = useState<RenameDialogState>(initialRenameDialog);
  const [deleteDialog, setDeleteDialog] = useState<DeleteDialogState>(initialDeleteDialog);

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>, folderId: string): void => {
      event.preventDefault();
      // No context menu for all-notes
      if (folderId === 'all-notes' || folderId.startsWith('all-notes:')) {
        return;
      }
      // Handle Recently Deleted folders specially
      if (folderId === 'recently-deleted' || folderId.startsWith('recently-deleted:')) {
        // Extract sdId from folderId (format: "recently-deleted:sdId" or just "recently-deleted")
        const sdId = folderId.includes(':')
          ? (folderId.split(':')[1] ?? '')
          : (activeSdId ?? sds[0]?.id ?? '');
        if (sdId) {
          void onTrashContextMenu(event, sdId);
        }
        return;
      }
      setContextMenu({
        anchorEl: event.currentTarget,
        folderId,
      });
    },
    [activeSdId, sds, onTrashContextMenu]
  );

  const handleCloseContextMenu = useCallback((): void => {
    setContextMenu(null);
  }, []);

  const handleRenameClick = useCallback((): void => {
    if (!contextMenu) return;
    const folder = folders.find((f) => f.id === contextMenu.folderId);
    if (!folder) return;

    setRenameDialog({
      open: true,
      folderId: folder.id,
      currentName: folder.name,
      newName: folder.name,
      error: null,
    });
    setContextMenu(null);
  }, [contextMenu, folders]);

  const handleRenameConfirm = useCallback(async (): Promise<void> => {
    try {
      // Find the folder to get its SD ID
      const folder = folders.find((f) => f.id === renameDialog.folderId);
      if (!folder) {
        throw new Error('Folder not found');
      }

      await window.electronAPI.folder.rename(
        folder.sdId,
        renameDialog.folderId,
        renameDialog.newName
      );
      setRenameDialog(initialRenameDialog);
      // No explicit refresh needed — folder:updated broadcast triggers FolderPanel's listener
    } catch (err) {
      setRenameDialog((prev) => ({
        ...prev,
        error: err instanceof Error ? err.message : 'Failed to rename folder',
      }));
    }
  }, [folders, renameDialog.folderId, renameDialog.newName]);

  const handleRenameCancel = useCallback((): void => {
    setRenameDialog(initialRenameDialog);
  }, []);

  const handleDeleteClick = useCallback(async (): Promise<void> => {
    if (!contextMenu) return;
    const folder = folders.find((f) => f.id === contextMenu.folderId);
    if (!folder) return;

    // Check if folder has children
    try {
      const childInfo = await window.electronAPI.folder.getChildInfo(folder.sdId, folder.id);
      setDeleteDialog({
        open: true,
        folderId: folder.id,
        folderName: folder.name,
        sdId: folder.sdId,
        hasChildren: childInfo.hasChildren,
        childCount: childInfo.childCount,
        descendantCount: childInfo.descendantCount,
      });
    } catch (err) {
      console.error('Failed to get folder child info:', err);
      // Fallback to simple delete dialog without child info
      setDeleteDialog({
        open: true,
        folderId: folder.id,
        folderName: folder.name,
        sdId: folder.sdId,
        hasChildren: false,
        childCount: 0,
        descendantCount: 0,
      });
    }
    setContextMenu(null);
  }, [contextMenu, folders]);

  const handleDeleteConfirm = useCallback(
    async (mode: 'simple' | 'cascade' | 'reparent' = 'simple'): Promise<void> => {
      try {
        await window.electronAPI.folder.delete(deleteDialog.sdId, deleteDialog.folderId, mode);
        setDeleteDialog(initialDeleteDialog);
        // No explicit refresh needed — folder:updated broadcast triggers FolderPanel's listener
      } catch (err) {
        console.error('Failed to delete folder:', err);
        setDeleteDialog(initialDeleteDialog);
      }
    },
    [deleteDialog.sdId, deleteDialog.folderId]
  );

  const handleDeleteCancel = useCallback((): void => {
    setDeleteDialog(initialDeleteDialog);
  }, []);

  const handleMoveToTopLevel = useCallback(async (): Promise<void> => {
    if (!contextMenu) return;
    try {
      // Find the folder to get its SD ID
      const folder = folders.find((f) => f.id === contextMenu.folderId);
      if (!folder) {
        throw new Error('Folder not found');
      }

      await window.electronAPI.folder.move(folder.sdId, contextMenu.folderId, null);
      setContextMenu(null);
      // No explicit refresh needed — folder:updated broadcast triggers FolderPanel's listener
    } catch (err) {
      console.error('Failed to move folder:', err);
      setContextMenu(null);
    }
  }, [contextMenu, folders]);

  // Copy folder id to clipboard
  const handleCopyFolderId = useCallback(async (): Promise<void> => {
    if (!contextMenu) return;
    const { folderId } = contextMenu;
    handleCloseContextMenu();
    await navigator.clipboard.writeText(folderId);
  }, [contextMenu, handleCloseContextMenu]);

  // Copy folder link ([[F:id|SD / Parent / Folder]]) to clipboard
  const handleCopyFolderLink = useCallback(async (): Promise<void> => {
    if (!contextMenu) return;
    const { folderId } = contextMenu;
    handleCloseContextMenu();
    const folder = await window.electronAPI.link.getFolderById(folderId);
    if (!folder) return;
    await navigator.clipboard.writeText(formatFolderLinkSyntax(folder.id, folder.path));
  }, [contextMenu, handleCloseContextMenu]);

  return {
    // Context menu
    contextMenu,
    handleContextMenu,
    handleCloseContextMenu,

    // Rename dialog
    renameDialog,
    setRenameDialog,
    handleRenameClick,
    handleRenameConfirm,
    handleRenameCancel,

    // Delete dialog
    deleteDialog,
    handleDeleteClick,
    handleDeleteConfirm,
    handleDeleteCancel,

    // Move to top level
    handleMoveToTopLevel,

    // Copy folder id
    handleCopyFolderId,
    handleCopyFolderLink,
  };
}
