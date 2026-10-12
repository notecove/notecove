/**
 * FolderTree Dialog Components
 *
 * Extracted from FolderTree.tsx for modularity.
 * Contains all dialog components used in the folder tree.
 */

import { type FC } from 'react';
import {
  Box,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Snackbar,
} from '@mui/material';

// ============================================================================
// Empty Trash Dialog
// ============================================================================

interface EmptyTrashDialogProps {
  open: boolean;
  noteCount: number;
  taskCount: number;
  onCancel: () => void;
  onConfirm: () => void;
}

export const EmptyTrashDialog: FC<EmptyTrashDialogProps> = ({
  open,
  noteCount,
  taskCount,
  onCancel,
  onConfirm,
}) => {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Empty Trash?</DialogTitle>
      <DialogContent>
        <Typography>
          Permanently delete{' '}
          {noteCount > 0 && (
            <>
              {noteCount} note
              {noteCount === 1 ? '' : 's'}
              {taskCount > 0 ? ' and ' : ''}
            </>
          )}
          {taskCount > 0 && (
            <>
              {taskCount} task
              {taskCount === 1 ? '' : 's'}
            </>
          )}
          ? This action cannot be undone.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} variant="contained" color="error">
          Empty Trash
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// Rename Folder Dialog
// ============================================================================

interface RenameFolderDialogProps {
  open: boolean;
  currentName: string;
  newName: string;
  error: string | null;
  onNameChange: (name: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const RenameFolderDialog: FC<RenameFolderDialogProps> = ({
  open,
  newName,
  error,
  onNameChange,
  onCancel,
  onConfirm,
}) => {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Rename Folder</DialogTitle>
      <DialogContent>
        <TextField
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
          autoFocus
          margin="dense"
          label="Folder Name"
          type="text"
          fullWidth
          value={newName}
          onChange={(e) => onNameChange(e.target.value)}
          error={!!error}
          helperText={error}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onConfirm();
            }
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} variant="contained" disabled={!newName.trim()}>
          Rename
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// Delete Folder Dialog
// ============================================================================

interface DeleteFolderDialogProps {
  open: boolean;
  folderName: string;
  hasChildren: boolean;
  descendantCount: number;
  onCancel: () => void;
  onConfirmReparent: () => void;
  onConfirmCascade: () => void;
}

export const DeleteFolderDialog: FC<DeleteFolderDialogProps> = ({
  open,
  folderName,
  hasChildren,
  descendantCount,
  onCancel,
  onConfirmReparent,
  onConfirmCascade,
}) => {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>Delete Folder</DialogTitle>
      <DialogContent>
        {hasChildren ? (
          <Box>
            <Typography sx={{ mb: 2 }}>
              &ldquo;{folderName}&rdquo; contains {descendantCount} subfolder
              {descendantCount === 1 ? '' : 's'}. How would you like to proceed?
            </Typography>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                mb: 2,
              }}
            >
              Notes in deleted folders will be moved to the parent folder.
            </Typography>
          </Box>
        ) : (
          <Typography>
            Are you sure you want to delete &ldquo;{folderName}&rdquo;? Notes in this folder will be
            moved to the parent folder.
          </Typography>
        )}
      </DialogContent>
      <DialogActions sx={{ flexDirection: hasChildren ? 'column' : 'row', gap: 1 }}>
        {hasChildren ? (
          <>
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', width: '100%', gap: 1, mb: 1 }}>
              <Button onClick={onCancel}>Cancel</Button>
            </Box>
            <Button
              onClick={onConfirmReparent}
              variant="outlined"
              fullWidth
              sx={{ textTransform: 'none' }}
            >
              Delete folder only, move subfolders to parent
            </Button>
            <Button
              onClick={onConfirmCascade}
              variant="contained"
              color="error"
              fullWidth
              sx={{ textTransform: 'none' }}
            >
              Delete folder and all {descendantCount} subfolder
              {descendantCount === 1 ? '' : 's'}
            </Button>
          </>
        ) : (
          <>
            <Button onClick={onCancel}>Cancel</Button>
            <Button onClick={onConfirmReparent} variant="contained" color="error">
              Delete
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// SD Rename Dialog
// ============================================================================

interface SDRenameDialogProps {
  open: boolean;
  newName: string;
  onNameChange: (name: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export const SDRenameDialog: FC<SDRenameDialogProps> = ({
  open,
  newName,
  onNameChange,
  onCancel,
  onConfirm,
}) => {
  return (
    <Dialog open={open} onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Rename Storage Directory</DialogTitle>
      <DialogContent>
        <TextField
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
          autoFocus
          margin="dense"
          label="Name"
          type="text"
          fullWidth
          value={newName}
          onChange={(e) => onNameChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newName.trim()) {
              onConfirm();
            } else if (e.key === 'Escape') {
              onCancel();
            }
          }}
          onFocus={(e) => {
            // Select all text when focused
            e.target.select();
          }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm} variant="contained" disabled={!newName.trim()}>
          OK
        </Button>
      </DialogActions>
    </Dialog>
  );
};

// ============================================================================
// SD Rename Error Snackbar
// ============================================================================

interface SDRenameSnackbarProps {
  open: boolean;
  message: string;
  onClose: () => void;
}

export const SDRenameSnackbar: FC<SDRenameSnackbarProps> = ({ open, message, onClose }) => {
  return (
    <Snackbar
      open={open}
      autoHideDuration={5000}
      onClose={onClose}
      message={message}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    />
  );
};
