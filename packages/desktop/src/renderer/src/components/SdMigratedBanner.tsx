/**
 * SdMigratedBanner
 *
 * Shown when a storage directory was encrypted or decrypted (copied to a new directory) from
 * another device. The old directory is frozen, so this tells the user to attach the new copy.
 */

import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';

interface MigratedSd {
  sdId: string;
  name: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
}

export function SdMigratedBanner() {
  const [migrated, setMigrated] = useState<MigratedSd[]>([]);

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
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                setMigrated((prev) => prev.filter((x) => x.sdId !== m.sdId));
              }}
            >
              Dismiss
            </Button>
          }
        >
          {`"${m.name}" was ${m.direction === 'encrypt' ? 'encrypted' : 'decrypted'} on another device. This copy is now read-only. Add the new storage directory to keep editing.`}
        </Alert>
      ))}
    </>
  );
}
