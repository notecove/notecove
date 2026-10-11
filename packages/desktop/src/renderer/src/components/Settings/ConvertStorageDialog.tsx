/**
 * Encrypt a plaintext storage space, or decrypt an encrypted one.
 *
 * Both copy the storage space into a new, empty location under a new identity; the original
 * stays on disk untouched (frozen) and is removed from this profile.
 */

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  LinearProgress,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

const MIN_PASSPHRASE_LENGTH = 8;

export interface ConvertStorageDialogProps {
  open: boolean;
  sd: { id: string; name: string; path: string; encrypted?: boolean };
  onClose: () => void;
  /** Called with the new storage space id once the user has finished (after the recovery key step) */
  onConverted: (newSdId: string) => void;
}

type Phase = 'form' | 'working' | 'recovery';

export const ConvertStorageDialog: React.FC<ConvertStorageDialogProps> = ({
  open,
  sd,
  onClose,
  onConverted,
}) => {
  const decrypting = sd.encrypted === true;
  const [name, setName] = useState(`${sd.name} (${decrypting ? 'decrypted' : 'encrypted'})`);
  const [parent, setParent] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [phase, setPhase] = useState<Phase>('form');
  const [error, setError] = useState<string | null>(null);
  const [filesCopied, setFilesCopied] = useState(0);
  const [result, setResult] = useState<{ newSdId: string; recoveryKey?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  useEffect(() => {
    if (phase !== 'working') return;
    return window.electronAPI.sd.onConversionProgress((p) => {
      if (p.sdId === sd.id) setFilesCopied(p.filesCopied);
    });
  }, [phase, sd.id]);

  const trimmedName = name.trim();
  const targetPath = parent && trimmedName ? `${parent}/${trimmedName}` : null;
  const passphraseOk =
    decrypting || (passphrase.length >= MIN_PASSPHRASE_LENGTH && passphrase === confirm);
  const canStart = targetPath !== null && passphraseOk && phase === 'form';

  const choose = async (): Promise<void> => {
    const picked = await window.electronAPI.sd.selectPath(parent ?? undefined);
    if (picked) setParent(picked);
  };

  const start = async (): Promise<void> => {
    if (!targetPath) return;
    setError(null);
    setFilesCopied(0);
    setPhase('working');
    try {
      if (decrypting) {
        const r = await window.electronAPI.sd.decrypt({
          sdId: sd.id,
          targetPath,
          name: trimmedName,
        });
        onConverted(r.newSdId);
        onClose();
        return;
      }
      const r = await window.electronAPI.sd.encrypt({
        sdId: sd.id,
        targetPath,
        name: trimmedName,
        passphrase,
      });
      setResult(r);
      setPhase('recovery');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPhase('form');
    }
  };

  const copyKey = async (key: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(key);
      setCopyFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  const finish = (): void => {
    if (result) onConverted(result.newSdId);
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={phase === 'form' ? onClose : undefined}
      maxWidth="sm"
      fullWidth
      aria-labelledby="convert-sd-title"
    >
      <DialogTitle id="convert-sd-title">
        {decrypting ? 'Decrypt storage space' : 'Encrypt storage space'}
      </DialogTitle>

      {phase === 'recovery' && result?.recoveryKey ? (
        <>
          <DialogContent>
            <Alert severity="warning" sx={{ mb: 2 }}>
              Save this recovery key somewhere safe. It is the only way back in if you forget the
              passphrase, and it will not be shown again.
            </Alert>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
              <Typography
                component="pre"
                sx={{
                  fontFamily: 'monospace',
                  userSelect: 'all',
                  whiteSpace: 'pre-wrap',
                  flex: 1,
                  minWidth: 0,
                  m: 0,
                }}
              >
                {result.recoveryKey.split('-').map((group, i, all) => (
                  <React.Fragment key={i}>
                    {group}
                    {i < all.length - 1 && (
                      <>
                        -<wbr />
                      </>
                    )}
                  </React.Fragment>
                ))}
              </Typography>
              <Tooltip title={copied ? 'Copied' : 'Copy to clipboard'}>
                <IconButton
                  aria-label="Copy recovery key"
                  onClick={() => {
                    void copyKey(result.recoveryKey ?? '');
                  }}
                >
                  {copied ? <CheckIcon /> : <ContentCopyIcon />}
                </IconButton>
              </Tooltip>
            </Box>
            {copyFailed && (
              <Typography variant="caption" color="error" role="alert">
                Could not copy to the clipboard. Select the key and copy it manually.
              </Typography>
            )}
            {copied && (
              <Typography variant="caption" color="success.main" role="status">
                Copied to clipboard
              </Typography>
            )}
            <FormControlLabel
              sx={{ mt: 2 }}
              control={
                <Checkbox
                  checked={saved}
                  onChange={(e) => {
                    setSaved(e.target.checked);
                  }}
                />
              }
              label="I have saved the recovery key"
            />
          </DialogContent>
          <DialogActions>
            <Button variant="contained" disabled={!saved} onClick={finish}>
              Done
            </Button>
          </DialogActions>
        </>
      ) : (
        <>
          <DialogContent>
            {decrypting ? (
              <Alert severity="warning" sx={{ mb: 2 }}>
                The decrypted copy will not be protected: anyone who can read that folder can read
                your notes. The encrypted original stays where it is, but is removed from this
                profile.
              </Alert>
            ) : (
              <Typography variant="body2" sx={{ mb: 2 }}>
                Your notes are copied into a new encrypted storage space. The original stays where
                it is, unchanged, and is removed from this profile once the copy succeeds.
              </Typography>
            )}
            {error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}
            <TextField
              margin="dense"
              label="Name"
              fullWidth
              value={name}
              disabled={phase === 'working'}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, my: 1 }}>
              <Button
                variant="outlined"
                disabled={phase === 'working'}
                onClick={() => void choose()}
              >
                Choose location…
              </Button>
              <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                {targetPath ?? 'No location chosen'}
              </Typography>
            </Box>
            {!decrypting && (
              <>
                <TextField
                  margin="dense"
                  label="Passphrase"
                  type="password"
                  fullWidth
                  value={passphrase}
                  disabled={phase === 'working'}
                  helperText={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
                  onChange={(e) => {
                    setPassphrase(e.target.value);
                  }}
                />
                <TextField
                  margin="dense"
                  label="Confirm passphrase"
                  type="password"
                  fullWidth
                  value={confirm}
                  disabled={phase === 'working'}
                  error={confirm.length > 0 && confirm !== passphrase}
                  onChange={(e) => {
                    setConfirm(e.target.value);
                  }}
                />
              </>
            )}
            {phase === 'working' && (
              <Box sx={{ mt: 2 }}>
                <LinearProgress />
                <Typography variant="body2" sx={{ mt: 1 }}>
                  {filesCopied} files copied…
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={phase === 'working'}>
              Cancel
            </Button>
            <Button variant="contained" disabled={!canStart} onClick={() => void start()}>
              {decrypting ? 'Decrypt' : 'Encrypt'}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
};
