/**
 * CloudSyncWarningBanner
 *
 * A dismissible top-of-window info banner that appears when a Storage Directory
 * lives inside a cloud sync folder (Google Drive, Dropbox, OneDrive, or iCloud
 * without aggressive eviction enabled).
 *
 * For providers that support programmatic pinning (iCloud, GDrive) it shows a
 * "Keep Downloaded" action. For others (Dropbox, OneDrive) it shows inline
 * manual instructions.
 *
 * The eviction-risk / blocking dialog for iCloud + Optimize Mac Storage is
 * handled in the main process (sd-init-handler.ts), not here.
 */

import { useState, useEffect } from 'react';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Button from '@mui/material/Button';
import Box from '@mui/material/Box';
import Collapse from '@mui/material/Collapse';
import Typography from '@mui/material/Typography';

type CloudSyncProvider = 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';

interface CloudSyncWarning {
  sdId: string;
  provider: CloudSyncProvider;
  providerName: string;
  canAutoPin: boolean;
}

const LEARN_MORE_URL = 'https://notecove.app/docs/guide/cloud-sync-offline';

/** Per-provider manual instructions shown when "Show Instructions" is clicked */
const MANUAL_INSTRUCTIONS: Record<string, string> = {
  dropbox: 'Open Dropbox, right-click your NoteCove folder, and choose "Make available offline".',
  onedrive:
    'Open OneDrive, right-click your NoteCove folder, and choose "Always keep on this device".',
};

export function CloudSyncWarningBanner() {
  const [warning, setWarning] = useState<CloudSyncWarning | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [pinning, setPinning] = useState(false);

  useEffect(() => {
    const cleanup = window.electronAPI.sd.onCloudSyncWarning((data) => {
      setWarning(data);
      setShowInstructions(false);
    });
    return cleanup;
  }, []);

  if (!warning) return null;

  const handleKeepDownloaded = async () => {
    setPinning(true);
    try {
      await window.electronAPI.sd.pinCloudSync({
        sdId: warning.sdId,
        provider: warning.provider,
      });
    } finally {
      setPinning(false);
      setWarning(null);
    }
  };

  const handleDismiss = async () => {
    await window.electronAPI.sd.dismissCloudSyncWarning({ sdId: warning.sdId });
    setWarning(null);
  };

  const handleLearnMore = () => {
    void window.electronAPI.shell.openExternal(LEARN_MORE_URL);
  };

  const instructions = MANUAL_INSTRUCTIONS[warning.provider];

  return (
    <Alert
      severity="info"
      onClose={() => void handleDismiss()}
      aria-label="Cloud sync warning"
      role="alert"
      aria-live="assertive"
      sx={{
        borderRadius: 0,
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 1400, // above MUI Dialog (1300)
        '& .MuiAlert-message': { width: '100%' },
      }}
      action={
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          {warning.canAutoPin ? (
            <Button
              size="small"
              variant="contained"
              color="info"
              disabled={pinning}
              onClick={() => void handleKeepDownloaded()}
            >
              Keep Downloaded
            </Button>
          ) : (
            <Button
              size="small"
              variant="outlined"
              color="info"
              onClick={() => setShowInstructions((v) => !v)}
            >
              Show Instructions
            </Button>
          )}
          <Button size="small" color="info" onClick={handleLearnMore}>
            Learn More
          </Button>
          <Button size="small" color="inherit" onClick={() => void handleDismiss()}>
            Dismiss
          </Button>
        </Box>
      }
    >
      <AlertTitle>Your data is stored in {warning.providerName}</AlertTitle>
      Cloud storage providers can remove local copies of files, which would prevent NoteCove from
      accessing your data.
      <Collapse in={showInstructions && !!instructions}>
        <Typography variant="body2" sx={{ mt: 1 }}>
          {instructions}
        </Typography>
      </Collapse>
    </Alert>
  );
}
