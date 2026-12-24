/**
 * RemoteCliInstallDialog
 *
 * Drives installCliOnRemote (via the remoteCliInstall preload bridge) against a remote
 * host over SSH, with a live streaming progress/log panel. Modeled on ImportDialog's
 * useEffect + onProgress + cleanup subscription pattern, not CliDialog's single-await
 * spinner pattern, since this operation can take a while and streams progress lines.
 */

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Checkbox,
  FormControlLabel,
  IconButton,
  Box,
  Typography,
  Alert,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { DialogHeader } from '../DialogHeader/DialogHeader';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

export interface RemoteCliInstallDialogProps {
  open: boolean;
  onClose: () => void;
}

type Step = 'form' | 'installing' | 'complete';

interface ProgressLine {
  line: string;
  error?: boolean;
}

export const RemoteCliInstallDialog: React.FC<RemoteCliInstallDialogProps> = ({
  open,
  onClose,
}) => {
  const [step, setStep] = useState<Step>('form');
  const [sshHost, setSshHost] = useState('');
  const [sshOpts, setSshOpts] = useState('');
  const [repoRoot, setRepoRoot] = useState('');
  const [force, setForce] = useState(false);
  const [progressLines, setProgressLines] = useState<ProgressLine[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [result, setResult] = useState<{ success: boolean; error?: string } | null>(null);

  // Reset all state when the dialog is closed, mirroring ImportDialog's close-reset effect.
  useEffect(() => {
    if (!open) {
      setStep('form');
      setSshHost('');
      setSshOpts('');
      setRepoRoot('');
      setForce(false);
      setProgressLines([]);
      setAnnouncement('');
      setResult(null);
    }
  }, [open]);

  // Subscribe to streamed progress only while an install is in flight.
  useEffect(() => {
    if (step !== 'installing') {
      return;
    }
    const unsubscribe = window.electronAPI.remoteCliInstall.onProgress((progress) => {
      setProgressLines((prev) => [...prev, progress]);
      setAnnouncement(progress.line);
    });
    return unsubscribe;
  }, [step]);

  const handleInstall = (): void => {
    const request: {
      sshHost: string;
      sshOpts?: string[];
      repoRoot?: string;
      force?: boolean;
    } = { sshHost: sshHost.trim() };
    const trimmedOpts = sshOpts.trim();
    if (trimmedOpts) {
      request.sshOpts = trimmedOpts.split(/\s+/);
    }
    const trimmedRepoRoot = repoRoot.trim();
    if (trimmedRepoRoot) {
      request.repoRoot = trimmedRepoRoot;
    }
    if (force) {
      request.force = true;
    }

    setStep('installing');
    setProgressLines([]);
    void window.electronAPI.remoteCliInstall.install(request).then((installResult) => {
      setResult(installResult);
      setAnnouncement(
        installResult.success ? 'Install complete' : (installResult.error ?? 'Install failed')
      );
      setStep('complete');
    });
  };

  const handleClose = (): void => {
    if (step === 'installing') {
      return;
    }
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="remote-cli-install-dialog-title"
    >
      <DialogHeader
        titleId="remote-cli-install-dialog-title"
        title="Install CLI on Remote Host"
        actions={
          <IconButton
            aria-label="Close"
            onClick={handleClose}
            disabled={step === 'installing'}
            size="small"
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        }
      />
      <DialogContent>
        <LiveAnnouncement
          message={announcement}
          severity={result && !result.success ? 'error' : 'status'}
          data-testid="remote-cli-install-announcement"
        />

        {step === 'form' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            <TextField
              label="Remote host"
              placeholder="e.g. user@host.example.com"
              value={sshHost}
              onChange={(e) => setSshHost(e.target.value)}
              fullWidth
              required
            />
            <TextField
              label="SSH options"
              placeholder="e.g. -p 2222"
              helperText="Extra arguments passed to ssh, space-separated"
              value={sshOpts}
              onChange={(e) => setSshOpts(e.target.value)}
              fullWidth
            />
            <TextField
              label="Repository root"
              placeholder="e.g. /opt/notecove"
              helperText="Remote path to clone/build into, if not the default"
              value={repoRoot}
              onChange={(e) => setRepoRoot(e.target.value)}
              fullWidth
            />
            <FormControlLabel
              control={<Checkbox checked={force} onChange={(e) => setForce(e.target.checked)} />}
              label="Force reinstall"
            />
          </Box>
        )}

        {(step === 'installing' || step === 'complete') && (
          <Box sx={{ mt: 1 }}>
            {step === 'complete' && result && (
              <Alert
                severity={result.success ? 'success' : 'error'}
                sx={{ mb: 2 }}
                data-testid="remote-cli-install-result"
              >
                {result.success ? 'Install complete' : result.error}
              </Alert>
            )}
            <Typography variant="subtitle2" gutterBottom>
              Progress
            </Typography>
            <Box
              data-testid="remote-cli-install-log"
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
        <Button onClick={handleClose} disabled={step === 'installing'}>
          Cancel
        </Button>
        {step === 'form' && (
          <Button onClick={handleInstall} variant="contained" disabled={sshHost.trim() === ''}>
            Install
          </Button>
        )}
        {step === 'complete' && (
          <Button onClick={handleClose} variant="contained">
            Done
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};
