/**
 * Retroactive cleanup for an orphaned SD (GH #59): a storage directory converted
 * (encrypted/decrypted) before the auto-offer in ConvertStorageDialog/PendingCleanupList existed.
 * The app has no back-pointer to it, so the user browses to it via the native folder picker; this
 * verifies it, warns, then backs it up and deletes it the same way the auto-offer does.
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@mui/material';

type Phase = 'picking' | 'verifying' | 'warning' | 'deleting' | 'done' | 'error';

interface OrphanInfo {
  sdId: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
  targetRegistered: boolean;
  targetCaughtUp: boolean | null;
}

export const OrphanSdCleanupDialog: React.FC<{ open: boolean; onClose: () => void }> = ({
  open,
  onClose,
}) => {
  const [phase, setPhase] = useState<Phase>('picking');
  const [sdPath, setSdPath] = useState<string | null>(null);
  const [info, setInfo] = useState<OrphanInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhase('picking');
    setSdPath(null);
    setInfo(null);
    setError(null);

    void (async () => {
      const picked = await window.electronAPI.sd.selectPath();
      if (!picked) {
        onClose();
        return;
      }
      setSdPath(picked);
      setPhase('verifying');
      try {
        const result = await window.electronAPI.sd.verifyOrphanSd(picked);
        setInfo(result);
        setPhase('warning');
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        setPhase('error');
      }
    })();
    // Only re-run when the dialog is (re-)opened, not on every onClose identity change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const confirmDelete = async (): Promise<void> => {
    if (!sdPath) return;
    try {
      const defaultLocation = await window.electronAPI.sd.getDefaultBackupLocation();
      const dest = await window.electronAPI.sd.selectPath(defaultLocation);
      if (!dest) return;

      setPhase('deleting');
      await window.electronAPI.sd.deleteOrphanSdNow(sdPath, dest);
      setPhase('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPhase('error');
    }
  };

  if (!open) return null;

  const busy = phase === 'picking' || phase === 'verifying' || phase === 'deleting';
  const deleteDisabled = info?.targetRegistered === true && info.targetCaughtUp === false;

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Clean Up Old Storage Directory</DialogTitle>
      <DialogContent>
        {busy && (
          <Box sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
            <CircularProgress />
          </Box>
        )}

        {phase === 'warning' && info && (
          <>
            <Alert severity="warning" sx={{ mb: 2 }}>
              This folder contains an old, pre-
              {info.direction === 'decrypt' ? 'decryption' : 'encryption'} copy of a storage space.
              Deleting it is optional. If you choose to delete it now, NoteCove first backs it up to
              a folder you choose, then removes the original — this cannot be undone once you delete
              that backup yourself.
            </Alert>
            {info.targetRegistered && info.targetCaughtUp === false && (
              <Alert severity="error" sx={{ mb: 2 }}>
                The storage space this was converted to hasn&apos;t fully synced yet. Wait until it
                catches up before deleting this old copy.
              </Alert>
            )}
            {!info.targetRegistered && (
              <Alert severity="info" sx={{ mb: 2 }}>
                The storage space this was converted to isn&apos;t registered in this profile, so
                NoteCove can&apos;t confirm it has fully synced. Make sure it&apos;s safe elsewhere
                before deleting this old copy.
              </Alert>
            )}
          </>
        )}

        {phase === 'done' && (
          <Alert severity="success">
            The old storage directory has been backed up and removed.
          </Alert>
        )}

        {phase === 'error' && error && <Alert severity="error">{error}</Alert>}
      </DialogContent>
      <DialogActions>
        {phase === 'warning' && (
          <>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              variant="contained"
              color="error"
              disabled={deleteDisabled}
              onClick={() => {
                void confirmDelete();
              }}
            >
              Delete Old Copy…
            </Button>
          </>
        )}
        {(phase === 'done' || phase === 'error') && <Button onClick={onClose}>Done</Button>}
      </DialogActions>
    </Dialog>
  );
};
