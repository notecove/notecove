/**
 * UpgradeRemoteInstallsPrompt
 *
 * Shown automatically at startup (see App.tsx's remote-install-nag effect) when one
 * or more known remote CLI/headless installs (AppConfig.remoteInstalls) are running an
 * older version than this app and aren't currently snoozed (remote-install-staleness.ts).
 * Per entry: "Upgrade Now" re-runs the install (reusing Phase 5/6's install
 * orchestration via the remoteInstallManagement preload bridge, same as
 * ManageRemoteInstallsDialog — progress streams over the matching per-kind channel), or
 * "Remind Me Later" records a 24-hour snooze (remote-install-upgrade-snooze.ts). Either
 * action removes that row; the prompt closes itself once no stale entries remain.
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

export interface UpgradeRemoteInstallsPromptProps {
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

export const UpgradeRemoteInstallsPrompt: React.FC<UpgradeRemoteInstallsPromptProps> = ({
  open,
  onClose,
}) => {
  const [installs, setInstalls] = useState<RemoteInstallRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [progressLines, setProgressLines] = useState<ProgressLine[]>([]);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (!open) {
      setInstalls([]);
      setBusyId(null);
      setProgressLines([]);
      setAnnouncement('');
      return;
    }
    void window.electronAPI.remoteInstallManagement.getStale().then((result) => {
      setInstalls(result.installs);
      if (result.installs.length === 0) {
        onClose();
      }
    });
    // onClose is intentionally omitted: closing must not re-trigger this fetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const busyRecord = installs.find((i) => i.id === busyId) ?? null;

  // Subscribe to whichever progress channel matches the entry currently being upgraded.
  useEffect(() => {
    if (!busyRecord) {
      return;
    }
    const api =
      busyRecord.kind === 'cli'
        ? window.electronAPI.remoteCliInstall
        : window.electronAPI.remoteHeadlessInstall;
    const unsubscribe = api.onProgress((progress: ProgressLine) => {
      setProgressLines((prev) => [...prev, progress]);
      setAnnouncement(progress.line);
    });
    return unsubscribe;
  }, [busyRecord]);

  const removeRow = useCallback(
    (id: string) => {
      setInstalls((prev) => {
        const next = prev.filter((i) => i.id !== id);
        if (next.length === 0) {
          onClose();
        }
        return next;
      });
    },
    [onClose]
  );

  const handleUpgrade = (record: RemoteInstallRecord): void => {
    setBusyId(record.id);
    setProgressLines([]);
    void window.electronAPI.remoteInstallManagement.upgrade(record.id).then((result) => {
      setAnnouncement(result.success ? 'Upgrade complete' : (result.error ?? 'Upgrade failed'));
      setBusyId(null);
      removeRow(record.id);
    });
  };

  const handleSnooze = (record: RemoteInstallRecord): void => {
    void window.electronAPI.remoteInstallManagement.snooze(record.id).then(() => {
      removeRow(record.id);
    });
  };

  const handleClose = (): void => {
    if (busyId !== null) {
      return;
    }
    onClose();
  };

  if (installs.length === 0) {
    return null;
  }

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="upgrade-remote-installs-dialog-title"
    >
      <DialogHeader
        titleId="upgrade-remote-installs-dialog-title"
        title="Remote Install Upgrade Available"
        actions={
          <IconButton
            aria-label="Close"
            onClick={handleClose}
            disabled={busyId !== null}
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
          data-testid="upgrade-remote-installs-announcement"
        />

        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          The following remote installs are running an older version of NoteCove.
        </Typography>

        <Table size="small" aria-label="Stale remote installs">
          <TableHead>
            <TableRow>
              <TableCell>Host</TableCell>
              <TableCell>Version</TableCell>
              <TableCell>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {installs.map((record) => (
              <TableRow key={record.id}>
                <TableCell component="th" scope="row">
                  {record.sshHost}
                </TableCell>
                <TableCell>{record.lastDeployedVersion}</TableCell>
                <TableCell>
                  <Button
                    size="small"
                    aria-label={`Upgrade Now ${record.sshHost}`}
                    onClick={() => handleUpgrade(record)}
                    disabled={busyId !== null}
                  >
                    Upgrade Now
                  </Button>
                  <Button
                    size="small"
                    aria-label={`Remind Me Later ${record.sshHost}`}
                    onClick={() => handleSnooze(record)}
                    disabled={busyId !== null}
                  >
                    Remind Me Later
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {busyRecord && (
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" gutterBottom>
              Upgrading {busyRecord.sshHost}…
            </Typography>
            <Box
              data-testid="upgrade-remote-installs-log"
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
        <Button onClick={handleClose} disabled={busyId !== null}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
};
