/**
 * LicenseSettings Component
 *
 * Three states:
 *  - Inactive: text area to paste license JWT + Activate button
 *  - Active:   email, features, expiry, license type badge, Deactivate button
 *  - Error:    inline error message shown below the text area on bad JWT
 */

import React, { useEffect, useState } from 'react';
import { Box, Typography, TextField, Button, Alert, Chip, Stack } from '@mui/material';

interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

export const LicenseSettings: React.FC = () => {
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [jwtInput, setJwtInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [activating, setActivating] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [restartRequired, setRestartRequired] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const s = await window.electronAPI.license.getStatus();
        setStatus(s);
      } catch (err) {
        console.error('[LicenseSettings] Failed to load status:', err);
      } finally {
        setLoading(false);
      }
    };
    void load();

    const unsubscribe = window.electronAPI.license.onChanged((s) => {
      setStatus(s);
    });
    return unsubscribe;
  }, []);

  const handleActivate = async () => {
    setError(null);
    setActivating(true);
    try {
      await window.electronAPI.license.activate(jwtInput.trim());
      const s = await window.electronAPI.license.getStatus();
      setStatus(s);
      setJwtInput('');
      setRestartRequired(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation failed');
    } finally {
      setActivating(false);
    }
  };

  const handleDeactivate = async () => {
    setDeactivating(true);
    try {
      await window.electronAPI.license.deactivate();
      const s = await window.electronAPI.license.getStatus();
      setStatus(s);
      setRestartRequired(true);
    } catch (err) {
      console.error('[LicenseSettings] Deactivate failed:', err);
    } finally {
      setDeactivating(false);
    }
  };

  if (loading) {
    return (
      <Box>
        <Typography variant="subtitle1">License</Typography>
      </Box>
    );
  }

  return (
    <Box>
      <Typography variant="subtitle1" mb={2}>
        License
      </Typography>

      {restartRequired && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Restart required for changes to take effect.
        </Alert>
      )}

      {status?.active ? (
        // ----------------------------------------------------------------
        // Active state
        // ----------------------------------------------------------------
        <Box>
          <Alert severity="success" sx={{ mb: 2 }}>
            License active
          </Alert>

          <Stack spacing={1} mb={2}>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Email
              </Typography>
              <Typography variant="body2">{status.email}</Typography>
            </Box>

            <Box>
              <Typography variant="caption" color="text.secondary">
                Features
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 0.5 }}>
                {status.features?.map((f) => (
                  <Chip key={f} label={f} size="small" />
                ))}
              </Box>
            </Box>

            <Box>
              <Typography variant="caption" color="text.secondary">
                Expiry
              </Typography>
              <Typography variant="body2">
                {status.expiresAt == null
                  ? 'Never expires'
                  : new Date(status.expiresAt * 1000).toLocaleDateString()}
              </Typography>
            </Box>

            {status.licenseType && (
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Type
                </Typography>
                <Typography variant="body2">
                  {status.licenseType === 'one_time' ? 'One-time purchase' : 'Subscription'}
                </Typography>
              </Box>
            )}
          </Stack>

          <Button
            variant="outlined"
            color="error"
            onClick={() => void handleDeactivate()}
            disabled={deactivating}
          >
            Deactivate
          </Button>
        </Box>
      ) : (
        // ----------------------------------------------------------------
        // Inactive state
        // ----------------------------------------------------------------
        <Box>
          <Typography variant="body2" color="text.secondary" mb={2}>
            Enter your license key to unlock features.
          </Typography>

          <TextField
            label="License Key"
            multiline
            minRows={3}
            fullWidth
            value={jwtInput}
            onChange={(e) => {
              setJwtInput(e.target.value);
              setError(null);
            }}
            error={!!error}
            helperText={error ?? undefined}
            sx={{ mb: 2 }}
            inputProps={{ 'aria-label': 'License Key' }}
          />

          <Button
            variant="contained"
            onClick={() => void handleActivate()}
            disabled={!jwtInput.trim() || activating}
          >
            Activate
          </Button>
        </Box>
      )}
    </Box>
  );
};
