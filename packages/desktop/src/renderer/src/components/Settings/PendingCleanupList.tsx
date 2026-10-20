/**
 * "Come back later" cleanup list: a storage space was converted (encrypted or decrypted) and the
 * user declined the immediate offer in ConvertStorageDialog to delete the old, pre-conversion
 * copy. This offers the same backup-and-delete flow for each declined record, plus a Dismiss that
 * only clears the tracking record without touching disk.
 */

import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, List, ListItem, Typography } from '@mui/material';

interface PendingDeletion {
  sdId: string;
  path: string;
  name: string;
  wasEncrypted: boolean;
  newSdId: string;
  recordedAt: number;
}

export const PendingCleanupList: React.FC = () => {
  const [items, setItems] = useState<PendingDeletion[]>([]);
  const [caughtUp, setCaughtUp] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [rowMessage, setRowMessage] = useState<Record<string, string>>({});

  useEffect(() => {
    void window.electronAPI.sd.listPendingDeletions().then(setItems);
  }, []);

  useEffect(() => {
    const apply = (status: {
      perSd: { sdId: string; pendingCount: number; initialSyncComplete: boolean }[];
    }): void => {
      setCaughtUp(
        Object.fromEntries(
          items.map((item) => [
            item.sdId,
            status.perSd.some(
              (s) => s.sdId === item.newSdId && s.initialSyncComplete && s.pendingCount === 0
            ),
          ])
        )
      );
    };
    void window.electronAPI.sync.getStatus().then(apply);
    return window.electronAPI.sync.onStatusChanged(apply);
  }, [items]);

  const deleteNow = async (item: PendingDeletion): Promise<void> => {
    setRowMessage((m) => ({ ...m, [item.sdId]: '' }));
    setBusy((b) => ({ ...b, [item.sdId]: true }));
    try {
      const defaultLocation = await window.electronAPI.sd.getDefaultBackupLocation();
      const dest = await window.electronAPI.sd.selectPath(defaultLocation);
      if (!dest) {
        setBusy((b) => ({ ...b, [item.sdId]: false }));
        return;
      }
      const result = await window.electronAPI.sd.deletePendingSdNow(item.sdId, dest);
      if (result.status === 'already-gone') {
        setRowMessage((m) => ({
          ...m,
          [item.sdId]: 'The old copy is already gone from disk. Dismiss to clear this entry.',
        }));
        setBusy((b) => ({ ...b, [item.sdId]: false }));
        return;
      }
      setItems((prev) => prev.filter((i) => i.sdId !== item.sdId));
    } catch (e) {
      setRowMessage((m) => ({ ...m, [item.sdId]: e instanceof Error ? e.message : String(e) }));
      setBusy((b) => ({ ...b, [item.sdId]: false }));
    }
  };

  const dismiss = async (item: PendingDeletion): Promise<void> => {
    await window.electronAPI.sd.dismissPendingDeletion(item.sdId);
    setItems((prev) => prev.filter((i) => i.sdId !== item.sdId));
  };

  if (items.length === 0) return null;

  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="h6" component="h3" sx={{ mb: 1 }}>
        Pending Cleanup
      </Typography>
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
        These storage spaces were converted, but their old, pre-conversion copy is still on disk.
      </Typography>
      <List>
        {items.map((item) => {
          const ok = caughtUp[item.sdId] === true;
          const message = rowMessage[item.sdId];
          return (
            <ListItem
              key={item.sdId}
              sx={{ display: 'block', border: 1, borderColor: 'divider', borderRadius: 1, mb: 1 }}
            >
              <Typography variant="subtitle1">{item.name}</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {item.path}
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                {new Date(item.recordedAt).toLocaleDateString()}
              </Typography>
              {message && (
                <Alert severity="info" sx={{ mt: 1 }}>
                  {message}
                </Alert>
              )}
              {!ok && !message && (
                <Alert severity="info" sx={{ mt: 1 }}>
                  Delete Now is disabled until the new storage space has fully synced.
                </Alert>
              )}
              <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', mt: 1 }}>
                <Button size="small" disabled={busy[item.sdId]} onClick={() => void dismiss(item)}>
                  Dismiss
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  color="error"
                  disabled={busy[item.sdId] || !ok}
                  onClick={() => void deleteNow(item)}
                >
                  Delete Now
                </Button>
              </Box>
            </ListItem>
          );
        })}
      </List>
    </Box>
  );
};
