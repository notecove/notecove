/**
 * Attachment Settings Component
 *
 * Settings for file attachment behaviour:
 * - File size warning threshold (MB)
 * - Hard file size limit (MB)
 */

import React, { useState, useEffect } from 'react';
import { Box, Typography, TextField, Stack, Alert } from '@mui/material';

const DEFAULT_WARN_MB = 50;
const DEFAULT_MAX_MB = 500;

export const AttachmentSettings: React.FC = () => {
  const [warnMB, setWarnMB] = useState<number>(DEFAULT_WARN_MB);
  const [maxMB, setMaxMB] = useState<number>(DEFAULT_MAX_MB);
  const [loading, setLoading] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);
  // maxMB the running CLI server's body limit was sized for (fixed at startup).
  const [cliServerMaxMB, setCliServerMaxMB] = useState<number | null>(null);

  useEffect(() => {
    const load = async (): Promise<void> => {
      try {
        const [settings, activeCliMaxMB] = await Promise.all([
          window.electronAPI.fileSizeSettings.get(),
          window.electronAPI.fileSizeSettings.getCliServerMaxMB(),
        ]);
        setWarnMB(settings.warnMB);
        setMaxMB(settings.maxMB);
        setCliServerMaxMB(activeCliMaxMB);
      } catch (err) {
        console.error('[AttachmentSettings] Failed to load settings:', err);
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  // The CLI server's request body limit is fixed at startup from maxMB, so raising
  // maxMB above that value requires a restart for larger CLI uploads to be accepted.
  // Lowering it needs no restart (the upload handler enforces the live limit).
  const restartRequired = cliServerMaxMB !== null && maxMB > cliServerMaxMB;

  const validate = (warn: number, max: number): string | null => {
    if (warn <= 0 || max <= 0) return 'Values must be greater than 0.';
    if (warn >= max) return 'Warning threshold must be less than the hard limit.';
    return null;
  };

  const handleWarnChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const val = parseInt(e.target.value, 10);
    if (isNaN(val)) return;
    setWarnMB(val);
    const err = validate(val, maxMB);
    setValidationError(err);
    if (!err) {
      try {
        await window.electronAPI.fileSizeSettings.set({ warnMB: val });
      } catch (saveErr) {
        console.error('[AttachmentSettings] Failed to save warnMB:', saveErr);
      }
    }
  };

  const handleMaxChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const val = parseInt(e.target.value, 10);
    if (isNaN(val)) return;
    setMaxMB(val);
    const err = validate(warnMB, val);
    setValidationError(err);
    if (!err) {
      try {
        await window.electronAPI.fileSizeSettings.set({ maxMB: val });
      } catch (saveErr) {
        console.error('[AttachmentSettings] Failed to save maxMB:', saveErr);
      }
    }
  };

  if (loading) return null;

  return (
    <Box>
      <Typography
        variant="h6"
        component="h3"
        sx={{
          mb: 2,
        }}
      >
        Attachments
      </Typography>

      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 3,
        }}
      >
        Configure file size limits for attachments. These apply to documents, archives, and other
        file types you embed in notes.
      </Typography>

      <Stack
        spacing={3}
        sx={{
          maxWidth: 340,
        }}
      >
        <Box>
          <Typography
            variant="subtitle2"
            sx={{
              mb: 1,
            }}
          >
            Warning threshold
          </Typography>
          <TextField
            type="number"
            size="small"
            value={warnMB}
            onChange={(e) => void handleWarnChange(e as React.ChangeEvent<HTMLInputElement>)}
            slotProps={{
              htmlInput: { min: 1, max: 999 },
              input: {
                endAdornment: (
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    MB
                  </Typography>
                ),
              },
            }}
            sx={{ width: 140 }}
          />
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mt: 0.5,
            }}
          >
            Show a warning when a file exceeds this size. Default: {DEFAULT_WARN_MB} MB.
          </Typography>
        </Box>

        <Box>
          <Typography
            variant="subtitle2"
            sx={{
              mb: 1,
            }}
          >
            Maximum file size
          </Typography>
          <TextField
            type="number"
            size="small"
            value={maxMB}
            onChange={(e) => void handleMaxChange(e as React.ChangeEvent<HTMLInputElement>)}
            slotProps={{
              htmlInput: { min: 1 },
              input: {
                endAdornment: (
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    MB
                  </Typography>
                ),
              },
            }}
            sx={{ width: 140 }}
          />
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mt: 0.5,
            }}
          >
            Files larger than this limit will be rejected. Default: {DEFAULT_MAX_MB} MB.
          </Typography>
        </Box>

        {validationError && (
          <Alert severity="warning" sx={{ mt: 1 }}>
            {validationError}
          </Alert>
        )}

        {!validationError && restartRequired && (
          <Alert severity="info" sx={{ mt: 1 }}>
            Restart NoteCove for CLI uploads larger than {cliServerMaxMB} MB to be accepted. The
            maximum already applies everywhere else immediately.
          </Alert>
        )}
      </Stack>
    </Box>
  );
};
