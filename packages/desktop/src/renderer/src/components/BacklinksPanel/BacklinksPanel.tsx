/**
 * Backlinks Panel Component
 *
 * Displays notes and tasks that link to the current note in a right sidebar.
 * Task backlinks show their project slug prefix colored by state.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Box, Typography, IconButton, Chip, CircularProgress } from '@mui/material';
import { Link as LinkIcon, Close as CloseIcon } from '@mui/icons-material';
import type { BacklinkListItem } from '../../types/electron';

interface BacklinksPanelProps {
  noteId: string | null;
  onClose: () => void;
  onNavigateToNote: (noteId: string) => void;
  onTaskClick: (taskId: string) => void;
}

export const BacklinksPanel: React.FC<BacklinksPanelProps> = ({
  noteId,
  onClose,
  onNavigateToNote,
  onTaskClick,
}) => {
  const [backlinks, setBacklinks] = useState<BacklinkListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadBacklinks = useCallback(async () => {
    if (!noteId) {
      setBacklinks([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const items = await window.electronAPI.link.getBacklinksEnriched(noteId);
      setBacklinks(items);
    } catch (err) {
      console.error('[BacklinksPanel] Failed to load backlinks:', err);
      setBacklinks([]);
    } finally {
      setLoading(false);
    }
  }, [noteId]);

  useEffect(() => {
    void loadBacklinks();
  }, [loadBacklinks]);

  const handleItemClick = (item: BacklinkListItem) => {
    if (item.task) {
      onTaskClick(item.id);
    } else {
      onNavigateToNote(item.id);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: 2,
          py: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <LinkIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
          <Typography variant="subtitle2" fontWeight={600}>
            Backlinks
          </Typography>
          {backlinks.length > 0 && (
            <Chip label={backlinks.length} size="small" sx={{ height: 20, minWidth: 20 }} />
          )}
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="Close backlinks">
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {/* Backlinks list */}
      <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
        {backlinks.length === 0 ? (
          <Box sx={{ p: 2, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              No other notes link to this note.
            </Typography>
          </Box>
        ) : (
          backlinks.map((item) => (
            <Box
              key={item.id}
              onClick={() => handleItemClick(item)}
              sx={{
                p: 1.5,
                mb: 0.5,
                borderRadius: 1,
                cursor: 'pointer',
                '&:hover': {
                  backgroundColor: 'action.hover',
                },
              }}
            >
              {/* Task slug chip */}
              {item.task && (
                <Chip
                  label={item.task.projectSlugPrefix}
                  size="small"
                  sx={{
                    height: 18,
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    backgroundColor: item.task.stateColor,
                    color: '#fff',
                    mb: 0.5,
                    mr: 0.5,
                  }}
                />
              )}
              <Typography
                variant="body2"
                fontWeight={500}
                sx={{
                  display: item.task ? 'inline' : 'block',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {item.title}
              </Typography>
              {!item.task && item.contentPreview && (
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                    mt: 0.25,
                  }}
                >
                  {item.contentPreview}
                </Typography>
              )}
            </Box>
          ))
        )}
      </Box>
    </Box>
  );
};
