import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { TrustedPeer } from '@notecove/shared';
import type { NearbySyncState } from '../../../../main/ipc/contract';
import {
  Box,
  Typography,
  Button,
  Alert,
  CircularProgress,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Chip,
} from '@mui/material';
import { Delete as DeleteIcon } from '@mui/icons-material';
import { isElectron } from '../../utils/platform';

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function nearbySyncStatusLabel(state: NearbySyncState): string {
  switch (state.status) {
    case 'discovering':
      return 'Scanning for nearby devices…';
    case 'connecting':
      return `Connecting to ${state.peerName}…`;
    case 'handshaking':
      return `Handshaking with ${state.peerName}…`;
    case 'awaitingApproval':
      return `Awaiting approval from ${state.peerName}…`;
    case 'exchangingLogs':
      return `Exchanging activity logs with ${state.peerName}…`;
    case 'syncing':
      return state.current > 0
        ? `Comparing ${state.current}/${state.candidateCount} items with ${state.peerName}…`
        : `Checking ${state.candidateCount} items with ${state.peerName}…`;
    case 'computing':
      return state.current < state.total
        ? `Computing ${state.current}/${state.total} changes with ${state.peerName}…`
        : `Sending updates to ${state.peerName}…`;
    default:
      return '';
  }
}

interface ApprovalRequest {
  peerId: string;
  hostname: string;
  sharedSdKeys: string[];
  resolve: (approved: boolean) => void;
  countdown: number;
}

