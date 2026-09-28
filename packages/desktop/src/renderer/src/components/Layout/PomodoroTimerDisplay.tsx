/**
 * PomodoroTimerDisplay Component
 *
 * Status bar widget showing the Pomodoro timer state: countdown, phase, live word count.
 * Clicking the chip opens a small popover with start/pause/next-phase controls.
 */

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Box,
  Typography,
  Popover,
  Button,
  ButtonGroup,
  Tooltip,
  LinearProgress,
  Divider,
  IconButton,
  TextField,
} from '@mui/material';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import CloseIcon from '@mui/icons-material/Close';
import { usePomodoroSettings } from '../../contexts/PomodoroSettingsContext';
import type {
  PomodoroPhase,
  PomodoroTimerState,
  PomodoroStartOptions,
} from '../../hooks/usePomodoroTimer';
import { PomodoroSessionHistory } from './PomodoroSessionHistory';

interface PomodoroTimerDisplayProps {
  phase: PomodoroPhase;
  timerState: PomodoroTimerState;
  secondsRemaining: number;
  totalSeconds: number;
  liveWordCount: number;
  sdId: string | null;
  onStart: (options?: PomodoroStartOptions) => void;
  onPause: () => void;
  onResume: () => void;
  onNextPhase: (phase: PomodoroPhase) => void;
  onReset: () => void;
}

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function phaseLabel(phase: PomodoroPhase): string {
  switch (phase) {
    case 'work':
      return 'Work';
    case 'short_break':
      return 'Short Break';
    case 'long_break':
      return 'Long Break';
  }
}

function phaseColor(phase: PomodoroPhase, state: PomodoroTimerState): string {
  if (state === 'idle') return 'text.secondary';
  switch (phase) {
    case 'work':
      return 'error.main';
    case 'short_break':
      return 'success.main';
    case 'long_break':
      return 'info.main';
  }
}

