/**
 * TaskLinkUnfurlCard
 *
 * Trimmed, read-only card shown in place of a task-link chip when unfurled
 * (GH #57). Reuses TaskCard's field rendering (slug, title, state, priority,
 * type, tags, pinned, folder path) but excludes relationships
 * (parent/child/blocker links) and comments, since this is a single-task,
 * read-only view with no navigation to related tasks.
 *
 * Header fields use non-heading markup (Typography variant="body2", not an
 * h1-h6) so the card is never picked up by the editor's own heading/outline
 * extraction or the screenreader heading-order audit.
 */

import React from 'react';
import { Box, Typography, Chip, Tooltip, Button } from '@mui/material';
import { Folder as FolderIcon, PushPin as PushPinIcon } from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';
import { CardTagChips } from '../CardTagChips';
import { PriorityIndicator } from '../TaskCard/PriorityIndicator';
import type { TaskCardData } from '../TaskCard/TaskCard';
import { TaskUnfurlBodyEditor } from './TaskUnfurlBodyEditor';

export interface TaskLinkUnfurlCardProps {
  /** null means the linked task has been deleted or could not be found. */
  task: TaskCardData | null;
  taskId: string;
  onGoToTicket: () => void;
  onCollapse: () => void;
}

// These buttons are rendered as a widget decoration inside ProseMirror's own
// DOM (view.dom). A native <button>'s Enter-activates-click behavior is
// triggered by the browser only after the keydown event has finished
// bubbling, and ProseMirror's own keymap (e.g. StarterKit's Enter handler)
// intercepts that bubbling keydown first and calls preventDefault() on it -
// silently swallowing the keypress before the browser can synthesize the
// click. Stopping propagation here keeps the event from ever reaching
// ProseMirror's view-level handler, so native button activation proceeds.
const stopKeyDownPropagation = (event: React.KeyboardEvent): void => {
  event.stopPropagation();
};

export const TaskLinkUnfurlCard: React.FC<TaskLinkUnfurlCardProps> = ({
  task,
  taskId,
  onGoToTicket,
  onCollapse,
}) => {
  if (!task) {
    return (
      <Box
        role="group"
        aria-label="Deleted task"
        contentEditable={false}
        data-testid="task-link-unfurl-card"
        data-deleted="true"
        sx={{
          p: 1.5,
          borderRadius: 1,
          border: '1px solid',
          borderColor: 'divider',
          backgroundColor: 'background.paper',
          borderLeft: '3px solid',
          borderLeftColor: 'text.disabled',
        }}
      >
        <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
          This task has been deleted.
        </Typography>
        <Button
          size="small"
          onClick={onCollapse}
          onKeyDown={stopKeyDownPropagation}
          aria-expanded="true"
        >
          Collapse
        </Button>
      </Box>
    );
  }

  return (
    <Box
      role="group"
      aria-label={`Unfurled task: ${task.title}`}
      contentEditable={false}
      data-testid="task-link-unfurl-card"
      sx={{
        p: 1.5,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        backgroundColor: 'background.paper',
        borderLeft: '3px solid',
        borderLeftColor: task.stateColor,
      }}
    >
      <Box
        data-testid="tluc-header-row"
        sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5, flexWrap: 'wrap' }}
      >
        <Tooltip title={task.stateName}>
          <Box
            role="img"
            aria-label={task.stateName}
            data-testid="task-state-dot"
            sx={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              backgroundColor: task.stateColor,
              flexShrink: 0,
            }}
          />
        </Tooltip>

        {task.slug && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              fontFamily: 'monospace',
              fontSize: '0.7rem',
              letterSpacing: '0.02em',
            }}
          >
            {(task.projectSlugPrefix ?? '').toUpperCase()}-{task.slug.uniquePrefix}
          </Typography>
        )}

        {task.typeNames.map((name) => (
          <Chip
            key={name}
            label={name}
            size="small"
            sx={{ height: 18, fontSize: '0.65rem', backgroundColor: 'action.disabledBackground' }}
          />
        ))}

        {task.pinned && (
          <Tooltip title="Pinned">
            <PushPinIcon sx={{ fontSize: '0.875rem', color: 'primary.main' }} />
          </Tooltip>
        )}
      </Box>

      <Box data-testid="tluc-title-row" sx={{ mb: 0.75 }}>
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
          }}
        >
          <EmojiText text={task.title || 'Untitled Task'} />
        </Typography>
      </Box>

      <Box sx={{ mb: 0.75 }}>
        <TaskUnfurlBodyEditor taskId={taskId} />
      </Box>

      {task.tags && task.tags.length > 0 && (
        <Box sx={{ mb: 0.5 }}>
          <CardTagChips tags={task.tags} />
        </Box>
      )}

      {task.folderPath && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
          <FolderIcon sx={{ fontSize: '0.875rem', color: 'text.secondary' }} />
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

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <PriorityIndicator priority={task.priority} />
      </Box>

      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button
          size="small"
          variant="outlined"
          onClick={onGoToTicket}
          onKeyDown={stopKeyDownPropagation}
        >
          Go to ticket
        </Button>
        <Button
          size="small"
          onClick={onCollapse}
          onKeyDown={stopKeyDownPropagation}
          aria-expanded="true"
        >
          Collapse
        </Button>
      </Box>
    </Box>
  );
};
