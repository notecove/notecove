/**
 * NotesListPanel Dialog Components
 *
 * Extracted from NotesListPanel.tsx for modularity.
 * Contains confirmation dialogs used in the notes list.
 */

import { type FC } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from '@mui/material';

// ============================================================================
// Delete Note Confirmation Dialog
// ============================================================================

export interface DeleteNoteDialogProps {
  open: boolean;
  noteCount: number; // 0 for single note, >0 for multi-select
  onCancel: () => void;
  onConfirm: () => void;
}

export const DeleteNoteDialog: FC<DeleteNoteDialogProps> = ({
  open,
  noteCount,
  onCancel,
  onConfirm,
}) => {
  const isMultiple = noteCount > 0;

  return (
    <Dialog open={open} onClose={onCancel}>
      <DialogTitle>{isMultiple ? `Delete ${noteCount} Notes?` : 'Delete Note?'}</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {isMultiple
            ? `These ${noteCount} notes will be moved to Recently Deleted. You can restore them later or permanently delete them from there.`
            : 'This note will be moved to Recently Deleted. You can restore it later or permanently delete it from there.'}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} color="error" autoFocus>
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// Delete Task Confirmation Dialog
// ============================================================================

export interface DeleteTaskDialogProps {
  open: boolean;
  taskCount: number; // 0 for single task, >0 for multi-select
  onCancel: () => void;
  onConfirm: () => void;
}

export const DeleteTaskDialog: FC<DeleteTaskDialogProps> = ({
  open,
  taskCount,
  onCancel,
  onConfirm,
}) => {
  const isMultiple = taskCount > 0;

  return (
    <Dialog open={open} onClose={onCancel}>
      <DialogTitle>{isMultiple ? `Delete ${taskCount} Tasks?` : 'Delete Task?'}</DialogTitle>
      <DialogContent>
        <DialogContentText>
          {isMultiple
            ? `These ${taskCount} tasks will be moved to Recently Deleted. You can restore them later or permanently delete them from there.`
            : 'This task will be moved to Recently Deleted. You can restore it later or permanently delete it from there.'}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} color="error" autoFocus>
          Delete
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// Permanent Delete Confirmation Dialog
// ============================================================================

export interface PermanentDeleteDialogProps {
  open: boolean;
  noteCount: number; // 0 for single note, >0 for multi-select
  onCancel: () => void;
  onConfirm: () => void;
}

export const PermanentDeleteDialog: FC<PermanentDeleteDialogProps> = ({
  open,
  noteCount,
  onCancel,
  onConfirm,
}) => {
  const isMultiple = noteCount > 0;

  return (
    <Dialog open={open} onClose={onCancel}>
      <DialogTitle>
        {isMultiple ? `Permanently Delete ${noteCount} Notes?` : 'Permanently Delete Note?'}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>
          {isMultiple
            ? `This action cannot be undone. These ${noteCount} notes and all their content will be permanently deleted from disk.`
            : 'This action cannot be undone. The note and all its content will be permanently deleted from disk.'}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} color="error" autoFocus>
          Delete Permanently
        </Button>
      </DialogActions>
    </Dialog>
  );
};
