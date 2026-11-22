/**
 * Task Card Component
 *
 * Displays a task in a card format with state, priority, type, and other metadata.
 * Visually distinct from note cards with task-specific indicators.
 */

import { useClippedTitle } from '../../hooks/useClippedTitle';
import { useNow } from '../../hooks/useNow';
import React from 'react';
import { Box, Typography, Chip, Tooltip } from '@mui/material';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlined';
import { EmojiText } from '../EmojiText/EmojiText';
import { CardTagChips } from '../CardTagChips';
import {
  Warning as BlockedIcon,
  SubdirectoryArrowRight as ChildIcon,
  Folder as FolderIcon,
  PushPin as PushPinIcon,
} from '@mui/icons-material';
import { PriorityIndicator } from './PriorityIndicator';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';
import type { TaskPriority, FormattedSlug } from '@notecove/shared';
import type { TaskFieldVisibilityConfig } from '../../types/electron';

/**
 * Task data for display (subset of TaskCache)
 */
export interface TaskCardData {
  id: string;
  title: string;
  projectSlugPrefix: string;
  slug: FormattedSlug;
  stateId: string;
  stateName: string;
  stateColor: string;
  priority: TaskPriority;
  typeNames: string[];
  hasUncompletedBlockers: boolean;
  childCount: number;
  modified: number;
  /** Whether the task is in a terminal/completed state */
  isTerminal: boolean;
  /** Whether the task is pinned */
  pinned: boolean;
  /** Whether the task has a non-empty description body */
  hasDescription: boolean;
  /** Folder path for display (e.g., "Projects / Work" or "SD Name / Folder") */
  folderPath?: string | null;
  /** Tags associated with this task */
  tags?: { id: string; name: string }[];
  /** Number of comments on this task */
  commentCount?: number;
  /** Assignee identifier (e.g. "@drew", "claude") */
  assigneeId?: string | null;
}

