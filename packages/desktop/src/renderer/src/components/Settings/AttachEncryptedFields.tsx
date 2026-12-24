/**
 * Secret + device-unlock choice for adding an existing encrypted storage space.
 */

import React from 'react';
import {
  Button,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';

export interface AttachEncryptedInput {
  useRecoveryKey: boolean;
  secret: string;
  mode: 'passwordless' | 'password';
  localPassword: string;
}

export const emptyAttachInput = (): AttachEncryptedInput => ({
  useRecoveryKey: false,
  secret: '',
  mode: 'passwordless',
  localPassword: '',
});

export const isAttachInputValid = (v: AttachEncryptedInput): boolean =>
  v.secret.trim().length > 0 && (v.mode === 'passwordless' || v.localPassword.length > 0);

/** The options (beyond name/path) to pass to the IPC call for this input. */
export const toAttachOptions = (
  v: AttachEncryptedInput
): {
  secret: { passphrase: string } | { recoveryKey: string };
  mode?: 'password';
  localPassword?: string;
} => {
  const secret = v.useRecoveryKey ? { recoveryKey: v.secret.trim() } : { passphrase: v.secret };
  return v.mode === 'password'
    ? { secret, mode: 'password', localPassword: v.localPassword }
    : { secret };
};

export interface AttachEncryptedFieldsProps {
  value: AttachEncryptedInput;
  onChange: (value: AttachEncryptedInput) => void;
  disabled?: boolean;
}

export const AttachEncryptedFields: React.FC<AttachEncryptedFieldsProps> = ({
  value,
  onChange,
  disabled = false,
}) => (
  <>
    <TextField
      margin="dense"
      label={value.useRecoveryKey ? 'Recovery key' : 'Passphrase'}
      type={value.useRecoveryKey ? 'text' : 'password'}
      fullWidth
      value={value.secret}
      disabled={disabled}
      onChange={(e) => {
        onChange({ ...value, secret: e.target.value });
      }}
    />
    <Button
      size="small"
      aria-label={
        value.useRecoveryKey ? 'Use the passphrase instead' : 'Use the recovery key instead'
      }
      disabled={disabled}
      onClick={() => {
        onChange({ ...value, useRecoveryKey: !value.useRecoveryKey, secret: '' });
      }}
    >
      {value.useRecoveryKey ? 'Use the passphrase instead' : 'Use the recovery key instead'}
    </Button>
    <FormControl sx={{ mt: 1, display: 'block' }} disabled={disabled}>
      <FormLabel>On this device</FormLabel>
      <RadioGroup
        value={value.mode}
        onChange={(e) => {
          onChange({ ...value, mode: e.target.value as AttachEncryptedInput['mode'] });
        }}
      >
        <FormControlLabel
          value="passwordless"
          control={<Radio />}
          label="Unlock automatically (key kept in the system keychain)"
        />
        <FormControlLabel
          value="password"
          control={<Radio />}
          label="Ask for a password when NoteCove starts"
        />
      </RadioGroup>
    </FormControl>
    {value.mode === 'password' && (
      <>
        <TextField
          margin="dense"
          label="Local password"
          type="password"
          fullWidth
          value={value.localPassword}
          disabled={disabled}
          onChange={(e) => {
            onChange({ ...value, localPassword: e.target.value });
          }}
        />
        <Typography variant="caption" color="text.secondary">
          This password only unlocks the space on this device.
        </Typography>
      </>
    )}
  </>
);
