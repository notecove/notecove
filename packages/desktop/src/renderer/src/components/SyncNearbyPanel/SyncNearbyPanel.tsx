import React, { useState, useEffect, useCallback } from 'react';
import type { NearbySyncState } from '../../../../main/ipc/contract';
import {
  Box,
  Typography,
  Button,
  CircularProgress,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import PhoneIphoneIcon from '@mui/icons-material/PhoneIphone';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';

interface DiscoveredPeer {
  peerId: string;
  displayName: string;
}

interface PendingApproval {
  peerId: string;
  hostname: string;
  sharedSdKeys: string[];
  resolve: (approved: boolean) => void;
}

function useSyncNearbyState() {
  const [syncState, setSyncState] = useState<NearbySyncState>({ status: 'idle' });
  const [peers, setPeers] = useState<DiscoveredPeer[]>([]);
  const [approval, setApproval] = useState<PendingApproval | null>(null);

  useEffect(() => {
    void window.electronAPI.mpc.getCurrentState().then((current) => {
      setSyncState(current);
      // Only start a new discovery session if not already mid-sync or done
      if (current.status === 'idle' || current.status === 'failed') {
        void window.electronAPI.mpc.startDiscovery();
      }
    });

    const unsubState = window.electronAPI.mpc.onNearbyStateChanged((state) => {
      console.log('[MPC renderer] onNearbyStateChanged:', JSON.stringify(state));
      setSyncState(state);
    });

    const unsubFound = window.electronAPI.mpc.onPeerDiscovered((peerId, displayName) => {
      setPeers((prev) => {
        if (prev.some((p) => p.peerId === peerId)) return prev;
        return [...prev, { peerId, displayName }];
      });
    });

    const unsubLost = window.electronAPI.mpc.onPeerLost((peerId) => {
      setPeers((prev) => prev.filter((p) => p.peerId !== peerId));
    });

    const unsubApproval = window.electronAPI.mpc.onRequestApproval(
      (peerId, hostname, sharedSdKeys) =>
        new Promise<boolean>((resolve) => {
          setApproval({ peerId, hostname, sharedSdKeys, resolve });
        })
    );

    return () => {
      unsubState();
      unsubFound();
      unsubLost();
      unsubApproval();
      void window.electronAPI.mpc.cancelDiscovery();
    };
  }, []);

  const invitePeer = useCallback((peerId: string) => {
    void window.electronAPI.mpc.invitePeer(peerId);
  }, []);

  const cancel = useCallback(() => {
    void window.electronAPI.mpc.cancelDiscovery();
  }, []);

  const restart = useCallback(() => {
    setPeers([]);
    void window.electronAPI.mpc.startDiscovery();
  }, []);

  const approveDevice = useCallback(() => {
    approval?.resolve(true);
    setApproval(null);
  }, [approval]);

  const denyDevice = useCallback(() => {
    approval?.resolve(false);
    setApproval(null);
  }, [approval]);

  return { syncState, peers, approval, invitePeer, cancel, restart, approveDevice, denyDevice };
}

export const SyncNearbyPanel: React.FC = () => {
  const { syncState, peers, approval, invitePeer, cancel, restart, approveDevice, denyDevice } =
    useSyncNearbyState();

  return (
    <Box
      data-testid="sync-nearby-panel"
      sx={{ p: 3, display: 'flex', flexDirection: 'column', height: '100%', gap: 2 }}
    >
      <Typography
        variant="h6"
        sx={{
          fontWeight: 600,
        }}
      >
        Sync Nearby
      </Typography>

      {syncState.status === 'discovering' && (
        <Box data-testid="nearby-status-discovering">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
            <CircularProgress size={18} aria-label="Looking for nearby devices" />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Looking for nearby devices…
            </Typography>
          </Box>

          {peers.length === 0 ? (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
              }}
            >
              Make sure both devices have Sync Nearby open and are on the same network or within
              Bluetooth range.
            </Typography>
          ) : (
            <List dense>
              {peers.map((peer) => (
                <ListItem key={peer.peerId} disablePadding>
                  <ListItemButton
                    data-testid={`peer-item-${peer.peerId}`}
                    onClick={() => invitePeer(peer.peerId)}
                  >
                    <ListItemIcon sx={{ minWidth: 36 }}>
                      <PhoneIphoneIcon fontSize="small" color="primary" />
                    </ListItemIcon>
                    <ListItemText primary={peer.displayName} />
                    <ArrowForwardIcon fontSize="small" color="primary" />
                  </ListItemButton>
                </ListItem>
              ))}
            </List>
          )}

          <Button
            data-testid="nearby-cancel-btn"
            variant="text"
            color="error"
            onClick={cancel}
            sx={{ mt: 1 }}
          >
            Cancel
          </Button>
        </Box>
      )}

      {(syncState.status === 'connecting' ||
        syncState.status === 'handshaking' ||
        syncState.status === 'awaitingApproval' ||
        syncState.status === 'exchangingLogs' ||
        syncState.status === 'syncing' ||
        syncState.status === 'computing') && (
        <Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={18} aria-label="Sync in progress" />
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              {syncState.status === 'connecting' && `Connecting to ${syncState.peerName}…`}
              {syncState.status === 'handshaking' && `Handshaking with ${syncState.peerName}…`}
              {syncState.status === 'awaitingApproval' &&
                `Awaiting approval from ${syncState.peerName}…`}
              {syncState.status === 'exchangingLogs' &&
                `Exchanging activity logs with ${syncState.peerName}…`}
              {syncState.status === 'syncing' &&
                (syncState.current > 0
                  ? `Comparing ${syncState.current}/${syncState.candidateCount} items with ${syncState.peerName}…`
                  : `Checking ${syncState.candidateCount} item${syncState.candidateCount === 1 ? '' : 's'} with ${syncState.peerName}…`)}
              {syncState.status === 'computing' &&
                (syncState.current < syncState.total
                  ? `Computing ${syncState.current}/${syncState.total} changes with ${syncState.peerName}…`
                  : `Sending updates to ${syncState.peerName}…`)}
            </Typography>
          </Box>
          <Button
            data-testid="nearby-cancel-btn"
            variant="text"
            color="error"
            onClick={cancel}
            sx={{ mt: 1 }}
          >
            Cancel
          </Button>
        </Box>
      )}

      {syncState.status === 'done' && (
        <Box data-testid="nearby-status-done">
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
            <CheckCircleOutlineIcon color="success" />
            <Typography variant="body2">
              {syncState.itemsExchanged === 0
                ? `Already up to date with ${syncState.peerName}`
                : `Synced ${syncState.itemsExchanged} item${syncState.itemsExchanged === 1 ? '' : 's'} with ${syncState.peerName}`}
            </Typography>
          </Box>
          <Button variant="contained" onClick={restart} sx={{ mr: 1 }}>
            Sync Another
          </Button>
          <Button variant="text" onClick={() => window.close()}>
            Done
          </Button>
        </Box>
      )}

      {syncState.status === 'idle' && (
        <Box data-testid="nearby-status-idle">
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              mb: 2,
            }}
          >
            Sync your notes with a nearby device over Wi-Fi or Bluetooth.
          </Typography>
          <Button variant="contained" onClick={restart}>
            Start Nearby Sync
          </Button>
        </Box>
      )}

      {syncState.status === 'failed' && (
        <Box>
          <Alert severity="error" sx={{ mb: 2 }}>
            {syncState.error}
          </Alert>
          <Button variant="contained" onClick={restart}>
            Try Again
          </Button>
        </Box>
      )}

      {/* Trust approval dialog — shown when the remote device is unknown */}
      <Dialog open={approval !== null} onClose={denyDevice}>
        <DialogTitle>Trust this device?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            <strong>{approval?.hostname}</strong> wants to sync notes with this Mac.
            {approval?.sharedSdKeys && approval.sharedSdKeys.length > 0 && (
              <>
                {' '}
                Shared storage{approval.sharedSdKeys.length === 1 ? '' : 's'}:{' '}
                {approval.sharedSdKeys.join(', ')}.
              </>
            )}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={denyDevice} color="error">
            Deny
          </Button>
          <Button onClick={approveDevice} variant="contained">
            Trust &amp; Sync
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
