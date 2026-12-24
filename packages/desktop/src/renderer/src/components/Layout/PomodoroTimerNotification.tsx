/**
 * PomodoroTimerNotification Component
 *
 * In-app persistent notification shown when a Pomodoro phase completes.
 * Stays visible until the user explicitly dismisses it.
 */

import React from 'react';
import { Snackbar, Alert, Typography } from '@mui/material';
import type { PomodoroPhase } from '../../hooks/usePomodoroTimer';
import { usePomodoroSettings } from '../../contexts/PomodoroSettingsContext';

interface PomodoroTimerNotificationProps {
  open: boolean;
  phase: PomodoroPhase;
  wordsTyped: number;
  onClose: () => void;
}

function completionMessage(phase: PomodoroPhase, wordsTyped: number): string {
  switch (phase) {
    case 'work':
      return wordsTyped > 0
        ? `Work session complete! You typed ${wordsTyped} word${wordsTyped === 1 ? '' : 's'}.`
        : 'Work session complete!';
    case 'short_break':
      return 'Short break over — ready to work?';
    case 'long_break':
      return 'Long break over — ready to work?';
  }
}

export const PomodoroTimerNotification: React.FC<PomodoroTimerNotificationProps> = ({
  open,
  phase,
  wordsTyped,
  onClose,
}) => {
  const { pomodoroEnabled } = usePomodoroSettings();
  const severity = phase === 'work' ? 'success' : 'info';

  // All hooks must be called before early return (Rules of Hooks)
  if (!pomodoroEnabled) return null;

  return (
    <Snackbar
      open={open}
      anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      // No autoHideDuration — user must dismiss explicitly
      onClose={(_event, reason) => {
        if (reason === 'clickaway') return;
        onClose();
      }}
    >
      <Alert severity={severity} onClose={onClose} sx={{ width: '100%' }}>
        <Typography variant="body2">{completionMessage(phase, wordsTyped)}</Typography>
      </Alert>
    </Snackbar>
  );
};
