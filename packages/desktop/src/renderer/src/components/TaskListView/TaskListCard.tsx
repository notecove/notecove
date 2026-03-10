/**
 * Task List Card Component
 *
 * Enhanced task card for list view with description preview.
 * Phase 5: List View Implementation
 */

import React from 'react';
import { Box, Card, CardContent, Typography, Chip, IconButton } from '@mui/material';
import { ArrowUpward, ArrowDownward, PushPin as PushPinIcon } from '@mui/icons-material';
import { formatTaskSlug, MIN_UNIQUE_PREFIX_LENGTH } from '@notecove/shared';
import { EmojiText } from '../EmojiText/EmojiText';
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
}) => {
  const slug = formatTaskSlug(task.projectSlugPrefix, task.id, MIN_UNIQUE_PREFIX_LENGTH);
  const title = task.title || 'Untitled task';

  return (
    <Card
      onClick={onSelect}
      onDoubleClick={onDoubleClick}
      data-testid="task-card"
      sx={{
        mb: 1,
        cursor: 'pointer',
        backgroundColor: isSelected ? 'action.selected' : 'background.paper',
        borderLeft: isSelected ? '4px solid' : '1px solid',
        borderTop: '1px solid',
        borderRight: '1px solid',
        borderBottom: '1px solid',
        borderColor: isSelected ? 'primary.main' : 'divider',
        transition: 'all 0.2s',
        '&:hover': {
          backgroundColor: isSelected ? 'action.selected' : 'action.hover',
        },
      }}
    >
      <CardContent
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          gap: 1.5,
          p: 1,
          '&:last-child': { pb: 1 },
        }}
      >
        {/* Task content */}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {/* Slug, Pin, and Title */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Typography
              variant="caption"
              sx={{
                fontFamily: 'monospace',
                color: 'text.secondary',
                fontWeight: 500,
              }}
            >
              {slug.short}
            </Typography>
            {task.pinned && (
              <PushPinIcon
                sx={{
                  fontSize: '0.875rem',
                  color: 'primary.main',
                }}
              />
            )}
            <Typography
              variant="body1"
              sx={{
                fontWeight: isCompleted ? 'normal' : 500,
                textDecoration: isCompleted ? 'line-through' : 'none',
                color: isCompleted ? 'text.disabled' : 'text.primary',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              <EmojiText text={title} />
              {(task.contentPreview || '').trim() !== '' && (
                <Typography
                  component="span"
                  aria-label="Has description"
                  sx={{
                    color: 'text.secondary',
                    ml: 0.5,
                    fontWeight: 400,
                  }}
                >
                  *
                </Typography>
              )}
            </Typography>
          </Box>

          {/* Metadata row */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 0.5 }}>
            {/* State chip */}
            {state && (
              <Chip
                label={state.name}
                size="small"
                sx={{
                  height: 20,
                  fontSize: '0.7rem',
                  backgroundColor: state.color || 'action.selected',
                  color: 'text.primary',
                }}
              />
            )}

            {/* Priority indicator */}
            {task.priority && task.priority !== 3 && (
              <Chip
                label={`P${task.priority}`}
                size="small"
                sx={{
                  height: 20,
                  fontSize: '0.7rem',
                  backgroundColor:
                    task.priority <= 2
                      ? 'error.main'
                      : task.priority >= 4
                        ? 'info.main'
                        : 'default',
                  color: task.priority <= 2 || task.priority >= 4 ? 'white' : 'text.primary',
                }}
              />
            )}

            {/* Type indicator */}
            {task.typeName && (
              <Chip
                label={task.typeName}
                size="small"
                variant="outlined"
                sx={{
                  height: 20,
                  fontSize: '0.7rem',
                }}
              />
            )}
          </Box>
        </Box>

        {/* Reorder controls */}
        {(onMoveUp || onMoveDown) && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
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
      </CardContent>
    </Card>
  );
};
