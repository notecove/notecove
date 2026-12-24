/**
 * HistoryView
 *
 * Full-window history overlay. Opens over the entire application (not just
 * the editor panel) and replaces the previous 600 px Drawer implementation.
 *
 * Layout:
 *   ┌─────────────────────────────────────────────┐
 *   │  Toolbar (title, close)                     │
 *   ├─────────────────────────────────────────────┤
 *   │  SessionList (260px)  │  Detail/Diff pane   │
 *   └─────────────────────────────────────────────┘
 *
 * Keyboard: Escape closes the overlay.
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Box, Typography, IconButton, CircularProgress, Alert, Divider, Chip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import { format } from 'date-fns';
import { HistorySessionList } from './HistorySessionList';
import { HistoryPreviewPane } from './HistoryPreviewPane';
import { HistoryDiffView } from './HistoryDiffView';
import type { SubBatch } from '@shared/history/timeline-builder';
import type { StateConfig, TypeConfig } from '../../types/electron';

// ---------------------------------------------------------------------------
// Types (mirrors the global renderer type declarations)
// ---------------------------------------------------------------------------

interface RevisionTagLocal {
  id: string;
  name: string;
  stateVector: Uint8Array;
  createdAt: number;
  historyTimestamp?: number;
}

interface HistorySessionLocal {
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
  tags: RevisionTagLocal[];
}

interface HistoryStats {
  totalUpdates: number;
  totalSessions: number;
  firstEdit: number | null;
  lastEdit: number | null;
  instanceCount: number;
  instances: string[];
}

/** Comparison anchor: marks a specific timestamp for the diff starting point. */
interface CompareAnchor {
  timestamp: number;
}

