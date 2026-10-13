/**
 * SdLockBanner
 *
 * Shown while encrypted storage spaces are locked (their key is not held on this device). Prompts
 * for the secret when the window opens, and keeps a banner with an Unlock action afterwards.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';

/** Matches the main process's rule for local passwords */
const MIN_LOCAL_PASSWORD_LENGTH = 8;

type Mode = 'passwordless' | 'password';

interface LockedSd {
  sdId: string;
  name: string;
  mode: Mode | null;
}

type Failure = 'wrong-secret' | 'not-synced' | 'no-cached-key' | 'error' | null;

const FAILURE_TEXT: Record<Exclude<Failure, null>, string> = {
  'wrong-secret': 'That is incorrect. Try again.',
  'not-synced':
    "The encryption key hasn't synced to this device yet. Try again once sync finishes.",
  'no-cached-key': 'This device has no saved key for this storage space. Use the passphrase.',
  error: 'Could not unlock this storage space.',
};

function UnlockDialog({
  sd,
  onClose,
  onUnlocked,
}: {
  sd: LockedSd;
  onClose: () => void;
  onUnlocked: () => void;
}) {
  const hasLocalPassword = sd.mode === 'password';
  const [useRecovery, setUseRecovery] = useState(false);
  const [secret, setSecret] = useState('');
  const [newLocalPassword, setNewLocalPassword] = useState('');
  const [needsLocalPassword, setNeedsLocalPassword] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    setBusy(true);
    setFailure(null);
    const input = hasLocalPassword
      ? { localPassword: secret }
      : useRecovery
        ? { recoveryKey: secret }
        : { passphrase: secret };
    try {
      const out = needsLocalPassword
        ? await window.electronAPI.sd.unlock(sd.sdId, input, {
            mode: 'password',
            localPassword: newLocalPassword,
          })
        : await window.electronAPI.sd.unlock(sd.sdId, input);
      if (out.status === 'unlocked') {
        onUnlocked();
        return;
      }
      if (out.status === 'local-password-required') {
        setNeedsLocalPassword(true);
      } else {
        setFailure(out.status);
        setSecret('');
      }
    } catch {
      setFailure('error');
      setSecret('');
    } finally {
      setBusy(false);
    }
  };

  const canSubmit =
    !busy &&
    secret !== '' &&
    (!needsLocalPassword || newLocalPassword.length >= MIN_LOCAL_PASSWORD_LENGTH);
  const submitOnEnter = (e: KeyboardEvent<HTMLElement>): void => {
    if (e.key === 'Enter' && canSubmit) void submit();
  };

  const label = hasLocalPassword ? 'Local password' : useRecovery ? 'Recovery key' : 'Passphrase';

  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Unlock “{sd.name}”</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ mb: 2 }}>
          This storage space is encrypted and locked.
        </DialogContentText>
        <TextField
          // eslint-disable-next-line jsx-a11y/no-autofocus -- dialog opened by a user action
          autoFocus
          fullWidth
          type="password"
          label={label}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          onKeyDown={submitOnEnter}
          margin="dense"
        />
        {needsLocalPassword && (
          <TextField
            fullWidth
            type="password"
            label="New local password"
            value={newLocalPassword}
            onChange={(e) => setNewLocalPassword(e.target.value)}
            onKeyDown={submitOnEnter}
            margin="dense"
            helperText={`Required to unlock on this device with a password. At least ${MIN_LOCAL_PASSWORD_LENGTH} characters.`}
          />
        )}
        {failure && (
          <Alert severity="error" sx={{ mt: 1 }}>
            {FAILURE_TEXT[failure]}
          </Alert>
        )}
        {!hasLocalPassword && (
          <Button size="small" sx={{ mt: 1 }} onClick={() => setUseRecovery((v) => !v)}>
            {useRecovery ? 'Use passphrase' : 'Use recovery key'}
          </Button>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Later</Button>
        <Button variant="contained" disabled={!canSubmit} onClick={() => void submit()}>
          Unlock
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function SdLockBanner() {
  const [locked, setLocked] = useState<LockedSd[]>([]);
  const [prompting, setPrompting] = useState<string | null>(null);
  // SDs reported unlocked by an event; an in-flight initial load must not resurrect them
  const unlockedSeen = useRef(new Set<string>());

  useEffect(() => {
    let active = true;
    void window.electronAPI.sd.getLockStates().then((list) => {
      if (!active) return;
      const now = list
        .filter((s) => s.locked && !unlockedSeen.current.has(s.sdId))
        .map((s) => ({ sdId: s.sdId, name: s.name, mode: s.mode }));
      setLocked(now);
      if (now[0]) setPrompting(now[0].sdId); // startup prompt
    });
    const off = window.electronAPI.sd.onLockStateChanged(({ sdId, state }) => {
      if (state === 'unlocked') {
        unlockedSeen.current.add(sdId);
        setLocked((prev) => prev.filter((s) => s.sdId !== sdId));
        setPrompting((p) => (p === sdId ? null : p));
        return;
      }
      unlockedSeen.current.delete(sdId);
      void window.electronAPI.sd.getLockStates().then((list) => {
        const s = list.find((x) => x.sdId === sdId);
        if (!active || !s) return;
        setLocked((prev) => [
          ...prev.filter((x) => x.sdId !== sdId),
          { sdId, name: s.name, mode: s.mode },
        ]);
      });
    });
    return () => {
      active = false;
      off();
    };
  }, []);

  if (locked.length === 0) return null;
  const dialogSd = locked.find((s) => s.sdId === prompting);

  return (
    <>
      {locked.map((s) => (
        <Alert
          key={s.sdId}
          severity="info"
          sx={{ borderRadius: 0 }}
          action={
            <Button color="inherit" size="small" onClick={() => setPrompting(s.sdId)}>
              Unlock…
            </Button>
          }
        >
          “{s.name}” is encrypted and locked.
        </Alert>
      ))}
      {dialogSd && (
        <UnlockDialog
          key={dialogSd.sdId}
          sd={dialogSd}
          onClose={() => setPrompting(null)}
          onUnlocked={() => {
            setLocked((prev) => prev.filter((x) => x.sdId !== dialogSd.sdId));
            setPrompting(null);
          }}
        />
      )}
    </>
  );
}
