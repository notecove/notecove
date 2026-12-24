/**
 * "Enter the passphrase" section for joining an existing encrypted storage space.
 */

import React, { useEffect } from 'react';
import type { WizardAttach } from './types';
import { wizardStyles } from './styles';
import { PASSWORDLESS_UNAVAILABLE_NOTICE } from './passwordless-unavailable-notice';

interface AttachSectionProps {
  keysPresent: boolean;
  value: WizardAttach;
  onChange: (value: WizardAttach) => void;
  /** False when there is no system keyring (default true) */
  passwordlessAvailable?: boolean;
}

const inputStyle: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: '14px',
  borderRadius: '6px',
  border: '1px solid #ccc',
  width: '100%',
  boxSizing: 'border-box',
};

export function AttachSection({
  keysPresent,
  value,
  onChange,
  passwordlessAvailable = true,
}: AttachSectionProps): React.ReactElement {
  // Without a keyring only password mode works, so don't leave the unusable default selected
  useEffect(() => {
    if (!passwordlessAvailable && value.mode === 'passwordless') {
      onChange({ ...value, mode: 'password' });
    }
  }, [passwordlessAvailable, value, onChange]);

  if (!keysPresent) {
    return (
      <div style={wizardStyles.warningBox}>
        This storage space is encrypted, but its keys are still syncing to this folder. Try again in
        a moment.
      </div>
    );
  }
  const what = value.useRecoveryKey ? 'Recovery key' : 'Passphrase';
  return (
    <div style={wizardStyles.fieldGroup}>
      <div style={wizardStyles.infoBox}>
        This storage space is encrypted. Enter its {what.toLowerCase()} to add it.
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
        <label htmlFor="attach-secret" style={wizardStyles.label}>
          {what}
          <input
            id="attach-secret"
            aria-label={what}
            type={value.useRecoveryKey ? 'text' : 'password'}
            value={value.secret}
            style={inputStyle}
            onChange={(e) => {
              onChange({ ...value, secret: e.target.value });
            }}
          />
        </label>
        <button
          type="button"
          style={{ ...wizardStyles.buttonSecondary, alignSelf: 'flex-start' }}
          onClick={() => {
            onChange({ ...value, useRecoveryKey: !value.useRecoveryKey, secret: '' });
          }}
        >
          {value.useRecoveryKey ? 'Use the passphrase instead' : 'Use the recovery key instead'}
        </button>
        <label
          htmlFor="attach-mode-auto"
          style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}
        >
          <input
            id="attach-mode-auto"
            aria-label="Unlock automatically on this device"
            type="radio"
            name="attach-mode"
            checked={value.mode === 'passwordless'}
            disabled={!passwordlessAvailable}
            onChange={() => {
              onChange({ ...value, mode: 'passwordless' });
            }}
          />
          Unlock automatically on this device
        </label>
        <label
          htmlFor="attach-mode-password"
          style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}
        >
          <input
            id="attach-mode-password"
            aria-label="Ask for a password when NoteCove starts"
            type="radio"
            name="attach-mode"
            checked={value.mode === 'password'}
            onChange={() => {
              onChange({ ...value, mode: 'password' });
            }}
          />
          Ask for a password when NoteCove starts
        </label>
        {!passwordlessAvailable && (
          <p role="note" style={{ margin: 0, fontSize: '13px', color: '#555' }}>
            {PASSWORDLESS_UNAVAILABLE_NOTICE}
          </p>
        )}
        {value.mode === 'password' && (
          <label htmlFor="attach-local" style={wizardStyles.label}>
            Local password
            <input
              id="attach-local"
              aria-label="Local password"
              type="password"
              value={value.localPassword}
              style={inputStyle}
              onChange={(e) => {
                onChange({ ...value, localPassword: e.target.value });
              }}
            />
          </label>
        )}
      </div>
    </div>
  );
}
