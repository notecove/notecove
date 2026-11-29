/**
 * FolderPickerDialog Component
 *
 * Reusable dialog that shows a tree view of folders for selection.
 * Used by "Move to..." and "Duplicate to..." features.
 * Supports single-SD mode (one SD's folders) and multi-SD mode (all SDs).
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button } from '@mui/material';
import { FolderPickerList, type SDFolders } from './FolderPickerList';

interface FolderPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (sdId: string, folderId: string | null) => void;
  title: string;
  confirmLabel: string;
  folders: SDFolders[];
  preSelectedSdId?: string | undefined;
  preSelectedFolderId?: string | null;
  /** Folder IDs that cannot be selected (e.g., current location) */
  disabledFolderIds?: string[];
}

/** Selection state: SD ID + folder ID (null = "All Notes") */
interface Selection {
  sdId: string;
  folderId: string | null;
}

export const FolderPickerDialog: React.FC<FolderPickerDialogProps> = ({
  open,
  onClose,
  onConfirm,
  title,
  confirmLabel,
  folders,
  preSelectedSdId,
  preSelectedFolderId,
  disabledFolderIds = [],
}) => {
  const [selection, setSelection] = useState<Selection | null>(null);

  // Initialize selection when dialog opens
  useEffect(() => {
    if (open) {
      if (preSelectedSdId !== undefined) {
        setSelection({
          sdId: preSelectedSdId,
          folderId: preSelectedFolderId ?? null,
        });
      } else {
        setSelection(null);
      }
    }
  }, [open, preSelectedSdId, preSelectedFolderId]);

  const handleSelect = useCallback((sdId: string, folderId: string | null) => {
    setSelection({ sdId, folderId });
  }, []);

  const handleConfirm = useCallback(() => {
    if (selection) {
      onConfirm(selection.sdId, selection.folderId);
    }
  }, [selection, onConfirm]);

  // Check if selection matches the pre-selected (source) location
  const isSelectionSameAsSource =
    preSelectedSdId !== undefined &&
    selection !== null &&
    selection.sdId === preSelectedSdId &&
    selection.folderId === preSelectedFolderId;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="folder-picker-dialog-title"
    >
      <DialogTitle id="folder-picker-dialog-title">{title}</DialogTitle>
      <DialogContent sx={{ p: 0 }}>
        <FolderPickerList
          folders={folders}
          {...(selection !== null && {
            selectedSdId: selection.sdId,
            selectedFolderId: selection.folderId,
          })}
          onSelect={handleSelect}
          disabledFolderIds={disabledFolderIds}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          disabled={!selection || isSelectionSameAsSource}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
