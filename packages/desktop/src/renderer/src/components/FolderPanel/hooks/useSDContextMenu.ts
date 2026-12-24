/**
 * useSDContextMenu Hook
 *
 * Handles Storage Directory context menu operations:
 * - Context menu show/hide
 * - Rename SD dialog
 * - Error snackbar
 */

import { useState, useCallback, useEffect, type MouseEvent } from 'react';

interface SDContextMenuState {
  anchorEl: HTMLElement;
  sdId: string;
  sdName: string;
}

interface SDRenameDialogState {
  open: boolean;
  sdId: string;
  currentName: string;
  newName: string;
}

interface SDRenameSnackbarState {
  open: boolean;
  message: string;
}

interface UseSDContextMenuOptions {
  onRefresh: (() => void) | undefined;
}

interface UseSDContextMenuReturn {
  // Context menu
  sdContextMenu: SDContextMenuState | null;
  handleSdContextMenu: (event: MouseEvent<HTMLElement>, sdId: string, sdName: string) => void;
  handleCloseSdContextMenu: () => void;

  // Lock (encrypted, password-mode storage spaces)
  sdLockable: boolean;
  handleSdLockClick: () => Promise<void>;

  // Rename dialog
  sdRenameDialog: SDRenameDialogState;
  setSdRenameDialog: React.Dispatch<React.SetStateAction<SDRenameDialogState>>;
  handleSdRenameClick: () => void;
  handleSdRenameConfirm: () => Promise<void>;
  handleSdRenameCancel: () => void;

  // Error snackbar
  sdRenameSnackbar: SDRenameSnackbarState;
  handleSdRenameSnackbarClose: () => void;
}

const initialRenameDialog: SDRenameDialogState = {
  open: false,
  sdId: '',
  currentName: '',
  newName: '',
};

const initialSnackbar: SDRenameSnackbarState = {
  open: false,
  message: '',
};

export function useSDContextMenu({ onRefresh }: UseSDContextMenuOptions): UseSDContextMenuReturn {
  const [sdContextMenu, setSdContextMenu] = useState<SDContextMenuState | null>(null);
  const [sdRenameDialog, setSdRenameDialog] = useState<SDRenameDialogState>(initialRenameDialog);
  const [sdRenameSnackbar, setSdRenameSnackbar] = useState<SDRenameSnackbarState>(initialSnackbar);

  const [sdLockable, setSdLockable] = useState(false);

  // Only an unlocked password-mode SD can be locked; ask whenever the menu opens
  const menuSdId = sdContextMenu?.sdId;
  useEffect(() => {
    setSdLockable(false);
    if (!menuSdId) return;
    let active = true;
    // Resolve inside the promise chain so a rejection (or a missing API) just hides Lock
    void Promise.resolve()
      .then(() => window.electronAPI.sd.getLockStates())
      .then((states) => {
        const s = states.find((x) => x.sdId === menuSdId);
        if (active) setSdLockable(!!s && !s.locked && s.mode === 'password');
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [menuSdId]);

  const handleSdLockClick = useCallback(async (): Promise<void> => {
    if (!sdContextMenu) return;
    const { sdId } = sdContextMenu;
    setSdContextMenu(null);
    try {
      await window.electronAPI.sd.lock(sdId);
    } catch (err) {
      console.error('Failed to lock SD:', err);
    }
  }, [sdContextMenu]);

  const handleSdContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>, sdId: string, sdName: string): void => {
      event.preventDefault();
      setSdContextMenu({
        anchorEl: event.currentTarget,
        sdId,
        sdName,
      });
    },
    []
  );

  const handleCloseSdContextMenu = useCallback((): void => {
    setSdContextMenu(null);
  }, []);

  const handleSdRenameClick = useCallback((): void => {
    if (!sdContextMenu) return;
    setSdRenameDialog({
      open: true,
      sdId: sdContextMenu.sdId,
      currentName: sdContextMenu.sdName,
      newName: sdContextMenu.sdName,
    });
    setSdContextMenu(null);
  }, [sdContextMenu]);

  const handleSdRenameConfirm = useCallback(async (): Promise<void> => {
    const trimmedName = sdRenameDialog.newName.trim();

    // Skip if name hasn't changed
    if (trimmedName === sdRenameDialog.currentName) {
      setSdRenameDialog(initialRenameDialog);
      return;
    }

    try {
      await window.electronAPI.sd.rename(sdRenameDialog.sdId, trimmedName);
      setSdRenameDialog(initialRenameDialog);
      // Trigger refresh to reload SD list with new name
      onRefresh?.();
    } catch (err) {
      console.error('Failed to rename SD:', err);
      const message = err instanceof Error ? err.message : 'Failed to rename Storage Directory';
      setSdRenameSnackbar({ open: true, message });
      setSdRenameDialog(initialRenameDialog);
    }
  }, [sdRenameDialog.sdId, sdRenameDialog.currentName, sdRenameDialog.newName, onRefresh]);

  const handleSdRenameCancel = useCallback((): void => {
    setSdRenameDialog(initialRenameDialog);
  }, []);

  const handleSdRenameSnackbarClose = useCallback((): void => {
    setSdRenameSnackbar(initialSnackbar);
  }, []);

  return {
    // Context menu
    sdContextMenu,
    handleSdContextMenu,
    handleCloseSdContextMenu,

    // Lock
    sdLockable,
    handleSdLockClick,

    // Rename dialog
    sdRenameDialog,
    setSdRenameDialog,
    handleSdRenameClick,
    handleSdRenameConfirm,
    handleSdRenameCancel,

    // Error snackbar
    sdRenameSnackbar,
    handleSdRenameSnackbarClose,
  };
}
