/**
 * PomodoroSettings Component
 *
 * Settings panel for configuring Pomodoro timer durations.
 */

import React from 'react';
import { Box, Typography, TextField } from '@mui/material';
import { usePomodoroSettings } from '../../contexts/PomodoroSettingsContext';

export const PomodoroSettings: React.FC = () => {
  const {
    workDuration,
    shortBreakDuration,
    longBreakDuration,
    setWorkDuration,
    setShortBreakDuration,
    setLongBreakDuration,
    isLoading,
  } = usePomodoroSettings();

  const handleChange =
    (setter: (v: number) => Promise<void>, min = 1, max = 120) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = parseInt(event.target.value, 10);
      if (!isNaN(value) && value >= min && value <= max) {
        void setter(value);
      }
    };

  return (
    <Box>
      <Typography variant="subtitle1" mb={2}>
        Pomodoro Timer
      </Typography>

      <Typography variant="body2" color="text.secondary" mb={3}>
        Configure the duration of each Pomodoro phase. Changes take effect the next time you start a
        timer.
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 240 }}>
        <Box>
          <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
            Work duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={workDuration}
            onChange={handleChange(setWorkDuration, 1, 120)}
            disabled={isLoading}
            inputProps={{ min: 1, max: 120 }}
            sx={{ width: 100 }}
          />
        </Box>

        <Box>
          <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
            Short break duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={shortBreakDuration}
            onChange={handleChange(setShortBreakDuration, 1, 60)}
            disabled={isLoading}
            inputProps={{ min: 1, max: 60 }}
            sx={{ width: 100 }}
          />
        </Box>

        <Box>
          <Typography variant="caption" color="text.secondary" display="block" mb={0.5}>
            Long break duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={longBreakDuration}
            onChange={handleChange(setLongBreakDuration, 1, 120)}
            disabled={isLoading}
            inputProps={{ min: 1, max: 120 }}
            sx={{ width: 100 }}
          />
        </Box>
      </Box>
    </Box>
  );
};
