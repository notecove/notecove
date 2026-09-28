/**
 * Storage Directory Initialization Progress Dialog
 *
 * Shows progress when a new Storage Directory is being initialized.
 * Displays current step, progress bar, status message, and optional
 * per-item progress for long-running steps (e.g., loading notes).
 */

import React from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  LinearProgress,
  Typography,
  Box,
  Alert,
} from '@mui/material';

interface SDInitProgressDialogProps {
  open: boolean;
  step: number;
  total: number;
  message: string;
  error?: string;
  itemCurrent?: number;
  itemTotal?: number;
}

export const SDInitProgressDialog: React.FC<SDInitProgressDialogProps> = ({
  open,
  step,
  total,
  message,
  error,
  itemCurrent,
  itemTotal,
}) => {
  const progress = total > 0 ? (step / total) * 100 : 0;
  const hasItemProgress = itemTotal != null && itemTotal > 0;
  const itemProgress = hasItemProgress && itemTotal ? ((itemCurrent ?? 0) / itemTotal) * 100 : 0;

  return (
    <Dialog open={open} maxWidth="sm" fullWidth aria-labelledby="sd-init-dialog-title">
      <DialogTitle id="sd-init-dialog-title">Initializing Storage Directory</DialogTitle>
      <DialogContent>
        <Box sx={{ width: '100%', mb: 2 }}>
          {error ? (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          ) : (
            <>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 1 }}>
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                    flex: 1,
                  }}
                >
                  {message}
                </Typography>
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                    ml: 2,
                  }}
                >
                  Step {step} of {total}
                </Typography>
              </Box>
              <LinearProgress variant="determinate" value={progress} />
              {hasItemProgress && (
                <Box sx={{ mt: 1.5 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 0.5 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {itemCurrent} / {itemTotal} items
                    </Typography>
                  </Box>
                  <LinearProgress variant="determinate" value={itemProgress} />
                </Box>
              )}
            </>
          )}
        </Box>
      </DialogContent>
    </Dialog>
  );
};
