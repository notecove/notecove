/**
 * PomodoroSessionHistory Component
 *
 * Displays recent Pomodoro sessions for the active storage directory.
 * Shown inside the Pomodoro timer popover.
 */

import React, { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  List,
  ListItem,
  ListItemText,
  Divider,
  CircularProgress,
} from '@mui/material';
import type { PomodoroSession } from '@notecove/shared';
import { isElectron } from '../../utils/platform';

interface PomodoroSessionHistoryProps {
  sdId: string | null;
}

function formatDuration(startTime: number, endTime: number): string {
  const mins = Math.round((endTime - startTime) / 60000);
  return `${mins}m`;
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function phaseLabel(sessionType: PomodoroSession['sessionType']): string {
  switch (sessionType) {
    case 'work':
      return 'Work';
    case 'short_break':
      return 'Short Break';
    case 'long_break':
      return 'Long Break';
  }
}

const SESSION_LIMIT = 10;

export const PomodoroSessionHistory: React.FC<PomodoroSessionHistoryProps> = ({ sdId }) => {
  const [sessions, setSessions] = useState<PomodoroSession[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isElectron() || !sdId) return;

    setLoading(true);
    void window.electronAPI.pomodoro
      .getSessions(sdId, SESSION_LIMIT)
      .then((result) => {
        setSessions(result);
      })
      .catch((err: unknown) => {
        console.error('[Pomodoro] Failed to load session history:', err);
      })
      .finally(() => {
        setLoading(false);
      });
  }, [sdId]);

  if (!sdId) return null;

  return (
    <Box>
      <Divider sx={{ my: 1.5 }} />
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          display: 'block',
          mb: 0.5,
        }}
      >
        Recent sessions
      </Typography>

      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
          <CircularProgress size={16} />
        </Box>
      )}

      {!loading && sessions.length === 0 && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.disabled',
          }}
        >
          No sessions yet
        </Typography>
      )}

      {!loading && sessions.length > 0 && (
        <List dense disablePadding>
          {sessions.map((session) => (
            <ListItem key={session.id} disablePadding sx={{ py: 0.25 }}>
              <ListItemText
                primary={
                  <Box
                    sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                  >
                    <Typography variant="caption">
                      {phaseLabel(session.sessionType)}{' '}
                      <Typography
                        component="span"
                        variant="caption"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {formatDuration(session.startTime, session.endTime)}
                      </Typography>
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {formatDate(session.startTime)}
                    </Typography>
                  </Box>
                }
                secondary={
                  session.sessionType === 'work' && session.wordCount > 0 ? (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {session.wordCount} word{session.wordCount === 1 ? '' : 's'}
                    </Typography>
                  ) : null
                }
              />
            </ListItem>
          ))}
        </List>
      )}
    </Box>
  );
};
