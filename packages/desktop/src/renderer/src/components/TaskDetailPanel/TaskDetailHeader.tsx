/**
 * Task Detail Header
 *
 * Displays task title, slug, timestamps, and project info.
 */

import { useState, useRef, useEffect, useCallback } from 'react';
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
  Chip,
} from '@mui/material';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlined';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import DriveFileMoveIcon from '@mui/icons-material/DriveFileMove';
import LinkIcon from '@mui/icons-material/Link';
import { formatTaskLinkSyntax } from '@notecove/shared';
import CloseIcon from '@mui/icons-material/Close';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import { EmojiText } from '../EmojiText/EmojiText';
import { EmojiTextField } from '../EmojiTextField/EmojiTextField';
import type { TaskCache, ProjectCache } from '../../types/electron';

interface TaskDetailHeaderProps {
  task: TaskCache;
  project: ProjectCache | null;
  commentCount?: number;
  onDelete?: () => void;
  onTitleUpdate?: (title: string) => void;
  onMoveToProject?: () => void;
  onDismiss?: () => void;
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

export function TaskDetailHeader({
  task,
  project,
  commentCount = 0,
  onDelete,
  onTitleUpdate,
  onMoveToProject,
  onDismiss,
}: TaskDetailHeaderProps) {
  const [showCopied, setShowCopied] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState('Slug copied to clipboard');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [localTitle, setLocalTitle] = useState(task.title);
  const [isTitleEditing, setIsTitleEditing] = useState(false);
  const isTitleEditingRef = useRef(false);
  const titleUpdateTimerRef = useRef<NodeJS.Timeout | null>(null);
  const previousTaskIdRef = useRef(task.id);
  const slug = task.slug;

  // Update local title when task title changes externally, but not while the user
  // is mid-edit (a remote change landing then would clobber what they're typing).
  // If the panel is pointed at a different task entirely, the in-progress edit
  // belongs to the old task and must be discarded, not committed onto the new one.
  useEffect(() => {
    if (task.id !== previousTaskIdRef.current) {
      previousTaskIdRef.current = task.id;
      if (titleUpdateTimerRef.current) {
        clearTimeout(titleUpdateTimerRef.current);
        titleUpdateTimerRef.current = null;
      }
      isTitleEditingRef.current = false;
      setIsTitleEditing(false);
      setLocalTitle(task.title);
      return;
    }
    if (isTitleEditingRef.current) return;
    setLocalTitle(task.title);
  }, [task.id, task.title]);

  const handleTitleChange = (newTitle: string) => {
    setLocalTitle(newTitle);

    // Debounce the actual update
    if (titleUpdateTimerRef.current) {
      clearTimeout(titleUpdateTimerRef.current);
    }

    titleUpdateTimerRef.current = setTimeout(() => {
      onTitleUpdate?.(newTitle || 'Untitled');
    }, 500);
  };

  const handleTitleBlur = () => {
    isTitleEditingRef.current = false;
    setIsTitleEditing(false);
    // Immediate update on blur
    if (titleUpdateTimerRef.current) {
      clearTimeout(titleUpdateTimerRef.current);
      titleUpdateTimerRef.current = null;
    }
    if (localTitle !== task.title) {
      onTitleUpdate?.(localTitle || 'Untitled');
    }
  };

  const handleTitleDisplayClick = useCallback(() => {
    isTitleEditingRef.current = true;
    setIsTitleEditing(true);
  }, []);

  // Cleanup timer on unmount
  useEffect(() => {
    return () => {
      if (titleUpdateTimerRef.current) {
        clearTimeout(titleUpdateTimerRef.current);
      }
    };
  }, []);

  const copyToClipboard = (text: string, message: string, what: string) => {
    void (async () => {
      try {
        await window.electronAPI.clipboard.writeText(text);
        setCopiedMessage(message);
        setShowCopied(true);
      } catch (err) {
        console.error(`[TaskDetailHeader] Failed to copy ${what}:`, err);
      }
    })();
  };

  const handleCopySlug = () => {
    copyToClipboard(slug.short, 'Slug copied to clipboard', 'slug');
  };

  const handleCopyLink = () => {
    copyToClipboard(
      formatTaskLinkSyntax(task.id, task.title || 'Untitled'),
      'Link copied to clipboard',
      'task link'
    );
  };

  const handleTogglePin = () => {
    window.electronAPI.task.togglePin(task.id).catch((err: unknown) => {
      console.error('[TaskDetailHeader] Failed to toggle pin:', err);
    });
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
      data-testid="task-detail-header"
      sx={{
        p: 2,
        borderBottom: 1,
        borderColor: 'divider',
        // State colour stripe: decorative, the state is also shown as text
        borderLeft: '4px solid',
        borderLeftColor: task.stateColor,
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
          <Tooltip title="Copy task link">
            <IconButton size="small" onClick={handleCopyLink} aria-label="Copy task link">
              <LinkIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          {task.contentPreview && (
            <Typography
              component="span"
              variant="caption"
              aria-label="Has description"
              sx={{ color: 'text.secondary' }}
            >
              *
            </Typography>
          )}
          {commentCount > 0 && (
            <Chip
              icon={<ChatBubbleOutlineIcon sx={{ fontSize: '0.75rem !important' }} />}
              label={commentCount}
              size="small"
              aria-label={`${commentCount} comments`}
              sx={{
                height: 18,
                fontSize: '0.65rem',
                '& .MuiChip-label': { px: 0.5 },
                '& .MuiChip-icon': { ml: 0.5 },
              }}
            />
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {/* Move to project button */}
          {onMoveToProject && (
            <Tooltip title="Move to project">
              <IconButton size="small" onClick={onMoveToProject} aria-label="Move to project">
                <DriveFileMoveIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}

          {/* Pin toggle button */}
          <Tooltip title={task.pinned ? 'Unpin task' : 'Pin task'}>
            <IconButton
              size="small"
              onClick={handleTogglePin}
              aria-label={task.pinned ? 'Unpin task' : 'Pin task'}
              color={task.pinned ? 'primary' : 'default'}
            >
              {task.pinned ? (
                <PushPinIcon fontSize="small" />
              ) : (
                <PushPinOutlinedIcon fontSize="small" />
              )}
            </IconButton>
          </Tooltip>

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

          {/* Dismiss button */}
          {onDismiss && (
            <Tooltip title="Dismiss">
              <IconButton size="small" onClick={onDismiss} aria-label="Dismiss">
                <CloseIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>

      {/* Project name */}
      {project && (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 1,
          }}
        >
          {project.name}
        </Typography>
      )}

      {/* Task title — rendered display when not editing, emoji text field when editing */}
      {isTitleEditing ? (
        <EmojiTextField
          fullWidth
          value={localTitle}
          onChange={handleTitleChange}
          onBlur={handleTitleBlur}
          placeholder="Untitled task"
          variant="standard"
          inputProps={{ 'aria-label': 'task title' }}
          sx={{
            mb: 2,
            fontSize: '1.25rem',
            fontWeight: 500,
          }}
        />
      ) : (
        <Typography
          onClick={handleTitleDisplayClick}
          sx={{
            mb: 2,
            fontSize: '1.25rem',
            fontWeight: 500,
            cursor: 'text',
            minHeight: '2rem',
            '&:hover': { opacity: 0.8 },
          }}
        >
          <EmojiText text={localTitle || 'Untitled task'} />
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
        message={copiedMessage}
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
          <Button onClick={handleDeleteConfirm} color="error" disabled={isDeleting}>
            {isDeleting ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
