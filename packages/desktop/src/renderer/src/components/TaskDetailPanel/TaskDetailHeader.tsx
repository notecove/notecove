/**
 * Task Detail Header
 *
 * Displays task slug, timestamps, and project info.
 */

import { useState } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Tooltip,
  Snackbar,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import type { TaskCache, ProjectCache } from '../../types/electron';

interface TaskDetailHeaderProps {
  task: TaskCache;
  project: ProjectCache | null;
  onDelete?: () => void;
}

/**
 * Format timestamp for display
 */
function formatTimestamp(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function TaskDetailHeader({ task, project, onDelete }: TaskDetailHeaderProps) {
  const [showCopied, setShowCopied] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const slug = formatTaskSlug(task.projectSlugPrefix, task.id, MIN_UNIQUE_PREFIX_LENGTH);

  const handleCopySlug = () => {
    void (async () => {
      try {
        await window.electronAPI.clipboard.writeText(slug.short);
        setShowCopied(true);
      } catch (err) {
        console.error('[TaskDetailHeader] Failed to copy slug:', err);
      }
    })();
  };

  const handleDeleteClick = () => {
    setShowDeleteDialog(true);
  };

  const handleDeleteConfirm = () => {
    void (async () => {
      setIsDeleting(true);
      try {
        await window.electronAPI.task.delete(task.id);
        setShowDeleteDialog(false);
        // Notify parent to close the detail panel
        onDelete?.();
      } catch (err) {
        console.error('[TaskDetailHeader] Failed to delete task:', err);
        setIsDeleting(false);
      }
    })();
  };

  const handleDeleteCancel = () => {
    setShowDeleteDialog(false);
  };

  return (
    <Box
      sx={{
        p: 2,
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      {/* Top row: slug and close button */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          mb: 1,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography
            variant="subtitle2"
            sx={{
              fontFamily: 'monospace',
              color: 'text.secondary',
              fontWeight: 500,
            }}
          >
            {slug.short}
          </Typography>
          <Tooltip title="Copy slug">
            <IconButton size="small" onClick={handleCopySlug} aria-label="Copy slug">
              <ContentCopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>

        {/* Delete button */}
        <Tooltip title="Delete task">
          <IconButton
            size="small"
            onClick={handleDeleteClick}
            aria-label="Delete task"
            color="error"
          >
            <DeleteIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Project name */}
      {project && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {project.name}
        </Typography>
      )}

      {/* Timestamps */}
      <Box
        sx={{
          display: 'flex',
          gap: 3,
          color: 'text.secondary',
        }}
      >
        <Typography variant="caption">Created: {formatTimestamp(task.created)}</Typography>
        <Typography variant="caption">Modified: {formatTimestamp(task.modified)}</Typography>
      </Box>

      {/* Copied snackbar */}
      <Snackbar
        open={showCopied}
        autoHideDuration={2000}
        onClose={() => {
          setShowCopied(false);
        }}
        message="Slug copied to clipboard"
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      />

      {/* Delete confirmation dialog */}
      <Dialog open={showDeleteDialog} onClose={handleDeleteCancel}>
        <DialogTitle>Delete Task?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This task will be moved to Recently Deleted. You can restore it later or permanently
            delete it from there.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDeleteCancel} disabled={isDeleting}>
            Cancel
          </Button>
          <Button onClick={handleDeleteConfirm} color="error" disabled={isDeleting} autoFocus>
            {isDeleting ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
