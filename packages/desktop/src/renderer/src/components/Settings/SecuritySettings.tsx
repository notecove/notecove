/**
 * Settings → Security: lock encrypted storage spaces automatically after the machine is idle.
 */

import React, { useEffect, useState } from 'react';
import { Box, FormControl, InputLabel, MenuItem, Select, Typography } from '@mui/material';

const AUTO_LOCK_KEY = 'autoLockMinutes';
const CHOICES = [0, 5, 15, 30, 60];

const label = (minutes: number): string =>
  minutes === 0 ? 'Off' : minutes === 60 ? '60 minutes' : `${minutes} minutes`;

export const SecuritySettings: React.FC = () => {
  const [minutes, setMinutes] = useState(0);

  useEffect(() => {
    void (async () => {
      try {
        const n = Number.parseInt((await window.electronAPI.appState.get(AUTO_LOCK_KEY)) ?? '', 10);
        setMinutes(Number.isFinite(n) && n > 0 ? n : 0);
      } catch (error) {
        console.error('[SecuritySettings] Error loading auto-lock setting:', error);
      }
    })();
  }, []);

  const handleChange = (value: number): void => {
    setMinutes(value);
    void window.electronAPI.appState.set(AUTO_LOCK_KEY, String(value)).catch((error: unknown) => {
      console.error('[SecuritySettings] Error saving auto-lock setting:', error);
    });
  };

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        Security
      </Typography>
      <FormControl size="small" sx={{ minWidth: 220, mb: 1 }}>
        <InputLabel id="auto-lock-label">Lock encrypted storage after</InputLabel>
        <Select
          labelId="auto-lock-label"
          label="Lock encrypted storage after"
          value={minutes}
          onChange={(e) => {
            handleChange(Number(e.target.value));
          }}
        >
          {(CHOICES.includes(minutes) ? CHOICES : [...CHOICES, minutes]).map((m) => (
            <MenuItem key={m} value={m}>
              {label(m)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Typography variant="body2" color="text.secondary">
        Locks after this much idle time on the computer. Only encrypted storage spaces that need a
        password on this device are locked; ones that unlock automatically are left alone.
      </Typography>
    </Box>
  );
};
