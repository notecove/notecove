/**
 * Task Link Preview Card Component
 *
 * Displays a preview card for a task link when clicked.
 * Shows task details with state coloring and an "Open Task" button.
 */

import type { JSX } from 'react';
import { Box, Typography, Button, CircularProgress, Chip, Divider } from '@mui/material';
import { EmojiText } from '../EmojiText/EmojiText';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';
import BlockIcon from '@mui/icons-material/Block';
import type { TaskCache } from '../../types/electron';

export interface TaskLinkPreviewProps {
  /** The task data (null if loading or not found) */
  task: TaskCache | null;
  /** The task slug to display (e.g., "auth-abc") */
  slug: string;
  /** Whether the task data is currently loading */
  isLoading?: boolean;
  /** Callback when "Open Task" button is clicked */
  onOpenTask: (taskId: string) => void;
  /** Callback to close the preview */
  onClose: () => void;
}

/**
 * Priority label mapping
 */
function getPriorityLabel(priority: number | null): string | null {
  if (priority === null) return null;
  return `P${priority}`;
}

/**
 * TaskLinkPreviewCard displays task details in a floating popup
 */
export function TaskLinkPreviewCard({
  task,
  slug,
  isLoading = false,
  onOpenTask,
  onClose,
}: TaskLinkPreviewProps): JSX.Element {
  const handleOpenTask = (): void => {
    if (task) {
      onOpenTask(task.id);
      onClose();
    }
  };

  return (
    <Box
      sx={{
        width: 320,
        maxWidth: '90vw',
        bgcolor: 'background.paper',
        borderRadius: 1,
        boxShadow: 3,
        overflow: 'hidden',
      }}
    >
      {/* Header with slug and state */}
      <Box
        sx={{
          px: 2,
          py: 1.5,
          bgcolor: task?.stateColor ? `${task.stateColor}15` : 'action.hover',
          borderBottom: 1,
          borderColor: 'divider',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
        }}
      >
        <Typography
          variant="subtitle2"
          sx={{
            fontFamily: 'monospace',
            fontWeight: 600,
            color: 'text.secondary',
          }}
        >
          {slug}
        </Typography>
        {task && (
          <Chip
            label={task.stateName}
            size="small"
            sx={{
              color: task.stateColor,
              borderColor: task.stateColor,
              bgcolor: `${task.stateColor}20`,
              fontWeight: 500,
              height: 24,
            }}
            variant="outlined"
          />
        )}
      </Box>

      {/* Content */}
      <Box sx={{ px: 2, py: 1.5 }}>
        {isLoading ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2 }}>
            <CircularProgress size={20} />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Loading task...
            </Typography>
          </Box>
        ) : task ? (
          <>
            {/* Title */}
            <Typography
              variant="body1"
              sx={{
                fontWeight: 500,
                mb: 1,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              <EmojiText text={task.title} />
            </Typography>

            {/* Metadata row */}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 1 }}>
              {task.typeNames.map((name: string) => (
                <Chip
                  key={name}
                  label={name}
                  size="small"
                  variant="outlined"
                  sx={{ height: 22, fontSize: '0.75rem' }}
                />
              ))}
              {getPriorityLabel(task.priority) && (
                <Chip
                  label={getPriorityLabel(task.priority)}
                  size="small"
                  variant="outlined"
                  sx={{ height: 22, fontSize: '0.75rem' }}
                />
              )}
              {task.childCount > 0 && (
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    alignSelf: 'center',
                  }}
                >
                  {task.childCount} subtask{task.childCount !== 1 ? 's' : ''}
                </Typography>
              )}
            </Box>

            {/* Blocker warning */}
            {task.hasUncompletedBlockers && (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  color: 'warning.main',
                  mb: 1,
                }}
              >
                <BlockIcon sx={{ fontSize: 16 }} />
                <Typography variant="caption">This task is blocked</Typography>
              </Box>
            )}

            {/* Content preview */}
            {task.contentPreview && (
              <>
                <Divider sx={{ my: 1 }} />
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                    display: '-webkit-box',
                    WebkitLineClamp: 3,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    fontSize: '0.8rem',
                  }}
                >
                  {task.contentPreview}
                </Typography>
              </>
            )}
          </>
        ) : (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2, color: 'error.main' }}>
            <ErrorOutlineIcon sx={{ fontSize: 20 }} />
            <Typography variant="body2">Task not found</Typography>
          </Box>
        )}
      </Box>

      {/* Actions */}
      <Divider />
      <Box sx={{ px: 2, py: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          variant="contained"
          size="small"
          startIcon={<OpenInNewIcon />}
          onClick={handleOpenTask}
          disabled={!task}
        >
          Open Task
        </Button>
      </Box>
    </Box>
  );
}
