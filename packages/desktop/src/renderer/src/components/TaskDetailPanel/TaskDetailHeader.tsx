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
  FormControl,
  InputLabel,
  Select,
  MenuItem,
} from '@mui/material';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlined';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import DriveFileMoveIcon from '@mui/icons-material/DriveFileMove';
import LinkIcon from '@mui/icons-material/Link';
import { formatTaskLinkSyntax, DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';
import CloseIcon from '@mui/icons-material/Close';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import { EmojiText } from '../EmojiText/EmojiText';
import { EmojiTextField } from '../EmojiTextField/EmojiTextField';
import { PriorityIndicator } from '../TaskCard/PriorityIndicator';
import { getIconForType } from '../Settings/TypeConfigList';
import { PRIORITY_LABELS } from './TaskDetailMetadata';
import type {
  TaskCache,
  ProjectCache,
  StateConfig,
  TypeConfig,
  TaskFieldVisibilityConfig,
} from '../../types/electron';

interface TaskDetailHeaderProps {
  task: TaskCache;
  project: ProjectCache | null;
  states: StateConfig[];
  types: TypeConfig[];
  onUpdate: (updates: {
    stateId?: string;
    priority?: 1 | 2 | 3 | 4 | 5;
    typeIds?: string[];
  }) => Promise<void>;
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
  commentCount?: number;
  onDelete?: () => void;
  onTitleUpdate?: (title: string) => void;
  onMoveToProject?: () => void;
  onDismiss?: () => void;
  onJumpToComments?: () => void;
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
  states,
  types,
  onUpdate,
  fieldVisibility = DEFAULT_TASK_FIELD_VISIBILITY,
  commentCount = 0,
  onDelete,
  onTitleUpdate,
  onMoveToProject,
  onDismiss,
  onJumpToComments,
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
  // The callback bound to whichever task previousTaskIdRef currently points at — kept distinct
  // from the latest `onTitleUpdate` prop so a flush on task switch (below) reaches the task
  // being left, not the newly selected one (the two can be different closures; see
  // TaskDetailPanel.handleTitleUpdate, which closes over its own taskId).
  const previousTaskOnTitleUpdateRef = useRef(onTitleUpdate);
  // The title text of the most recent save we asked the parent to persist, while we're still
  // waiting for it to come back as task.title. Non-null means "a save is in flight."
  const pendingSaveRef = useRef<string | null>(null);
  // Mirrors `localTitle` for the task-switch effect below, so that effect doesn't need
  // `localTitle` in its dependency array (which would rerun it on every keystroke).
  const localTitleRef = useRef(localTitle);
  const slug = task.slug;

  // Update local title when task title changes externally, but not while the user
  // is mid-edit (a remote change landing then would clobber what they're typing).
  // If the panel is pointed at a different task entirely, flush any in-progress edit to
  // the task being left (via its own callback, not the new task's) instead of losing it,
  // then reset for the new task. If a save is in flight for the current task, ignore a
  // stale ack that doesn't match the latest save we issued — it belongs to an edit that has
  // since been superseded, and accepting it would revert the title the user already moved on from.
  useEffect(() => {
    if (task.id !== previousTaskIdRef.current) {
      if (titleUpdateTimerRef.current) {
        clearTimeout(titleUpdateTimerRef.current);
        titleUpdateTimerRef.current = null;
      }
      if (isTitleEditingRef.current) {
        previousTaskOnTitleUpdateRef.current?.(localTitleRef.current || 'Untitled');
      }
      previousTaskIdRef.current = task.id;
      previousTaskOnTitleUpdateRef.current = onTitleUpdate;
      pendingSaveRef.current = null;
      isTitleEditingRef.current = false;
      setIsTitleEditing(false);
      setLocalTitle(task.title);
      localTitleRef.current = task.title;
      return;
    }
    previousTaskOnTitleUpdateRef.current = onTitleUpdate;
    if (isTitleEditingRef.current) return;
    if (pendingSaveRef.current !== null) {
      if (task.title !== pendingSaveRef.current) return;
      pendingSaveRef.current = null;
    }
    setLocalTitle(task.title);
    localTitleRef.current = task.title;
  }, [task.id, task.title, onTitleUpdate]);

  const handleTitleChange = (newTitle: string) => {
    setLocalTitle(newTitle);
    localTitleRef.current = newTitle;

    // Debounce the actual update
    if (titleUpdateTimerRef.current) {
      clearTimeout(titleUpdateTimerRef.current);
    }

    titleUpdateTimerRef.current = setTimeout(() => {
      pendingSaveRef.current = newTitle || 'Untitled';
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
      const toSave = localTitle || 'Untitled';
      pendingSaveRef.current = toSave;
      onTitleUpdate?.(toSave);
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

  const handleStateChange = (stateId: string) => {
    void onUpdate({ stateId });
  };

  const handleTypeChange = (typeIds: string[]) => {
    void onUpdate({ typeIds });
  };

  const handlePriorityChange = (priority: 1 | 2 | 3 | 4 | 5) => {
    void onUpdate({ priority });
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
        <Box
          data-testid="task-detail-slug-row"
          sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
        >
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
          {project && (
            <>
              <Typography
                component="span"
                variant="body2"
                aria-hidden="true"
                sx={{ color: 'text.secondary' }}
              >
                ·
              </Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {project.name}
              </Typography>
            </>
          )}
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
            <Tooltip title="Jump to comments">
              <Chip
                icon={<ChatBubbleOutlineIcon sx={{ fontSize: '0.75rem !important' }} />}
                label={commentCount}
                size="small"
                onClick={onJumpToComments}
                aria-label={`${commentCount} comments, jump to comments`}
                sx={{
                  height: 18,
                  fontSize: '0.65rem',
                  cursor: 'pointer',
                  '& .MuiChip-label': { px: 0.5 },
                  '& .MuiChip-icon': { ml: 0.5 },
                  '&:hover': { backgroundColor: 'action.hover' },
                }}
              />
            </Tooltip>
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
          role="button"
          tabIndex={0}
          aria-label={`Edit task title, currently ${localTitle || 'Untitled task'}`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleTitleDisplayClick();
            }
          }}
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

      {/* Quick fields: state / type / priority — narrow, kept out of the scrollable region */}
      <Box
        data-testid="task-detail-quick-fields"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 2,
          mb: 2,
        }}
      >
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <FormControl size="small" sx={{ width: 150 }}>
            <InputLabel id="task-header-state-label">State</InputLabel>
            <Select
              labelId="task-header-state-label"
              id="task-header-state"
              value={task.stateId}
              label="State"
              onChange={(e) => {
                handleStateChange(e.target.value);
              }}
              sx={{
                '& .MuiSelect-select': {
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              }}
            >
              {states.map((state) => (
                <MenuItem key={state.id} value={state.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box
                      sx={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        bgcolor: state.color,
                        flexShrink: 0,
                      }}
                    />
                    {state.name}
                    {state.isTerminal && (
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                          ml: 1,
                        }}
                      >
                        (done)
                      </Typography>
                    )}
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {fieldVisibility.typeBadge && (
            <FormControl size="small" sx={{ width: 150 }}>
              <InputLabel id="task-header-type-label">Type</InputLabel>
              <Select
                labelId="task-header-type-label"
                id="task-header-type"
                multiple
                value={task.typeIds ?? (task.typeId ? [task.typeId] : [])}
                label="Type"
                onChange={(e) => {
                  const val = e.target.value as string[];
                  handleTypeChange(val);
                }}
                renderValue={(selected) => {
                  if (selected.length === 0)
                    return <Typography sx={{ color: 'text.secondary' }}>None</Typography>;
                  return selected
                    .map((id) => {
                      const type = types.find((t) => t.id === id);
                      return type ? type.name : id;
                    })
                    .join(', ');
                }}
                sx={{
                  '& .MuiSelect-select': {
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  },
                }}
              >
                {types.map((type) => (
                  <MenuItem key={type.id} value={type.id}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Box sx={{ display: 'flex', fontSize: '1rem' }}>
                        {getIconForType(type.icon)}
                      </Box>
                      {type.name}
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
        </Box>

        {fieldVisibility.priority && (
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {([1, 2, 3, 4, 5] as const).map((p) => (
              <Box
                key={p}
                onClick={() => {
                  handlePriorityChange(p);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  p: 0.5,
                  borderRadius: 1,
                  cursor: 'pointer',
                  bgcolor: task.priority === p ? 'action.selected' : 'transparent',
                  '&:hover': {
                    bgcolor: task.priority === p ? 'action.selected' : 'action.hover',
                  },
                }}
                role="button"
                tabIndex={0}
                aria-label={`Set priority to ${PRIORITY_LABELS[p]}`}
                aria-pressed={task.priority === p}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handlePriorityChange(p);
                  }
                }}
              >
                <PriorityIndicator priority={p} size="small" />
              </Box>
            ))}
          </Box>
        )}
      </Box>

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