export const PomodoroTimerDisplay: React.FC<PomodoroTimerDisplayProps> = ({
  phase,
  timerState,
  secondsRemaining,
  totalSeconds,
  liveWordCount,
  sdId,
  onStart,
  onPause,
  onResume,
  onNextPhase,
  onReset,
}) => {
  const {
    pomodoroEnabled,
    workDuration,
    shortBreakDuration,
    longBreakDuration,
    pomodoroChipPulseEnabled,
  } = usePomodoroSettings();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Custom duration input — initialized from settings, resets when phase changes
  const defaultMinutes =
    phase === 'work'
      ? workDuration
      : phase === 'short_break'
        ? shortBreakDuration
        : longBreakDuration;
  const [customMinutes, setCustomMinutes] = useState<number>(defaultMinutes);

  // Sync custom minutes when phase or settings change (only while idle)
  useEffect(() => {
    if (timerState === 'idle') {
      setCustomMinutes(defaultMinutes);
    }
  }, [phase, timerState, defaultMinutes]);

  const handleOpen = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    setAnchorEl(event.currentTarget);
  }, []);

  const handleClose = useCallback(() => {
    setAnchorEl(null);
  }, []);

  // All hooks must be called before any early return (Rules of Hooks)
  if (!pomodoroEnabled) return null;

  const open = Boolean(anchorEl);
  const progress = totalSeconds > 0 ? ((totalSeconds - secondsRemaining) / totalSeconds) * 100 : 0;

  const isActive = timerState === 'running' || timerState === 'paused';
  const isCompleted = timerState === 'completed';
  const isPulsing = isCompleted && pomodoroChipPulseEnabled;

  return (
    <>
      <Tooltip
        title={
          isActive ? `${phaseLabel(phase)} — ${formatTime(secondsRemaining)}` : 'Pomodoro Timer'
        }
        placement="top"
      >
        <Box
          component="button"
          ref={buttonRef}
          onClick={handleOpen}
          data-pulsing={isPulsing ? 'true' : undefined}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
            px: 0.75,
            py: 0.25,
            borderRadius: 1,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            color: isActive || isCompleted ? phaseColor(phase, timerState) : 'text.secondary',
            '&:hover': { backgroundColor: 'action.hover' },
            fontSize: '0.75rem',
            fontFamily: 'monospace',
            ...(isPulsing && {
              '@keyframes pomodoro-pulse': {
                '0%, 100%': { opacity: 1 },
                '50%': { opacity: 0.4 },
              },
              animation: 'pomodoro-pulse 1s ease-in-out infinite',
            }),
          }}
        >
          <TimerOutlinedIcon sx={{ fontSize: 14 }} />
          {isActive || isCompleted ? (
            <Typography variant="caption" sx={{ fontFamily: 'monospace', lineHeight: 1 }}>
              {formatTime(secondsRemaining)}
            </Typography>
          ) : null}
          {isActive && phase === 'work' && liveWordCount > 0 ? (
            <Typography variant="caption" sx={{ lineHeight: 1, ml: 0.25 }}>
              · {liveWordCount}w
            </Typography>
          ) : null}
        </Box>
      </Tooltip>

      <Popover
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        slotProps={{ paper: { sx: { p: 2, minWidth: 240 } } }}
      >
        {/* Header */}
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
          <Typography variant="subtitle2">{phaseLabel(phase)}</Typography>
          <IconButton size="small" onClick={handleClose} sx={{ p: 0.25 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>

        {/* Countdown */}
        <Typography
          variant="h4"
          align="center"
          sx={{
            fontFamily: 'monospace',
            color: phaseColor(phase, timerState),
            mb: 1,
          }}
        >
          {formatTime(secondsRemaining)}
        </Typography>

        {/* Progress bar */}
        {isActive && (
          <LinearProgress
            variant="determinate"
            value={progress}
            color={phase === 'work' ? 'error' : phase === 'short_break' ? 'success' : 'info'}
            sx={{ mb: 1.5, borderRadius: 1 }}
          />
        )}

        {/* Live word count (work phase only) */}
        {phase === 'work' && isActive && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mb: 1.5,
            }}
          >
            Words typed this session: {liveWordCount}
          </Typography>
        )}

        {/* Controls */}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {timerState === 'idle' && (
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                <TextField
                  label="Duration (min)"
                  type="number"
                  size="small"
                  value={customMinutes}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (!isNaN(v) && v > 0) setCustomMinutes(v);
                  }}
                  slotProps={{ htmlInput: { min: 1, max: 999, style: { width: 60 } } }}
                  sx={{ flex: 1 }}
                />
                <Button
                  variant="contained"
                  size="small"
                  sx={{ flex: 2 }}
                  onClick={() => {
                    onStart({ overrideSeconds: customMinutes * 60 });
                    handleClose();
                  }}
                >
                  Start {phaseLabel(phase)}
                </Button>
              </Box>
            </>
          )}

          {timerState === 'running' && (
            <Button variant="outlined" size="small" fullWidth onClick={onPause}>
              Pause
            </Button>
          )}

          {timerState === 'paused' && (
            <Button variant="contained" size="small" fullWidth onClick={onResume}>
              Resume
            </Button>
          )}

          {(timerState === 'running' || timerState === 'paused' || timerState === 'completed') && (
            <Button
              variant="text"
              size="small"
              fullWidth
              color="inherit"
              onClick={() => {
                onReset();
              }}
            >
              Reset
            </Button>
          )}

          {(timerState === 'idle' || timerState === 'completed') && (
            <>
              <Divider sx={{ my: 0.5 }} />
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Switch phase:
              </Typography>
              <ButtonGroup size="small" fullWidth>
                <Button
                  variant={phase === 'work' ? 'contained' : 'outlined'}
                  onClick={() => onNextPhase('work')}
                >
                  Work ({workDuration}m)
                </Button>
                <Button
                  variant={phase === 'short_break' ? 'contained' : 'outlined'}
                  onClick={() => onNextPhase('short_break')}
                >
                  Short ({shortBreakDuration}m)
                </Button>
                <Button
                  variant={phase === 'long_break' ? 'contained' : 'outlined'}
                  onClick={() => onNextPhase('long_break')}
                >
                  Long ({longBreakDuration}m)
                </Button>
              </ButtonGroup>
            </>
          )}
        </Box>

        <PomodoroSessionHistory sdId={sdId} />
      </Popover>
    </>
  );
};