/** When set, drives the diff view between two timestamps. */
interface DiffPoints {
  from: number;
  to: number;
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

interface HistoryViewProps {
  noteId: string;
  noteTitle: string;
  onClose: () => void;
  /** When true, hides controls that don't apply to tasks (e.g. Duplicate) */
  isTask?: boolean;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  noteId,
  noteTitle,
  onClose,
  isTask = false,
}) => {
  const [sessions, setSessions] = useState<HistorySessionLocal[]>([]);
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [selectedSession, setSelectedSession] = useState<HistorySessionLocal | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // jumpToTimestamp: when a tag is clicked, jump the preview pane scrubber to this timestamp
  const [jumpToTimestamp, setJumpToTimestamp] = useState<number | undefined>();

  // When a sub-batch is selected, the scrubber is scoped to just that batch's updates.
  // null means show the full session (no batch scoping).
  const [selectedBatch, setSelectedBatch] = useState<SubBatch | null>(null);

  // Compare anchor: set when user clicks "Compare" on a position.
  // After setting, user navigates elsewhere, then clicks "Diff with [anchor time]".
  const [compareAnchor, setCompareAnchor] = useState<CompareAnchor | null>(null);
  // When set, show the diff view between these two timestamps.
  const [diffPoints, setDiffPoints] = useState<DiffPoints | null>(null);

  // Project states/types for task metadata display in the preview pane
  const [taskStates, setTaskStates] = useState<StateConfig[]>([]);
  const [taskTypes, setTaskTypes] = useState<TypeConfig[]>([]);

  // Reload counter — bumped after tag mutations to re-fetch the timeline
  const [reloadToken, setReloadToken] = useState(0);
  const refreshTimeline = useCallback(() => {
    setReloadToken((t) => t + 1);
  }, []);

  // Load timeline on mount / note change / tag mutation
  useEffect(() => {
    const load = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const [timeline, historyStats] = await Promise.all([
          window.electronAPI.history.getTimeline(noteId),
          window.electronAPI.history.getStats(noteId),
        ]);
        const localTimeline = timeline as unknown as HistorySessionLocal[];
        setSessions(localTimeline);
        setStats(historyStats);
        // Auto-select most recent session (only on first load)
        if (localTimeline.length > 0 && selectedSession === null) {
          setSelectedSession(localTimeline[localTimeline.length - 1] ?? null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load history');
      } finally {
        setLoading(false);
      }
    };
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reloadToken intentionally triggers reload
  }, [noteId, reloadToken]);

  // Fetch task project states/types for metadata display in the preview pane
  useEffect(() => {
    if (!isTask) return;
    const load = async (): Promise<void> => {
      try {
        const task = await window.electronAPI.task.get(noteId);
        if (!task?.projectId) return;
        const [states, types] = await Promise.all([
          window.electronAPI.project.getStates(task.projectId),
          window.electronAPI.project.getTypes(task.projectId),
        ]);
        setTaskStates(states);
        setTaskTypes(types);
      } catch {
        // Non-critical: metadata labels will fall back to raw IDs
      }
    };
    void load();
  }, [isTask, noteId]);

  // Escape key closes the overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const handleRestore = useCallback(
    async (timestamp: number): Promise<void> => {
      await window.electronAPI.history.restoreAt(noteId, { timestamp });
      onClose();
    },
    [noteId, onClose]
  );

  const handleDuplicate = useCallback(
    async (timestamp: number): Promise<void> => {
      await window.electronAPI.history.duplicateAtPoint(noteId, { timestamp }, '(Copy)');
      onClose();
    },
    [noteId, onClose]
  );

  // When a batch is selected, create a scoped session with just that batch's updates.
  // This makes the scrubber operate within the batch rather than the full session.
  const activeSession: HistorySessionLocal | null = selectedSession
    ? selectedBatch
      ? {
          ...selectedSession,
          updates: selectedBatch.updates,
          updateCount: selectedBatch.updates.length,
          startTime: selectedBatch.startTime,
          endTime: selectedBatch.endTime,
        }
      : selectedSession
    : null;

  return (
    <Box
      data-testid="history-overlay"
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300, // Above MUI drawers (1200) but below modals (1400)
        bgcolor: 'background.default',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Toolbar */}
      <Box
        sx={{
          px: 2,
          py: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          borderBottom: 1,
          borderColor: 'divider',
          bgcolor: 'background.paper',
          flexShrink: 0,
        }}
      >
        <HistoryIcon color="action" fontSize="small" />
        <Typography variant="h6" sx={{ flex: 1 }}>
          History — {noteTitle}
        </Typography>
        {stats && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              mr: 1,
            }}
          >
            {stats.totalSessions} sessions · {stats.totalUpdates} updates · {stats.instanceCount}{' '}
            {stats.instanceCount === 1 ? 'device' : 'devices'}
          </Typography>
        )}
        <IconButton
          data-testid="history-close-btn"
          size="small"
          aria-label="close history"
          onClick={onClose}
        >
          <CloseIcon />
        </IconButton>
      </Box>

      {/* Error */}
      {error && (
        <Box sx={{ p: 2 }}>
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        </Box>
      )}

      {/* Loading */}
      {loading && (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CircularProgress />
        </Box>
      )}

      {/* Main content */}
      {!loading && (
        <Box sx={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {/* Left sidebar — session list */}
          <Box
            sx={{
              width: 260,
              flexShrink: 0,
              borderRight: 1,
              borderColor: 'divider',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {/* Compare mode hint: shown when user has marked a position for comparison */}
            {compareAnchor && !diffPoints && (
              <Box
                sx={{
                  px: 1.5,
                  py: 1,
                  bgcolor: 'primary.50',
                  borderBottom: 1,
                  borderColor: 'divider',
                  flexShrink: 0,
                }}
              >
                <Typography
                  variant="caption"
                  sx={{
                    color: 'primary.main',
                    display: 'block',
                    fontWeight: 600,
                  }}
                >
                  Compare mode
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  Marked {format(compareAnchor.timestamp, 'h:mm:ss.SSS a')}. Navigate to another
                  point and click &quot;Diff with…&quot;.
                </Typography>
                <Box sx={{ mt: 0.5 }}>
                  <Chip
                    label="Cancel"
                    size="small"
                    variant="outlined"
                    onClick={() => setCompareAnchor(null)}
                    sx={{ fontSize: '0.65rem', height: 18 }}
                  />
                </Box>
              </Box>
            )}
            <Box sx={{ flex: 1, overflow: 'auto' }}>
              {sessions.length === 0 && !error ? (
                <Box sx={{ p: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    No history available
                  </Typography>
                </Box>
              ) : (
                <HistorySessionList
                  sessions={sessions}
                  selectedSession={selectedSession}
                  noteId={noteId}
                  onTagMutated={refreshTimeline}
                  onSessionSelect={(session) => {
                    setSelectedSession(session);
                    setSelectedBatch(null);
                    setJumpToTimestamp(undefined);
                    // Switching sessions clears the diff view but keeps the compare anchor
                    setDiffPoints(null);
                  }}
                  onBatchSelect={(batch) => {
                    setSelectedBatch(batch);
                    setDiffPoints(null);
                  }}
                  onTagClick={(tag, session) => {
                    // Select the session and jump scrubber to the tag's historical point
                    setSelectedSession(session);
                    setSelectedBatch(null);
                    setDiffPoints(null);
                    setJumpToTimestamp(tag.historyTimestamp ?? tag.createdAt);
                  }}
                />
              )}
            </Box>
          </Box>

          <Divider orientation="vertical" flexItem />

          {/* Right pane — detail / diff */}
          <Box sx={{ flex: 1, overflow: 'auto' }}>
            {diffPoints ? (
              // Diff view: shown when user explicitly requested to compare two points
              <HistoryDiffView
                noteId={noteId}
                pointA={{ timestamp: diffPoints.from }}
                pointB={{ timestamp: diffPoints.to }}
                labelA={format(diffPoints.from, 'MMM d, h:mm:ss.SSS a')}
                labelB={format(diffPoints.to, 'MMM d, h:mm:ss.SSS a')}
                onBack={() => setDiffPoints(null)}
              />
            ) : activeSession ? (
              <HistoryPreviewPane
                session={activeSession}
                noteId={noteId}
                {...(jumpToTimestamp !== undefined ? { jumpToTimestamp } : {})}
                onRestore={handleRestore}
                onDuplicate={handleDuplicate}
                onTagMutated={refreshTimeline}
                {...(compareAnchor ? { compareAnchor } : {})}
                isTask={isTask}
                taskStates={taskStates}
                taskTypes={taskTypes}
                onMarkForCompare={(timestamp) => {
                  setCompareAnchor({ timestamp });
                  setDiffPoints(null);
                }}
                onShowDiff={(currentTimestamp) => {
                  if (compareAnchor) {
                    setDiffPoints({ from: compareAnchor.timestamp, to: currentTimestamp });
                  }
                }}
              />
            ) : (
              <Box
                sx={{
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  Select a session to preview
                </Typography>
              </Box>
            )}
          </Box>
        </Box>
      )}
    </Box>
  );
};
