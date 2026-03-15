/**
 * Task List Card Component
 *
 * Displays a task in a card format matching the kanban TaskCard layout,
 * with up/down reorder arrows on the right side.
 * Redesigned in Phase 6 to match kanban card visual style.
 */

import React from 'react';
import { Box, Typography, Chip, Tooltip, IconButton } from '@mui/material';
import {
  ArrowUpward,
  ArrowDownward,
  Warning as BlockedIcon,
  SubdirectoryArrowRight as ChildIcon,
  Folder as FolderIcon,
  PushPin as PushPinIcon,
} from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';
import { CardTagChips } from '../CardTagChips';
import { PriorityIndicator } from '../TaskCard/PriorityIndicator';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import type { TaskCache, StateConfig } from '../../types/electron';

interface TaskListCardProps {
  task: TaskCache;
  state?: StateConfig;
  isSelected: boolean;
  isCompleted: boolean;
  onSelect: () => void;
  onDoubleClick: () => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** Tags associated with this task */
  tags?: { id: string; name: string }[];
  /** Folder path for display */
  folderPath?: string | null;
}

/**
 * Format a relative time string
 */
function formatRelativeTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;

  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;

  const date = new Date(timestamp);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const TaskListCard: React.FC<TaskListCardProps> = ({
  task,
  state,
  isSelected,
  isCompleted,
  onSelect,
  onDoubleClick,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
  tags,
  folderPath,
}) => {
  const slug = formatTaskSlug(task.projectSlugPrefix, task.id, MIN_UNIQUE_PREFIX_LENGTH);
  const title = task.title || 'Untitled Task';
  const hasDescription = (task.contentPreview || '').trim() !== '';

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'stretch',
        mb: 1,
      }}
    >
      {/* Card content — matches kanban TaskCard layout */}
      <Box
        onClick={onSelect}
        onDoubleClick={onDoubleClick}
        data-testid="task-card"
        sx={{
          flex: 1,
          position: 'relative',
          padding: 1.5,
          borderRadius: 1,
          border: '1px solid',
          borderColor: isSelected ? 'primary.main' : 'divider',
          backgroundColor: isSelected ? 'action.selected' : 'background.paper',
          cursor: 'pointer',
          transition: 'all 0.2s ease',
          opacity: isCompleted ? 0.6 : 1,
          '&:hover': {
            borderColor: isSelected ? 'primary.main' : 'action.hover',
            backgroundColor: isSelected ? 'action.selected' : 'action.hover',
            opacity: 1,
          },
          borderLeft: '3px solid',
          borderLeftColor: state?.color ?? '#888888',
        }}
      >
        {/* Header row: State dot, slug, type, pin, spacer, blockers, children */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            mb: 0.5,
            flexWrap: 'wrap',
          }}
        >
          {/* State indicator dot */}
          <Tooltip title={state?.name ?? 'Unknown'}>
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: state?.color ?? '#888888',
                flexShrink: 0,
              }}
            />
          </Tooltip>

          {/* Slug badge */}
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              fontFamily: 'monospace',
              fontSize: '0.7rem',
              letterSpacing: '0.02em',
            }}
          >
            {slug.short}
          </Typography>

          {/* Type badge */}
          {task.typeName && (
            <Chip
              label={task.typeName}
              size="small"
              sx={{
                height: 18,
                fontSize: '0.65rem',
                backgroundColor: 'action.disabledBackground',
              }}
            />
          )}

          {/* Pin indicator */}
          {task.pinned && (
            <Tooltip title="Pinned">
              <PushPinIcon
                sx={{
                  fontSize: '0.875rem',
                  color: 'primary.main',
                }}
              />
            </Tooltip>
          )}

          {/* Spacer */}
          <Box sx={{ flex: 1 }} />

          {/* Blocked indicator */}
          {task.hasUncompletedBlockers && (
            <Tooltip title="Has uncompleted blockers">
              <BlockedIcon
                aria-label="Has uncompleted blockers"
                sx={{
                  fontSize: '1rem',
                  color: 'warning.main',
                }}
              />
            </Tooltip>
          )}

          {/* Child count badge */}
          {task.childCount > 0 && (
            <Tooltip title={`${task.childCount} subtask${task.childCount !== 1 ? 's' : ''}`}>
              <Box
                aria-label={`${task.childCount} subtask${task.childCount !== 1 ? 's' : ''}`}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.25,
                  color: 'text.secondary',
                }}
              >
                <ChildIcon sx={{ fontSize: '0.875rem' }} />
                <Typography variant="caption" sx={{ fontSize: '0.7rem' }}>
                  {task.childCount}
                </Typography>
              </Box>
            </Tooltip>
          )}
        </Box>

        {/* Title */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', mb: 0.75 }}>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 500,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              lineHeight: 1.4,
              textDecoration: isCompleted ? 'line-through' : 'none',
              color: isCompleted ? 'text.secondary' : 'inherit',
            }}
          >
            <EmojiText text={title} />
          </Typography>
          {hasDescription && (
            <Typography
              component="span"
              variant="body2"
              aria-label="Has description"
              sx={{
                color: 'text.secondary',
                fontWeight: 400,
                lineHeight: 1.4,
                flexShrink: 0,
                ml: 0.5,
              }}
            >
              *
            </Typography>
          )}
        </Box>

        {/* Tags */}
        {tags && tags.length > 0 && (
          <Box sx={{ mb: 0.5 }}>
            <CardTagChips tags={tags} />
          </Box>
        )}

        {/* Folder path */}
        {folderPath && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              mb: 0.5,
            }}
          >
            <FolderIcon
              sx={{
                fontSize: '0.875rem',
                color: 'text.secondary',
              }}
            />
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {folderPath}
            </Typography>
          </Box>
        )}

        {/* Footer: Priority and modified time */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <PriorityIndicator priority={task.priority} />

          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              fontSize: '0.7rem',
            }}
          >
            {formatRelativeTime(task.modified)}
          </Typography>
        </Box>
      </Box>

      {/* Reorder controls — to the right of the card */}
      {(onMoveUp || onMoveDown) && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 0.5,
            ml: 0.5,
          }}
        >
          <IconButton
            size="small"
            onClick={(e) => {
              e.stopPropagation();
              onMoveUp?.();
            }}
            disabled={!canMoveUp}
            aria-label="Move task up"
            sx={{ padding: 0.5 }}
          >
            <ArrowUpward fontSize="small" />
          </IconButton>
          <IconButton
            size="small"
            onClick={(e) => {
              e.stopPropagation();
              onMoveDown?.();
            }}
            disabled={!canMoveDown}
            aria-label="Move task down"
            sx={{ padding: 0.5 }}
          >
            <ArrowDownward fontSize="small" />
          </IconButton>
        </Box>
      )}
    </Box>
  );
};
