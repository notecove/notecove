/**
 * Passphrase + device-unlock choice for a new encrypted storage space.
 */

import React from 'react';
import {
  Alert,
  AlertTitle,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormLabel,
  Radio,
  RadioGroup,
  TextField,
  Typography,
} from '@mui/material';

import {
  ENCRYPTION_BETA,
  ENCRYPTION_BETA_WARNING,
  ENCRYPTION_BETA_ACK_LABEL,
} from '@notecove/shared';
import { ENCRYPTION_SCOPE_NOTICE } from './encryption-scope-notice';

export const MIN_PASSPHRASE_LENGTH = 8;

export interface EncryptionInput {
  passphrase: string;
  confirm: string;
  mode: 'passwordless' | 'password';
  localPassword: string;
  /** The user acknowledged the encryption beta warning (GH #49) */
  betaAcknowledged: boolean;
}

export const emptyEncryptionInput = (): EncryptionInput => ({
  passphrase: '',
  confirm: '',
  mode: 'passwordless',
  localPassword: '',
  betaAcknowledged: false,
});

export const isEncryptionInputValid = (v: EncryptionInput): boolean =>
  (!ENCRYPTION_BETA || v.betaAcknowledged) &&
  v.passphrase.length >= MIN_PASSPHRASE_LENGTH &&
  v.passphrase === v.confirm &&
  (v.mode === 'passwordless' || v.localPassword.length > 0);

/** The options to pass to the IPC call for this input. */
export const toEncryptionOptions = (
  v: EncryptionInput
): { passphrase: string; mode?: 'password'; localPassword?: string } =>
  v.mode === 'password'
    ? { passphrase: v.passphrase, mode: 'password', localPassword: v.localPassword }
    : { passphrase: v.passphrase };

export interface EncryptionFieldsProps {
  value: EncryptionInput;
  onChange: (value: EncryptionInput) => void;
  disabled?: boolean;
  /** Extra sentence shown inside the beta warning (e.g. what happens to the original) */
  betaNote?: string;
}

export const EncryptionFields: React.FC<EncryptionFieldsProps> = ({
  value,
  onChange,
  disabled = false,
  betaNote,
}) => (
  <>
    {ENCRYPTION_BETA && (
      <>
        <Alert severity="warning" role="note" sx={{ mt: 1 }}>
          <AlertTitle>Beta</AlertTitle>
          {ENCRYPTION_BETA_WARNING}
          {betaNote && (
            <Typography variant="body2" sx={{ mt: 1 }}>
              {betaNote}
            </Typography>
          )}
        </Alert>
        <FormControlLabel
          sx={{ display: 'block' }}
          control={
            <Checkbox
              checked={value.betaAcknowledged}
              disabled={disabled}
              onChange={(e) => {
                onChange({ ...value, betaAcknowledged: e.target.checked });
              }}
            />
          }
          label={ENCRYPTION_BETA_ACK_LABEL}
        />
      </>
    )}
    <Alert severity="info" role="note" sx={{ mt: 1 }}>
      {ENCRYPTION_SCOPE_NOTICE}
    </Alert>
    <TextField
      margin="dense"
      label="Passphrase"
      type="password"
      fullWidth
      value={value.passphrase}
      disabled={disabled}
      helperText={`At least ${MIN_PASSPHRASE_LENGTH} characters`}
      onChange={(e) => {
        onChange({ ...value, passphrase: e.target.value });
      }}
    />
    <TextField
      margin="dense"
      label="Confirm passphrase"
      type="password"
      fullWidth
      value={value.confirm}
      disabled={disabled}
      error={value.confirm.length > 0 && value.confirm !== value.passphrase}
      onChange={(e) => {
        onChange({ ...value, confirm: e.target.value });
      }}
    />
    <FormControl sx={{ mt: 1 }} disabled={disabled}>
      <FormLabel>On this device</FormLabel>
      <RadioGroup
        value={value.mode}
        onChange={(e) => {
          onChange({ ...value, mode: e.target.value as EncryptionInput['mode'] });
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
          This password only unlocks the space on this device; the passphrase is still needed on
          other devices.
        </Typography>
      </>
    )}
  </>
);
