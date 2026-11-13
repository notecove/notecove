/**
 * ManageRemoteInstallsDialog
 *
 * Lists the Phase 4 registry (AppConfig.remoteInstalls) and lets the user re-run an
 * install against an existing entry (Upgrade — reuses Phase 5/6's install orchestration
 * via the remoteInstallManagement preload bridge, so the record is updated in place) or
 * remove a local bookkeeping entry (Remove — never touches the remote host). Upgrade's
 * progress streams over the same per-kind channel Phase 5/6 already use
 * (remoteCliInstall.onProgress for 'cli' entries, remoteHeadlessInstall.onProgress for
 * 'headless' entries), matching whichever entry is currently being upgraded.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  IconButton,
  Box,
  Typography,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { DialogHeader } from '../DialogHeader/DialogHeader';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

export interface ManageRemoteInstallsDialogProps {
  open: boolean;
  onClose: () => void;
}

interface ProfileTarget {
  id?: string;
  name?: string;
}

interface RemoteInstallRecordBase {
  id: string;
  sshHost: string;
  sshOpts?: string;
  lastDeployedVersion: string;
  lastDeployedAt: number;
}

interface RemoteCliInstallRecord extends RemoteInstallRecordBase {
  kind: 'cli';
}

interface RemoteHeadlessInstallRecord extends RemoteInstallRecordBase {
  kind: 'headless';
  profile: ProfileTarget;
}

type RemoteInstallRecord = RemoteCliInstallRecord | RemoteHeadlessInstallRecord;

interface ProgressLine {
  line: string;
  error?: boolean;
}

function describeProfile(profile: ProfileTarget): string {
  if (profile.id) {
    return `id: ${profile.id}`;
  }
  if (profile.name) {
    return `name: ${profile.name}`;
  }
  return '—';
}

export const ManageRemoteInstallsDialog: React.FC<ManageRemoteInstallsDialogProps> = ({
  open,
  onClose,
}) => {
  const [installs, setInstalls] = useState<RemoteInstallRecord[]>([]);
  const [upgradingId, setUpgradingId] = useState<string | null>(null);
  const [progressLines, setProgressLines] = useState<ProgressLine[]>([]);
  const [announcement, setAnnouncement] = useState('');

  const refresh = useCallback(() => {
    void window.electronAPI.remoteInstallManagement.list().then((result) => {
      setInstalls(result.installs);
    });
  }, []);

  useEffect(() => {
    if (open) {
      refresh();
    } else {
      setUpgradingId(null);
      setProgressLines([]);
      setAnnouncement('');
    }
  }, [open, refresh]);

  const upgradingRecord = installs.find((i) => i.id === upgradingId) ?? null;

  // Subscribe to whichever progress channel matches the entry currently being upgraded.
  useEffect(() => {
    if (!upgradingRecord) {
      return;
    }
    const api =
      upgradingRecord.kind === 'cli'
        ? window.electronAPI.remoteCliInstall
        : window.electronAPI.remoteHeadlessInstall;
    const unsubscribe = api.onProgress((progress: ProgressLine) => {
      setProgressLines((prev) => [...prev, progress]);
      setAnnouncement(progress.line);
    });
    return unsubscribe;
  }, [upgradingRecord]);

  const handleUpgrade = (record: RemoteInstallRecord): void => {
    setUpgradingId(record.id);
    setProgressLines([]);
    void window.electronAPI.remoteInstallManagement.upgrade(record.id).then((result) => {
      setAnnouncement(result.success ? 'Upgrade complete' : (result.error ?? 'Upgrade failed'));
      setUpgradingId(null);
      refresh();
    });
  };

  const handleRemove = (record: RemoteInstallRecord): void => {
    void window.electronAPI.remoteInstallManagement.remove(record.id).then(() => {
      refresh();
    });
  };

  const handleClose = (): void => {
    if (upgradingId !== null) {
      return;
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="manage-remote-installs-dialog-title"
    >
      <DialogHeader
        titleId="manage-remote-installs-dialog-title"
        title="Manage Remote Installs"
        actions={
          <IconButton
            aria-label="Close"
            onClick={handleClose}
            disabled={upgradingId !== null}
            size="small"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        }
      />
      <DialogContent>
        <LiveAnnouncement
          message={announcement}
          severity="status"
          data-testid="manage-remote-installs-announcement"
        />

        {installs.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            No remote installs yet.
          </Typography>
        ) : (
          <Table size="small" aria-label="Remote installs">
            <TableHead>
              <TableRow>
                <TableCell>Host</TableCell>
                <TableCell>Kind</TableCell>
                <TableCell>Profile</TableCell>
                <TableCell>Version</TableCell>
                <TableCell>Last deployed</TableCell>
                <TableCell>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {installs.map((record) => (
                <TableRow key={record.id}>
                  <TableCell component="th" scope="row">
                    {record.sshHost}
                  </TableCell>
                  <TableCell>{record.kind}</TableCell>
                  <TableCell>
                    {record.kind === 'headless' ? describeProfile(record.profile) : '—'}
                  </TableCell>
                  <TableCell>{record.lastDeployedVersion}</TableCell>
                  <TableCell>{new Date(record.lastDeployedAt).toLocaleString()}</TableCell>
                  <TableCell>
                    <Button
                      size="small"
                      aria-label={`Upgrade ${record.sshHost}`}
                      onClick={() => handleUpgrade(record)}
                      disabled={upgradingId !== null}
                    >
                      Upgrade
                    </Button>
                    <Button
                      size="small"
                      aria-label={`Remove ${record.sshHost}`}
                      onClick={() => handleRemove(record)}
                      disabled={upgradingId !== null}
                    >
                      Remove
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {upgradingRecord && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" gutterBottom>
              Upgrading {upgradingRecord.sshHost}…
            </Typography>
            <Box
              data-testid="manage-remote-installs-log"
              sx={{
                maxHeight: 240,
                overflowY: 'auto',
                bgcolor: 'action.hover',
                borderRadius: 1,
                p: 1,
                fontFamily: 'monospace',
                fontSize: '0.8rem',
              }}
            >
              {progressLines.map((p, i) => (
                <Typography
                  key={i}
                  component="div"
                  variant="body2"
                  color={p.error ? 'error' : 'text.primary'}
                  sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}
                >
                  {p.line}
                </Typography>
              ))}
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={upgradingId !== null}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
};
