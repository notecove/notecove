/**
 * SdMigratedBanner
 *
 * Shown when a storage directory was encrypted or decrypted (copied to a new directory) from
 * another device. The old directory is frozen, so this tells the user to attach the new copy.
 */

import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';

interface MigratedSd {
  sdId: string;
  name: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
}

export function SdMigratedBanner() {
  const [migrated, setMigrated] = useState<MigratedSd[]>([]);
  const [confirming, setConfirming] = useState<MigratedSd | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unfreeze = async (m: MigratedSd): Promise<void> => {
    setError(null);
    try {
      await window.electronAPI.sd.unfreeze(m.sdId);
      setConfirming(null);
    } catch (e) {
      setError(`Could not unfreeze "${m.name}": ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  useEffect(() => {
    let active = true;
    const add = (info: MigratedSd): void => {
      setMigrated((prev) => [...prev.filter((m) => m.sdId !== info.sdId), info]);
    };
    void window.electronAPI.sd.getMigratedSds().then((list) => {
      if (active) list.forEach(add);
    });
    const offMigrated = window.electronAPI.sd.onMigrated(add);
    const offCleared = window.electronAPI.sd.onMigrationCleared((sdId) => {
      setMigrated((prev) => prev.filter((m) => m.sdId !== sdId));
    });
    return () => {
      active = false;
      offMigrated();
      offCleared();
    };
  }, []);

  if (migrated.length === 0) return null;

  return (
    <>
      {migrated.map((m) => (
        <Alert
          key={m.sdId}
          severity="warning"
          sx={{ borderRadius: 0 }}
          action={
            <>
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  setError(null);
                  setConfirming(m);
                }}
              >
                Unfreeze…
              </Button>
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  setMigrated((prev) => prev.filter((x) => x.sdId !== m.sdId));
                }}
              >
                Dismiss
              </Button>
            </>
          }
        >
          {`"${m.name}" was ${m.direction === 'encrypt' ? 'encrypted' : 'decrypted'} into a new storage directory. This copy is now read-only. Add the new storage directory to keep editing, or unfreeze this one if the conversion did not finish.`}
        </Alert>
      ))}
      <Dialog
        open={confirming !== null}
        onClose={() => {
          setConfirming(null);
        }}
      >
        <DialogTitle>{`Unfreeze "${confirming?.name ?? ''}"?`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Only do this if the conversion never finished. If the new copy was completed, changes
            you make here will not appear in the converted copy.
          </DialogContentText>
          {error && (
            <DialogContentText color="error" sx={{ mt: 1 }}>
              {error}
            </DialogContentText>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setConfirming(null);
            }}
          >
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              if (confirming) void unfreeze(confirming);
            }}
          >
            Unfreeze and keep editing
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
