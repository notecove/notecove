/**
 * Encryption settings of one encrypted storage space: how this device unlocks it, the local
 * password, the shared passphrase and the key slots (passphrases and the recovery key).
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';
import { BetaChip } from './BetaChip';
import DeleteIcon from '@mui/icons-material/Delete';

const MIN_PASSPHRASE_LENGTH = 8;
const MIN_LOCAL_PASSWORD_LENGTH = 8;

type Details = Awaited<ReturnType<typeof window.electronAPI.sd.encryption.details>>;
type Message = { severity: 'success' | 'error'; text: string };

export interface SdEncryptionDialogProps {
  open: boolean;
  sd: { id: string; name: string };
  onClose: () => void;
}

export const SdEncryptionDialog: React.FC<SdEncryptionDialogProps> = ({ open, sd, onClose }) => {
  const [details, setDetails] = useState<Details | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);

  const [switchingToPassword, setSwitchingToPassword] = useState(false);
  const [initialLocalPassword, setInitialLocalPassword] = useState('');
  const [oldLocal, setOldLocal] = useState('');
  const [newLocal, setNewLocal] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');

  const load = useCallback(async () => {
    try {
      setDetails(await window.electronAPI.sd.encryption.details(sd.id));
    } catch (error) {
      setMessage({ severity: 'error', text: errorText(error) });
    }
  }, [sd.id]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  /** Runs an action, shows its outcome and refreshes the details. */
  const run = async (
    action: () => Promise<Message | null>,
    opts: { reload?: boolean } = {}
  ): Promise<void> => {
    setBusy(true);
    setMessage(null);
    try {
      const outcome = await action();
      if (outcome) setMessage(outcome);
      if (opts.reload !== false) await load();
    } catch (error) {
      setMessage({ severity: 'error', text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const enc = window.electronAPI.sd.encryption;

  const chooseMode = (mode: 'passwordless' | 'password'): void => {
    if (!details || mode === details.mode) {
      setSwitchingToPassword(false);
      return;
    }
    if (mode === 'password') {
      setSwitchingToPassword(true);
      return;
    }
    setSwitchingToPassword(false);
    void run(async () => {
      const r = await enc.setUnlockMode(sd.id, 'passwordless');
      if (r.status === 'changed') {
        return { severity: 'success', text: 'This device now unlocks automatically.' };
      }
      return { severity: 'error', text: modeProblem(r.status) };
    });
  };

  const usePassword = (): void => {
    void run(async () => {
      const r = await enc.setUnlockMode(sd.id, 'password', initialLocalPassword);
      if (r.status !== 'changed') return { severity: 'error', text: modeProblem(r.status) };
      setSwitchingToPassword(false);
      setInitialLocalPassword('');
      return { severity: 'success', text: 'This device now asks for a password.' };
    });
  };

  const changeLocal = (): void => {
    void run(async () => {
      const r = await enc.changeLocalPassword(sd.id, oldLocal, newLocal);
      if (r.status === 'changed') {
        setOldLocal('');
        setNewLocal('');
        return { severity: 'success', text: 'Local password changed.' };
      }
      return {
        severity: 'error',
        text:
          r.status === 'wrong-secret'
            ? 'The current local password is wrong.'
            : 'This device does not use a local password.',
      };
    });
  };

  const changePassphrase = (): void => {
    void run(async () => {
      const r = await enc.changePassphrase(sd.id, oldPass, newPass);
      if (r.status === 'changed') {
        setOldPass('');
        setNewPass('');
        setConfirmPass('');
        return { severity: 'success', text: 'Passphrase changed.' };
      }
      return {
        severity: 'error',
        text:
          r.status === 'wrong-secret'
            ? 'The current passphrase is wrong.'
            : 'The key files have not finished syncing to this device yet. Try again shortly.',
      };
    });
  };

  const removeSlot = (slotId: string): void => {
    void run(async () => {
      const r = await enc.removeSlot(sd.id, slotId);
      if (r.status === 'removed') return { severity: 'success', text: 'Passphrase removed.' };
      return {
        severity: 'error',
        text:
          r.reason === 'last-passphrase-slot'
            ? 'This is the only passphrase; add another one before removing it.'
            : 'The recovery key cannot be removed.',
      };
    });
  };

  const lockNow = (): void => {
    void run(
      async () => {
        const r = await window.electronAPI.sd.lock(sd.id);
        if (r.status === 'locked') {
          onClose();
          return null;
        }
        return { severity: 'error', text: 'This storage space cannot be locked.' };
      },
      { reload: false }
    );
  };

  const passphraseSlots = details?.slots.filter((s) => s.kind === 'passphrase') ?? [];
  const mode = details?.mode ?? null;
  const passphraseValid =
    oldPass.length > 0 && newPass.length >= MIN_PASSPHRASE_LENGTH && newPass === confirmPass;

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        Encryption — {sd.name}
        <BetaChip />
      </DialogTitle>
      <DialogContent>
        {message && (
          <Alert severity={message.severity} sx={{ mb: 2 }}>
            {message.text}
          </Alert>
        )}
        {details?.locked && (
          <Alert severity="info" sx={{ mb: 2 }}>
            This storage space is locked. Unlock it to change how this device unlocks it.
          </Alert>
        )}

        {details && (
          <>
            <Typography variant="subtitle1" gutterBottom>
              Unlock mode
            </Typography>
            <FormControl disabled={busy || details.locked}>
              <RadioGroup
                value={switchingToPassword ? 'password' : (mode ?? '')}
                onChange={(e) => {
                  chooseMode(e.target.value as 'passwordless' | 'password');
                }}
              >
                <FormControlLabel
                  value="passwordless"
                  control={<Radio />}
                  disabled={!details.passwordlessAvailable}
                  label="Unlock automatically on this device"
                />
                <FormControlLabel
                  value="password"
                  control={<Radio />}
                  label="Ask for a password on this device"
                />
              </RadioGroup>
            </FormControl>
            {!details.passwordlessAvailable && (
              <Typography variant="body2" color="text.secondary">
                Automatic unlock needs a secure system keyring, which is not available here.
              </Typography>
            )}
            {switchingToPassword && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1, alignItems: 'center' }}>
                <TextField
                  size="small"
                  type="password"
                  label="New local password"
                  helperText={`At least ${MIN_LOCAL_PASSWORD_LENGTH} characters`}
                  value={initialLocalPassword}
                  autoComplete="new-password"
                  onChange={(e) => {
                    setInitialLocalPassword(e.target.value);
                  }}
                />
                <Button
                  variant="contained"
                  disabled={busy || initialLocalPassword.length < MIN_LOCAL_PASSWORD_LENGTH}
                  onClick={usePassword}
                >
                  Use password
                </Button>
              </Box>
            )}

            {mode === 'password' && (
              <>
                <Divider sx={{ my: 2 }} />
                <Typography variant="subtitle1" gutterBottom>
                  Local password
                </Typography>
                <Typography variant="body2" color="text.secondary" gutterBottom>
                  Only used on this device. Other devices are not affected.
                </Typography>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                  <TextField
                    size="small"
                    type="password"
                    label="Current local password"
                    value={oldLocal}
                    autoComplete="current-password"
                    onChange={(e) => {
                      setOldLocal(e.target.value);
                    }}
                  />
                  <TextField
                    size="small"
                    type="password"
                    label="New local password"
                    helperText={`At least ${MIN_LOCAL_PASSWORD_LENGTH} characters`}
                    value={newLocal}
                    autoComplete="new-password"
                    onChange={(e) => {
                      setNewLocal(e.target.value);
                    }}
                  />
                  <Button
                    variant="outlined"
                    disabled={
                      busy ||
                      details.locked ||
                      !oldLocal ||
                      newLocal.length < MIN_LOCAL_PASSWORD_LENGTH
                    }
                    onClick={changeLocal}
                  >
                    Change local password
                  </Button>
                </Box>
              </>
            )}

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle1" gutterBottom>
              Storage passphrase
            </Typography>
            <Alert severity="warning" sx={{ mb: 1 }}>
              Changing the passphrase does not lock anyone out. Devices that have already unlocked
              this storage space keep access.
            </Alert>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxWidth: 320 }}>
              <TextField
                size="small"
                type="password"
                label="Current passphrase"
                value={oldPass}
                autoComplete="off"
                onChange={(e) => {
                  setOldPass(e.target.value);
                }}
              />
              <TextField
                size="small"
                type="password"
                label="New passphrase"
                value={newPass}
                autoComplete="new-password"
                helperText={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
                onChange={(e) => {
                  setNewPass(e.target.value);
                }}
              />
              <TextField
                size="small"
                type="password"
                label="Confirm new passphrase"
                value={confirmPass}
                autoComplete="new-password"
                onChange={(e) => {
                  setConfirmPass(e.target.value);
                }}
              />
              <Button
                variant="outlined"
                disabled={busy || !passphraseValid}
                onClick={changePassphrase}
              >
                Change passphrase
              </Button>
            </Box>

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle1" gutterBottom>
              Key slots
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Removing a passphrase only stops it being used to unlock. It does not cut off devices
              that have already unlocked this storage space.
            </Typography>
            <List dense>
              {details.slots.map((slot) => (
                <ListItem
                  key={slot.slotId}
                  secondaryAction={
                    slot.kind === 'passphrase' && passphraseSlots.length > 1 ? (
                      <IconButton
                        edge="end"
                        aria-label="Remove passphrase"
                        disabled={busy}
                        onClick={() => {
                          removeSlot(slot.slotId);
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    ) : undefined
                  }
                >
                  <ListItemText
                    primary={slot.kind === 'recovery' ? 'Recovery key' : 'Passphrase'}
                    secondary={`Added ${new Date(slot.createdAt).toLocaleDateString()}`}
                  />
                </ListItem>
              ))}
            </List>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {mode === 'password' && !details?.locked && (
          <Button onClick={lockNow} disabled={busy} sx={{ mr: 'auto' }}>
            Lock now
          </Button>
        )}
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};

function modeProblem(status: string): string {
  switch (status) {
    case 'locked':
      return 'Unlock this storage space first.';
    case 'passwordless-unavailable':
      return 'Automatic unlock needs a secure system keyring, which is not available here.';
    case 'local-password-required':
      return 'Enter a local password.';
    default:
      return 'Could not change the unlock mode.';
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
