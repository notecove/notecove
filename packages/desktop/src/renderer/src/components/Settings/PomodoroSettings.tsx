/**
 * PomodoroSettings Component
 *
 * Settings panel for configuring Pomodoro timer durations.
 */

import React from 'react';
import { Box, Typography, TextField, FormGroup, FormControlLabel, Switch } from '@mui/material';
import { usePomodoroSettings } from '../../contexts/PomodoroSettingsContext';

export const PomodoroSettings: React.FC = () => {
  const {
    workDuration,
    shortBreakDuration,
    longBreakDuration,
    pomodoroSoundEnabled,
    pomodoroOsNotificationEnabled,
    pomodoroChipPulseEnabled,
    setWorkDuration,
    setShortBreakDuration,
    setLongBreakDuration,
    setPomodoroSoundEnabled,
    setPomodoroOsNotificationEnabled,
    setPomodoroChipPulseEnabled,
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
      <Typography
        variant="subtitle1"
        sx={{
          mb: 2,
        }}
      >
        Pomodoro Timer
      </Typography>

      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 3,
        }}
      >
        Configure the duration of each Pomodoro phase. Changes take effect the next time you start a
        timer.
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, maxWidth: 240 }}>
        <Box>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mb: 0.5,
            }}
          >
            Work duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={workDuration}
            onChange={handleChange(setWorkDuration, 1, 120)}
            disabled={isLoading}
            slotProps={{ htmlInput: { min: 1, max: 120 } }}
            sx={{ width: 100 }}
          />
        </Box>

        <Box>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mb: 0.5,
            }}
          >
            Short break duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={shortBreakDuration}
            onChange={handleChange(setShortBreakDuration, 1, 60)}
            disabled={isLoading}
            slotProps={{ htmlInput: { min: 1, max: 60 } }}
            sx={{ width: 100 }}
          />
        </Box>

        <Box>
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mb: 0.5,
            }}
          >
            Long break duration (minutes)
          </Typography>
          <TextField
            type="number"
            size="small"
            value={longBreakDuration}
            onChange={handleChange(setLongBreakDuration, 1, 120)}
            disabled={isLoading}
            slotProps={{ htmlInput: { min: 1, max: 120 } }}
            sx={{ width: 100 }}
          />
        </Box>
      </Box>

      <Typography
        variant="subtitle2"
        sx={{
          mt: 3,
          mb: 1,
        }}
      >
        Notifications
      </Typography>

      <FormGroup>
        <FormControlLabel
          control={
            <Switch
              checked={pomodoroSoundEnabled}
              onChange={(e) => void setPomodoroSoundEnabled(e.target.checked)}
              disabled={isLoading}
              size="small"
            />
          }
          label={<Typography variant="body2">Play sound when timer completes</Typography>}
        />
        <FormControlLabel
          control={
            <Switch
              checked={pomodoroOsNotificationEnabled}
              onChange={(e) => void setPomodoroOsNotificationEnabled(e.target.checked)}
              disabled={isLoading}
              size="small"
            />
          }
          label={
            <Typography variant="body2">Show system notification when timer completes</Typography>
          }
        />
        <FormControlLabel
          control={
            <Switch
              checked={pomodoroChipPulseEnabled}
              onChange={(e) => void setPomodoroChipPulseEnabled(e.target.checked)}
              disabled={isLoading}
              size="small"
            />
          }
          label={<Typography variant="body2">Flash timer chip when session ends</Typography>}
        />
      </FormGroup>
    </Box>
  );
};