export const NearbySyncSettings: React.FC = () => {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [syncState, setSyncState] = useState<NearbySyncState>({ status: 'idle' });
  const [trustedPeers, setTrustedPeers] = useState<TrustedPeer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [approval, setApproval] = useState<ApprovalRequest | null>(null);
  const countdownRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const inElectron = isElectron();

  const loadPeers = useCallback(async () => {
    if (!inElectron) return;
    try {
      const peers = await window.electronAPI.mpc.getTrustedPeers();
      setTrustedPeers(peers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load trusted peers');
    }
  }, [inElectron]);

  useEffect(() => {
    if (!inElectron) {
      setLoading(false);
      return;
    }

    const cleanupFns: Array<() => void> = [];

    const init = async () => {
      try {
        const avail = await window.electronAPI.mpc.isAvailable();
        setAvailable(avail);
        await loadPeers();

        const initialState = await window.electronAPI.mpc.getCurrentState();
        setSyncState(initialState);

        const offNearbyState = window.electronAPI.mpc.onNearbyStateChanged((state) => {
          setSyncState(state);
          if (state.status === 'idle' || state.status === 'done') {
            void loadPeers();
          }
        });
        cleanupFns.push(offNearbyState);

        const offApproval = window.electronAPI.mpc.onRequestApproval(
          (peerId, hostname, sharedSdKeys) => {
            return new Promise<boolean>((resolve) => {
              setApproval({ peerId, hostname, sharedSdKeys, resolve, countdown: 30 });
            });
          }
        );
        cleanupFns.push(offApproval);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to initialize nearby sync');
      } finally {
        setLoading(false);
      }
    };

    void init();
    return () => {
      cleanupFns.forEach((fn) => fn());
    };
  }, [inElectron, loadPeers]);

  // Countdown timer for approval dialog
  useEffect(() => {
    if (!approval) {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
      return;
    }

    countdownRef.current = setInterval(() => {
      setApproval((prev) => {
        if (!prev) return null;
        const next = prev.countdown - 1;
        if (next <= 0) {
          prev.resolve(false);
          return null;
        }
        return { ...prev, countdown: next };
      });
    }, 1000);

    return () => {
      if (countdownRef.current) {
        clearInterval(countdownRef.current);
        countdownRef.current = null;
      }
    };
    // approval intentionally narrowed to approval?.peerId: the interval ticks update
    // approval.countdown every second via the functional setApproval form above, so
    // depending on the full approval object would restart the interval every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [approval?.peerId]);

  const handleStartSync = async () => {
    try {
      setError(null);
      await window.electronAPI.mpc.startSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start sync');
    }
  };

  const handleStopSync = async () => {
    try {
      await window.electronAPI.mpc.stopSync();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop sync');
    }
  };

  const handleRemovePeer = async (instanceId: string) => {
    try {
      await window.electronAPI.mpc.removeTrustedPeer(instanceId);
      await loadPeers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove peer');
    }
  };

  const handleApprove = () => {
    if (approval) {
      approval.resolve(true);
      setApproval(null);
    }
  };

  const handleDecline = () => {
    if (approval) {
      approval.resolve(false);
      setApproval(null);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 3 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  if (!inElectron) {
    return <Alert severity="info">Nearby Sync is only available in the desktop app.</Alert>;
  }

  if (available === false) {
    return (
      <Alert severity="info">Nearby Sync requires macOS with MultipeerConnectivity support.</Alert>
    );
  }

  return (
    <Box>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 2,
        }}
      >
        Sync notes with nearby devices over Bluetooth and Wi-Fi. Both devices must be on the same
        local network or Bluetooth range, and share at least one Storage Directory.
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Box sx={{ mb: 3 }}>
        {syncState.status === 'idle' ? (
          <Button variant="contained" onClick={() => void handleStartSync()}>
            Start Nearby Sync
          </Button>
        ) : syncState.status === 'done' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Typography variant="body2">
              {syncState.itemsExchanged === 0
                ? `Already up to date with ${syncState.peerName}`
                : `Synced ${syncState.itemsExchanged} item${syncState.itemsExchanged === 1 ? '' : 's'} with ${syncState.peerName}`}
            </Typography>
            <Button variant="outlined" size="small" onClick={() => void handleStopSync()}>
              Done
            </Button>
          </Box>
        ) : syncState.status === 'failed' ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <Typography variant="body2" color="error">
              {syncState.error}
            </Typography>
            <Button variant="outlined" size="small" onClick={() => void handleStopSync()}>
              Dismiss
            </Button>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <CircularProgress size={20} />
            <Typography variant="body2">{nearbySyncStatusLabel(syncState)}</Typography>
            <Button variant="outlined" size="small" onClick={() => void handleStopSync()}>
              Stop
            </Button>
          </Box>
        )}
      </Box>

      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        Trusted Devices
      </Typography>

      {trustedPeers.length === 0 ? (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          No trusted devices yet. Start a sync session to pair with a nearby device.
        </Typography>
      ) : (
        <List dense>
          {trustedPeers.map((peer) => (
            <ListItem key={peer.instanceId} divider>
              <ListItemText
                primary={peer.deviceName}
                secondary={
                  <Box>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        display: 'block',
                      }}
                    >
                      Approved {formatDate(peer.approvedAt)}
                    </Typography>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 0.5 }}>
                      {peer.sharedSdKeys.map((key: string) => (
                        <Chip key={key} label={key.slice(0, 8)} size="small" variant="outlined" />
                      ))}
                    </Box>
                  </Box>
                }
              />
              <ListItemSecondaryAction>
                <IconButton
                  edge="end"
                  size="small"
                  onClick={() => void handleRemovePeer(peer.instanceId)}
                  title="Remove trusted device"
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </ListItemSecondaryAction>
            </ListItem>
          ))}
        </List>
      )}

      {/* Approval Dialog */}
      <Dialog open={!!approval} maxWidth="sm" fullWidth>
        <DialogTitle>Device Pairing Request</DialogTitle>
        <DialogContent>
          <DialogContentText>
            <strong>{approval?.hostname}</strong> wants to sync with this device.
          </DialogContentText>
          {approval && approval.sharedSdKeys.length > 0 && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="body2" gutterBottom>
                Shared Storage Directories:
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {approval.sharedSdKeys.map((key: string) => (
                  <Chip key={key} label={key.slice(0, 8)} size="small" />
                ))}
              </Box>
            </Box>
          )}
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
              mt: 2,
            }}
          >
            Auto-declining in {approval?.countdown ?? 0}s
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleDecline} color="error">
            Decline
          </Button>
          <Button onClick={handleApprove} variant="contained">
            Approve
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
