/**
 * HistorySessionList
 *
 * Left sidebar of the full-window history overlay. Shows editing sessions in
 * reverse-chronological order, each optionally decorated with revision-tag badges.
 */

import React, { useMemo, useState } from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Typography,
  Chip,
  TextField,
  IconButton,
  Tooltip,
} from '@mui/material';
import LabelIcon from '@mui/icons-material/Label';
import CloseIcon from '@mui/icons-material/Close';
import { format } from 'date-fns';
import { TimelineBuilder, type SubBatch } from '@shared/history/timeline-builder';

interface RevisionTag {
  id: string;
  name: string;
  stateVector: Uint8Array;
  createdAt: number;
  historyTimestamp?: number;
}

interface HistorySession {
  id: string;
  startTime: number;
  endTime: number;
  updateCount: number;
  instanceIds: string[];
  updates: {
    instanceId: string;
    timestamp: number;
    sequence: number;
    data: Uint8Array;
  }[];
  tags: RevisionTag[];
}

interface HistorySessionListProps {
  sessions: HistorySession[];
  selectedSession: HistorySession | null;
  onSessionSelect: (session: HistorySession) => void;
  /** Called when a sub-batch within a session is selected */
  onBatchSelect?: (batch: SubBatch, session: HistorySession) => void;
  noteId?: string;
  /** Called after a tag rename or delete so the parent can refresh */
  onTagMutated?: () => void;
  /** Called when the user clicks a tag chip to navigate to that point */
  onTagClick?: (tag: RevisionTag, session: HistorySession) => void;
}

function formatSessionLabel(timestamp: number): { primary: string; secondary: string } {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();

  const primary = isToday ? 'Today' : isYesterday ? 'Yesterday' : format(date, 'MMM d, yyyy');
  const secondary = format(date, 'h:mm a');
  return { primary, secondary };
}

function formatDuration(startMs: number, endMs: number): string {
  const s = Math.floor((endMs - startMs) / 1000);
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}h ${m % 60}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

