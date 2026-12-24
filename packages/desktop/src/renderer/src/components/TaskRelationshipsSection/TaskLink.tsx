/**
 * TaskLink Component
 *
 * A clickable task reference that displays the task slug and title.
 * Used in relationship lists to show linked tasks.
 */

import { useClippedTitle } from '../../hooks/useClippedTitle';
import { Box, Typography, Chip, IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { EmojiText } from '../EmojiText/EmojiText';
import type { TaskCache } from '../../types/electron';
import { useLinkOpenMenu, type LinkTarget } from '../LinkContextMenu';

interface TaskLinkProps {
  /** The task to display */
  task: TaskCache;
  /** Callback when the task is clicked */
  onClick?: () => void;
  /** Callback when the remove button is clicked */
  onRemove?: () => void;
  /** Whether the task is completed */
  showCompletionStatus?: boolean;
}

export function TaskLink({ task, onClick, onRemove, showCompletionStatus = true }: TaskLinkProps) {
  const slug = task.slug;
  const titleProps = useClippedTitle<HTMLSpanElement>(task.title || 'Untitled Task');
  const target: LinkTarget = { kind: 'task', id: task.id };
  const {
    onContextMenu,
    onKeyDown: onMenuKeyDown,
    menu,
  } = useLinkOpenMenu(onClick ? { onOpen: onClick } : {});

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          p: 0.5,
          borderRadius: 1,
          '&:hover': {
            bgcolor: onClick ? 'action.hover' : undefined,
          },
          cursor: onClick ? 'pointer' : 'default',
        }}
        onClick={onClick}
        role={onClick ? 'button' : undefined}
        tabIndex={onClick ? 0 : undefined}
        onContextMenu={(e) => {
          onContextMenu(e, target);
        }}
        onKeyDown={(e) => {
          onMenuKeyDown(e, target);
          if (onClick && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onClick();
          }
        }}
      >
        {/* State indicator dot */}
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            bgcolor: task.stateColor,
            flexShrink: 0,
          }}
        />

        {/* Slug */}
        <Typography
          variant="caption"
          sx={{
            fontFamily: 'monospace',
            color: 'text.secondary',
            flexShrink: 0,
          }}
        >
          {slug.short}
        </Typography>

        {/* Title */}
        <Typography
          variant="body2"
          {...titleProps}
          sx={{
            flex: 1,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            textDecoration: showCompletionStatus && task.isTerminal ? 'line-through' : 'none',
            color: showCompletionStatus && task.isTerminal ? 'text.disabled' : 'text.primary',
          }}
        >
          <EmojiText text={task.title || 'Untitled Task'} />
        </Typography>

        {/* Completed chip */}
        {showCompletionStatus && task.isTerminal && (
          <Chip label="Done" size="small" color="success" sx={{ height: 20 }} />
        )}

        {/* Remove button */}
        {onRemove && (
          <Tooltip title="Remove">
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onRemove();
              }}
              aria-label="Remove task link"
              sx={{ p: 0.25 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      {menu}
    </>
  );
}