interface TaskCardProps {
  task: TaskCardData;
  selected?: boolean;
  onClick?: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  /** Make the card a keyboard-focusable button (used where the card is the only way to open it) */
  focusable?: boolean;
  onKeyDown?: (event: React.KeyboardEvent) => void;
  /** Which fields to show. Defaults to all visible. */
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

/**
 * Format a relative time string
 */
function formatRelativeTime(timestamp: number, now: number): string {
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

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  selected,
  onClick,
  onDoubleClick,
  onContextMenu,
  focusable = false,
  onKeyDown,
  fieldVisibility = DEFAULT_TASK_FIELD_VISIBILITY,
}) => {
  const titleProps = useClippedTitle<HTMLSpanElement>(task.title || 'Untitled Task');
  const slug = task.slug;
  // Ticks on an interval so the relative modified time below stays fresh while mounted.
  const now = useNow();

  return (
    <Box
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      {...(focusable && {
        role: 'button',
        tabIndex: 0,
        'aria-label': `${task.slug.short} ${task.title}, ${task.stateName}`,
        'aria-pressed': selected ?? false,
        onKeyDown,
      })}
      data-testid={`task-card-${task.id}`}
      data-selected={selected ? 'true' : 'false'}
      sx={{
        position: 'relative',
        padding: 1.5,
        borderRadius: 1,
        border: '1px solid',
        borderColor: selected ? 'primary.main' : 'divider',
        backgroundColor: selected ? 'action.selected' : 'background.paper',
        cursor: 'pointer',
        transition: 'all 0.2s ease',
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        // Reduce opacity for completed tasks
        opacity: task.isTerminal ? 0.6 : 1,
        '&:hover': {
          borderColor: selected ? 'primary.main' : 'action.hover',
          backgroundColor: selected ? 'action.selected' : 'action.hover',
          // Restore opacity on hover for completed tasks
          opacity: 1,
        },
        // Visual distinction from notes: left border accent
        borderLeft: '3px solid',
        borderLeftColor: task.stateColor,
      }}
    >
      {/* Header row: State dot, slug, type, blockers, children */}
      <Box
        data-testid="tc-header-row"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          mb: 0.5,
          flexWrap: 'wrap',
        }}
      >
        {/* State indicator dot */}
        <Tooltip title={task.stateName}>
          <Box
            role="img"
            aria-label={task.stateName}
            data-testid="task-state-dot"
            data-state-id={task.stateId}
            sx={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: task.stateColor,
              flexShrink: 0,
            }}
          />
        </Tooltip>

        {/* Slug badge */}
        {fieldVisibility.slug && slug && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              fontFamily: 'monospace',
              fontSize: '0.7rem',
              letterSpacing: '0.02em',
            }}
          >
            {(task.projectSlugPrefix ?? '').toUpperCase()}-{slug.uniquePrefix}
          </Typography>
        )}

        {/* Description indicator */}
        {task.hasDescription && (
          <Typography
            component="span"
            variant="caption"
            aria-label="Has description"
            sx={{
              color: 'text.secondary',
              fontWeight: 400,
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            *
          </Typography>
        )}

        {/* Type badges */}
        {fieldVisibility.typeBadge &&
          task.typeNames.map((name) => (
            <Chip
              key={name}
              label={name}
              size="small"
              sx={{
                height: 18,
                fontSize: '0.65rem',
                backgroundColor: 'action.disabledBackground',
              }}
            />
          ))}

        {/* Assignee chip */}
        {fieldVisibility.assignee && task.assigneeId && (
          <Chip
            data-testid="tc-assignee"
            label={task.assigneeId}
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
        {fieldVisibility.relationships && task.hasUncompletedBlockers && (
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
        {fieldVisibility.relationships && task.childCount > 0 && (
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

        {/* Comment count badge */}
        {fieldVisibility.discussion && (task.commentCount ?? 0) > 0 && (
          <Tooltip title={`${task.commentCount} comment${task.commentCount !== 1 ? 's' : ''}`}>
            <Box
              aria-label={`${task.commentCount} comment${task.commentCount !== 1 ? 's' : ''}`}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.25,
                color: 'text.secondary',
              }}
            >
              <ChatBubbleOutlineIcon sx={{ fontSize: '0.875rem' }} />
              <Typography variant="caption" sx={{ fontSize: '0.7rem' }}>
                {task.commentCount}
              </Typography>
            </Box>
          </Tooltip>
        )}
      </Box>

      {/* Title */}
      <Box data-testid="tc-title-row" sx={{ display: 'flex', alignItems: 'flex-start', mb: 0.75 }}>
        <Typography
          variant="body2"
          {...titleProps}
          sx={{
            fontWeight: 500,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            lineHeight: 1.4,
            // Strikethrough for completed tasks
            textDecoration: task.isTerminal ? 'line-through' : 'none',
            color: task.isTerminal ? 'text.secondary' : 'inherit',
          }}
        >
          <EmojiText text={task.title || 'Untitled Task'} />
        </Typography>
      </Box>

      {/* Tags */}
      {fieldVisibility.tags && task.tags && task.tags.length > 0 && (
        <Box sx={{ mb: 0.5 }}>
          <CardTagChips tags={task.tags} />
        </Box>
      )}

      {/* Folder path */}
      {fieldVisibility.folderPath && task.folderPath && (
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
            sx={{
              color: 'text.secondary',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {task.folderPath}
          </Typography>
        </Box>
      )}

      {/* Footer: Priority and modified time */}
      {(fieldVisibility.priority || fieldVisibility.modifiedTime) && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          {fieldVisibility.priority ? <PriorityIndicator priority={task.priority} /> : <Box />}

          {fieldVisibility.modifiedTime && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                fontSize: '0.7rem',
              }}
            >
              {formatRelativeTime(task.modified, now)}
            </Typography>
          )}
        </Box>
      )}
    </Box>
  );
};
