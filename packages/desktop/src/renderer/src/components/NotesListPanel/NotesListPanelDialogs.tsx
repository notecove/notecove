/**
 * NotesListPanel Dialog Components
 *
 * Extracted from NotesListPanel.tsx for modularity.
 * Contains confirmation dialogs used in the notes list.
 */

import { type FC } from 'react';
import {
  Box,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  RadioGroup,
  Radio,
  FormControlLabel,
} from '@mui/material';
import FolderIcon from '@mui/icons-material/Folder';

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

// ============================================================================
// Task Move to Folder Dialog
// ============================================================================

interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
}

interface SDFolders {
  sdId: string;
  sdName: string;
  folders: FolderInfo[];
}

interface TaskInfo {
  id: string;
  sdId: string;
  folderId: string | null;
  deleted: boolean;
}

export interface TaskMoveDialogProps {
  open: boolean;
  availableFolders: SDFolders[];
  task: TaskInfo | undefined;
  taskCount: number; // 0 for single task, >0 for multi-select
  selectedSdId: string | null;
  selectedFolderId: string | null;
  onSelectionChange: (sdId: string | null, folderId: string | null) => void;
  onCancel: () => void;
  onConfirm: () => void;
  buildFolderPath: (folderId: string, folders: FolderInfo[]) => string;
}

export const TaskMoveDialog: FC<TaskMoveDialogProps> = ({
  open,
  availableFolders,
  task,
  taskCount,
  selectedSdId,
  selectedFolderId,
  onSelectionChange,
  onCancel,
  onConfirm,
  buildFolderPath,
}) => {
  const isCurrentLocation =
    task && selectedFolderId === task.folderId && selectedSdId === task.sdId && !task.deleted;

  return (
    <Dialog open={open} onClose={onCancel} maxWidth="md" fullWidth>
      <DialogTitle>
        {taskCount > 0 ? `Move ${taskCount} Tasks to Folder` : 'Move Task to Folder'}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>Select a destination folder:</DialogContentText>
        <RadioGroup
          value={`${selectedSdId}:${selectedFolderId ?? 'null'}`}
          onChange={(e) => {
            const [sdId, folderId] = e.target.value.split(':');
            onSelectionChange(sdId ?? null, folderId === 'null' ? null : (folderId ?? null));
          }}
          sx={{ mt: 2 }}
        >
          {availableFolders.map((sd) => {
            // Only show folders from the task's current SD (no cross-SD moves for tasks)
            if (!task || task.sdId !== sd.sdId) {
              return null;
            }

            return (
              <Box key={sd.sdId} sx={{ mb: 2 }}>
                {/* SD Heading */}
                <Typography
                  variant="subtitle2"
                  sx={{
                    fontWeight: 'bold',
                    color: 'text.secondary',
                    mb: 0.5,
                    mt: 1,
                  }}
                >
                  {sd.sdName}
                </Typography>

                {/* "No Folder" option for this SD */}
                <FormControlLabel
                  value={`${sd.sdId}:null`}
                  control={<Radio />}
                  label={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <FolderIcon fontSize="small" />
                      <Typography>All Tasks (No Folder)</Typography>
                    </Box>
                  }
                  disabled={task.folderId === null && task.sdId === sd.sdId && !task.deleted}
                />

                {/* Folders for this SD */}
                {sd.folders.map((folder) => {
                  const folderPath = buildFolderPath(folder.id, sd.folders);
                  const isCurrent =
                    task.folderId === folder.id && task.sdId === sd.sdId && !task.deleted;

                  return (
                    <FormControlLabel
                      key={folder.id}
                      value={`${sd.sdId}:${folder.id}`}
                      control={<Radio />}
                      label={
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <FolderIcon fontSize="small" />
                          <Typography>{folderPath}</Typography>
                        </Box>
                      }
                      disabled={isCurrent}
                      sx={{ ml: 2 }}
                    />
                  );
                })}
              </Box>
            );
          })}
        </RadioGroup>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button
          onClick={onConfirm}
          color="primary"
          autoFocus
          disabled={!selectedSdId || !!isCurrentLocation}
        >
          Move
        </Button>
      </DialogActions>
    </Dialog>
  );
};