export const HistorySessionList: React.FC<HistorySessionListProps> = ({
  sessions,
  selectedSession,
  onSessionSelect,
  onBatchSelect,
  noteId,
  onTagMutated,
  onTagClick,
}) => {
  // editingTagId: which tag badge is currently being renamed
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editingTagName, setEditingTagName] = useState('');
  const [hoveringTagId, setHoveringTagId] = useState<string | null>(null);
  // Track the currently selected batch index within the selected session
  const [selectedBatchIndex, setSelectedBatchIndex] = useState<number | null>(null);

  // Compute sub-batches for each session (memoized to avoid recomputing on every render)
  const sessionBatches = useMemo(() => {
    const map = new Map<string, SubBatch[]>();
    for (const session of sessions) {
      map.set(session.id, TimelineBuilder.groupIntoBatches(session));
    }
    return map;
  }, [sessions]);

  const commitTagRename = async (tagId: string): Promise<void> => {
    if (!noteId || !editingTagName.trim()) {
      setEditingTagId(null);
      return;
    }
    try {
      await window.electronAPI.history.updateTag(noteId, tagId, editingTagName.trim());
      onTagMutated?.();
    } catch {
      // ignore
    } finally {
      setEditingTagId(null);
    }
  };

  const deleteTag = async (tagId: string): Promise<void> => {
    if (!noteId) return;
    try {
      await window.electronAPI.history.deleteTag(noteId, tagId);
      onTagMutated?.();
    } catch {
      // ignore
    }
  };
  if (sessions.length === 0) {
    return (
      <Box sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          No sessions found
        </Typography>
      </Box>
    );
  }

  const sorted = [...sessions].sort((a, b) => b.startTime - a.startTime);

  return (
    <List data-testid="history-session-list" sx={{ p: 0 }}>
      {sorted.map((session) => {
        const isSelected = selectedSession?.id === session.id;
        const { primary, secondary } = formatSessionLabel(session.startTime);
        const duration = formatDuration(session.startTime, session.endTime);
        const batches = sessionBatches.get(session.id) ?? [];
        const hasMultipleBatches = batches.length > 1;

        return (
          <React.Fragment key={session.id}>
            <ListItem disablePadding>
              <ListItemButton
                data-testid="history-session-item"
                selected={isSelected}
                onClick={() => {
                  setSelectedBatchIndex(null);
                  onSessionSelect(session);
                }}
                sx={{
                  py: 1.5,
                  px: 2,
                  borderBottom: isSelected && hasMultipleBatches ? 0 : 1,
                  borderColor: 'divider',
                  '&.Mui-selected': {
                    bgcolor: 'action.selected',
                    '&:hover': { bgcolor: 'action.selected' },
                  },
                }}
              >
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                      <Typography
                        variant="body2"
                        sx={{
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        {primary}
                      </Typography>
                      {session.instanceIds.length > 1 && (
                        <Chip
                          label={`${session.instanceIds.length} devices`}
                          size="small"
                          sx={{ height: 18, fontSize: '0.65rem' }}
                        />
                      )}
                    </Box>
                  }
                  secondary={
                    <Box sx={{ mt: 0.5 }}>
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                          display: 'block',
                        }}
                      >
                        {secondary}
                      </Typography>
                      <Typography
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                          display: 'block',
                        }}
                      >
                        {duration} · {session.updateCount}{' '}
                        {session.updateCount === 1 ? 'update' : 'updates'}
                        {hasMultipleBatches && ` · ${batches.length} batches`}
                      </Typography>
                      {/* Tag badges */}
                      {session.tags.length > 0 && (
                        <Box sx={{ mt: 0.5, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                          {session.tags.map((tag) =>
                            editingTagId === tag.id ? (
                              // Inline rename input
                              <Box
                                key={tag.id}
                                sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <TextField
                                  size="small"
                                  value={editingTagName}
                                  onChange={(e) => setEditingTagName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void commitTagRename(tag.id);
                                    if (e.key === 'Escape') setEditingTagId(null);
                                  }}
                                  onBlur={() => void commitTagRename(tag.id)}
                                  slotProps={{
                                    htmlInput: { 'data-testid': 'history-tag-rename-input' },
                                  }}
                                  sx={{ '& input': { py: 0.25, fontSize: '0.7rem' }, width: 100 }}
                                  // Opened by a user action; moving focus to the field is the expected behavior
                                  // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                                  autoFocus
                                />
                              </Box>
                            ) : (
                              // Normal badge with hover controls
                              <Box
                                key={tag.id}
                                sx={{
                                  position: 'relative',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                }}
                                onMouseEnter={() => setHoveringTagId(tag.id)}
                                onMouseLeave={() => setHoveringTagId(null)}
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Chip
                                  data-testid="history-tag-badge"
                                  icon={<LabelIcon sx={{ fontSize: '0.7rem !important' }} />}
                                  label={tag.name}
                                  size="small"
                                  color="primary"
                                  variant="outlined"
                                  onClick={() => {
                                    onTagClick?.(tag, session);
                                  }}
                                  onDoubleClick={() => {
                                    setEditingTagId(tag.id);
                                    setEditingTagName(tag.name);
                                  }}
                                  sx={{ height: 20, fontSize: '0.65rem', cursor: 'pointer' }}
                                />
                                {hoveringTagId === tag.id && (
                                  <Tooltip title="Delete tag">
                                    <IconButton
                                      data-testid="history-tag-delete-btn"
                                      size="small"
                                      onClick={() => void deleteTag(tag.id)}
                                      sx={{
                                        position: 'absolute',
                                        right: -10,
                                        top: -10,
                                        width: 14,
                                        height: 14,
                                        bgcolor: 'error.main',
                                        color: 'white',
                                        '&:hover': { bgcolor: 'error.dark' },
                                      }}
                                    >
                                      <CloseIcon sx={{ fontSize: '0.5rem' }} />
                                    </IconButton>
                                  </Tooltip>
                                )}
                              </Box>
                            )
                          )}
                        </Box>
                      )}
                    </Box>
                  }
                />
              </ListItemButton>
            </ListItem>

            {/* Sub-batch items: shown when session is selected and has multiple batches */}
            {isSelected &&
              hasMultipleBatches &&
              batches.map((batch) => (
                <ListItem key={`${session.id}-batch-${batch.index}`} disablePadding>
                  <ListItemButton
                    data-testid="history-batch-item"
                    selected={selectedBatchIndex === batch.index}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedBatchIndex(batch.index);
                      onBatchSelect?.(batch, session);
                    }}
                    sx={{
                      py: 0.75,
                      pl: 4,
                      pr: 2,
                      borderBottom: 1,
                      borderColor: 'divider',
                      bgcolor:
                        selectedBatchIndex === batch.index ? 'action.selected' : 'action.hover',
                      '&.Mui-selected': {
                        bgcolor: 'action.selected',
                        '&:hover': { bgcolor: 'action.selected' },
                      },
                    }}
                  >
                    <ListItemText
                      primary={
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                            display: 'block',
                          }}
                        >
                          {format(batch.startTime, 'h:mm:ss a')}
                          {batch.startTime !== batch.endTime &&
                            ` – ${format(batch.endTime, 'h:mm:ss a')}`}
                        </Typography>
                      }
                      secondary={
                        <Typography
                          variant="caption"
                          sx={{
                            color: 'text.secondary',
                            display: 'block',
                            fontSize: '0.65rem',
                          }}
                        >
                          {batch.updates.length} {batch.updates.length === 1 ? 'update' : 'updates'}
                        </Typography>
                      }
                    />
                  </ListItemButton>
                </ListItem>
              ))}
          </React.Fragment>
        );
      })}
    </List>
  );
};
