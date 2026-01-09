/**
 * Task Detail Header
 *
 * Displays task slug, timestamps, and close button.
 */

import { useState } from 'react';
import { Box, Typography, IconButton, Tooltip, Snackbar } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import type { TaskCache, ProjectCache } from '../../types/electron';

interface TaskDetailHeaderProps {
  task: TaskCache;
  project: ProjectCache | null;
  onClose?: (() => void) | undefined;
}

/**
 * Format task slug for display
 */
function formatTaskSlug(task: TaskCache): { full: string; short: string } {
  const shortId = task.id.substring(0, 7);
  const full = `${task.projectSlugPrefix}-${shortId}`;
  const short = full;
  return { full, short };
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

export function TaskDetailHeader({ task, project, onClose }: TaskDetailHeaderProps) {
  const [showCopied, setShowCopied] = useState(false);
  const slug = formatTaskSlug(task);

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
            {slug.full}
          </Typography>
          <Tooltip title="Copy slug">
            <IconButton size="small" onClick={handleCopySlug} aria-label="Copy slug">
              <ContentCopyIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
        {onClose && (
          <IconButton size="small" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </IconButton>
        )}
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
    </Box>
  );
}
