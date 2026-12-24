/**
 * SyncStatusIndicator Component
 *
 * A subtle indicator that shows when actual sync activity is happening.
 * Only displays when remote changes have been detected and are being loaded.
 * Does NOT show during routine polling or background checks.
 *
 * Features:
 * - Event-driven updates (reacts to sync:activeSyncsChanged)
 * - Debounced removal prevents flickering (handled by SDWatcherManager)
 * - Shows immediately when syncs are added, hides after quiet period
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Box, Typography, Tooltip, useTheme } from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';

export const SyncStatusIndicator: React.FC = () => {
  const theme = useTheme();
  const [activeSyncCount, setActiveSyncCount] = useState(0);
  const mountedRef = useRef(true);

  // Handle active syncs change
  const handleActiveSyncsChanged = useCallback(
    (activeSyncs: { sdId: string; noteId: string }[]) => {
      if (!mountedRef.current) return;

      const count = activeSyncs.length;
      setActiveSyncCount(count);
    },
    []
  );

  useEffect(() => {
    mountedRef.current = true;

    // Get initial state
    void (async () => {
      try {
        const activeSyncs = await window.electronAPI.sync.getActiveSyncs();
        handleActiveSyncsChanged(activeSyncs);
      } catch (error) {
        console.error('[SyncStatusIndicator] Failed to get initial active syncs:', error);
      }
    })();

    // Subscribe to active syncs changes
    const unsubscribe = window.electronAPI.sync.onActiveSyncsChanged(handleActiveSyncsChanged);

    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, [handleActiveSyncsChanged]);

  const displayCount = activeSyncCount;
  const tooltipContent = `Syncing ${displayCount} note${displayCount > 1 ? 's' : ''}`;

  // The live region stays mounted while idle so screen readers announce when a sync starts;
  // the visible indicator only renders while syncing.
  return (
    <Box role="status" aria-live="polite" aria-atomic="true" sx={{ display: 'contents' }}>
      {displayCount > 0 && (
        <Tooltip title={tooltipContent} placement="right">
          <Box
            data-testid="sync-status-indicator"
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              px: 1.5,
              py: 0.75,
              cursor: 'default',
              opacity: 0.8,
              transition: 'opacity 0.2s',
              '&:hover': {
                opacity: 1,
              },
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                animation: 'spin 1.5s linear infinite',
                '@keyframes spin': {
                  '0%': { transform: 'rotate(0deg)' },
                  '100%': { transform: 'rotate(360deg)' },
                },
              }}
            >
              <SyncIcon
                sx={{
                  fontSize: 14,
                  color: theme.palette.text.secondary,
                }}
              />
            </Box>
            <Typography
              variant="caption"
              sx={{
                color: theme.palette.text.secondary,
                fontSize: '0.7rem',
                userSelect: 'none',
              }}
            >
              Syncing {displayCount} note{displayCount > 1 ? 's' : ''}
            </Typography>
          </Box>
        </Tooltip>
      )}
    </Box>
  );
};
