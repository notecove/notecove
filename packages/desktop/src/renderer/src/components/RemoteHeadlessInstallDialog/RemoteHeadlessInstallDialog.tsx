/**
 * RemoteHeadlessInstallDialog
 *
 * Drives installHeadlessOnRemote (via the remoteHeadlessInstall preload bridge) against
 * a remote host over SSH, with a live streaming progress/log panel. Modeled on
 * RemoteCliInstallDialog's useEffect + onProgress + cleanup subscription pattern, with
 * the addition of profile targeting (by name or by id, per Phase 1's ProfileTarget) —
 * unlike the plain CLI install, a headless daemon always runs under a profile. A
 * name/existing-profiles mismatch surfaces as an ordinary progress line (see
 * ensure-profile.ts's onWarning callback), so no separate UI is needed for it beyond the
 * streaming log panel already here.
 */

import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Radio,
  RadioGroup,
  FormControlLabel,
  FormLabel,
  IconButton,
  Box,
  Typography,
  Alert,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { DialogHeader } from '../DialogHeader/DialogHeader';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

export interface RemoteHeadlessInstallDialogProps {
  open: boolean;
  onClose: () => void;
}

type Step = 'form' | 'installing' | 'complete';
type ProfileTargetMode = 'name' | 'id';

interface ProgressLine {
  line: string;
  error?: boolean;
}

export const RemoteHeadlessInstallDialog: React.FC<RemoteHeadlessInstallDialogProps> = ({
  open,
  onClose,
}) => {
  const [step, setStep] = useState<Step>('form');
  const [sshHost, setSshHost] = useState('');
  const [sshOpts, setSshOpts] = useState('');
  const [repoRoot, setRepoRoot] = useState('');
  const [profileTargetMode, setProfileTargetMode] = useState<ProfileTargetMode>('name');
  const [profileName, setProfileName] = useState('');
  const [profileId, setProfileId] = useState('');
  const [progressLines, setProgressLines] = useState<ProgressLine[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [result, setResult] = useState<{ success: boolean; error?: string } | null>(null);

  // Reset all state when the dialog is closed, mirroring RemoteCliInstallDialog's
  // close-reset effect.
  useEffect(() => {
    if (!open) {
      setStep('form');
      setSshHost('');
      setSshOpts('');
      setRepoRoot('');
      setProfileTargetMode('name');
      setProfileName('');
      setProfileId('');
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
    const unsubscribe = window.electronAPI.remoteHeadlessInstall.onProgress((progress) => {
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
      profile?: string;
      profileId?: string;
    } = { sshHost: sshHost.trim() };
    const trimmedOpts = sshOpts.trim();
    if (trimmedOpts) {
      request.sshOpts = trimmedOpts.split(/\s+/);
    }
    const trimmedRepoRoot = repoRoot.trim();
    if (trimmedRepoRoot) {
      request.repoRoot = trimmedRepoRoot;
    }
    if (profileTargetMode === 'id') {
      const trimmedProfileId = profileId.trim();
      if (trimmedProfileId) {
        request.profileId = trimmedProfileId;
      }
    } else {
      const trimmedProfileName = profileName.trim();
      if (trimmedProfileName) {
        request.profile = trimmedProfileName;
      }
    }

    setStep('installing');
    setProgressLines([]);
    void window.electronAPI.remoteHeadlessInstall.install(request).then((installResult) => {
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
      aria-labelledby="remote-headless-install-dialog-title"
    >
      <DialogHeader
        titleId="remote-headless-install-dialog-title"
        title="Install Headless on Remote Host"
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
          data-testid="remote-headless-install-announcement"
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
            <Box>
              <FormLabel component="legend" sx={{ fontSize: '0.85rem', mb: 0.5 }}>
                Profile target
              </FormLabel>
              <RadioGroup
                row
                value={profileTargetMode}
                onChange={(e) => setProfileTargetMode(e.target.value as ProfileTargetMode)}
              >
                <FormControlLabel value="name" control={<Radio />} label="By name" />
                <FormControlLabel value="id" control={<Radio />} label="By ID" />
              </RadioGroup>
              {profileTargetMode === 'name' ? (
                <TextField
                  label="Profile name"
                  placeholder="default"
                  helperText="Created on the remote if it doesn't exist yet"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  fullWidth
                />
              ) : (
                <TextField
                  label="Profile ID"
                  helperText="Must already exist on the remote"
                  value={profileId}
                  onChange={(e) => setProfileId(e.target.value)}
                  fullWidth
                />
              )}
            </Box>
          </Box>
        )}

        {(step === 'installing' || step === 'complete') && (
          <Box sx={{ mt: 1 }}>
            {step === 'complete' && result && (
              <Alert
                severity={result.success ? 'success' : 'error'}
                sx={{ mb: 2 }}
                data-testid="remote-headless-install-result"
              >
                {result.success ? 'Install complete' : result.error}
              </Alert>
            )}
            <Typography variant="subtitle2" gutterBottom>
              Progress
            </Typography>
            <Box
              data-testid="remote-headless-install-log"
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
