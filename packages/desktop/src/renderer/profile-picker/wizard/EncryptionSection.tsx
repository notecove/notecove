/**
 * Optional "encrypt my notes" section of the storage step.
 */

import React from 'react';
import type { WizardEncryption } from './types';
import { MIN_PASSPHRASE_LENGTH } from './types';
import { wizardStyles } from './styles';
import { ENCRYPTION_SCOPE_NOTICE } from '../../src/components/Settings/encryption-scope-notice';

interface EncryptionSectionProps {
  value: WizardEncryption;
  onChange: (value: WizardEncryption) => void;
}

const inputStyle: React.CSSProperties = {
  padding: '10px 12px',
  fontSize: '14px',
  borderRadius: '6px',
  border: '1px solid #ccc',
  width: '100%',
  boxSizing: 'border-box',
};

export function EncryptionSection({ value, onChange }: EncryptionSectionProps): React.ReactElement {
  const mismatch = value.confirm.length > 0 && value.confirm !== value.passphrase;
  return (
    <div style={wizardStyles.fieldGroup}>
      <label
        htmlFor="enc-enabled"
        style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}
      >
        <input
          id="enc-enabled"
          aria-label="Encrypt my notes"
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => {
            onChange({ ...value, enabled: e.target.checked });
          }}
        />
        Encrypt my notes
      </label>

      {value.enabled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
          <p role="note" style={{ margin: 0, fontSize: '13px', color: '#555' }}>
            {ENCRYPTION_SCOPE_NOTICE}
          </p>
          <div>
            <label htmlFor="enc-passphrase" style={wizardStyles.label}>
              Passphrase
              <input
                id="enc-passphrase"
                aria-label="Passphrase"
                type="password"
                value={value.passphrase}
                style={inputStyle}
                onChange={(e) => {
                  onChange({ ...value, passphrase: e.target.value });
                }}
              />
            </label>
            <div style={{ fontSize: '12px', color: '#666' }}>
              At least {MIN_PASSPHRASE_LENGTH} characters. You will also get a recovery key.
            </div>
          </div>
          <div>
            <label htmlFor="enc-confirm" style={wizardStyles.label}>
              Confirm passphrase
              <input
                id="enc-confirm"
                aria-label="Confirm passphrase"
                type="password"
                value={value.confirm}
                aria-invalid={mismatch}
                style={{ ...inputStyle, ...(mismatch ? { borderColor: '#d32f2f' } : {}) }}
                onChange={(e) => {
                  onChange({ ...value, confirm: e.target.value });
                }}
              />
            </label>
          </div>
          <div>
            <label
              htmlFor="enc-mode-auto"
              style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}
            >
              <input
                id="enc-mode-auto"
                aria-label="Unlock automatically on this device"
                type="radio"
                name="enc-mode"
                checked={value.mode === 'passwordless'}
                onChange={() => {
                  onChange({ ...value, mode: 'passwordless' });
                }}
              />
              Unlock automatically on this device
            </label>
            <label
              htmlFor="enc-mode-password"
              style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '14px' }}
            >
              <input
                id="enc-mode-password"
                aria-label="Ask for a password when NoteCove starts"
                type="radio"
                name="enc-mode"
                checked={value.mode === 'password'}
                onChange={() => {
                  onChange({ ...value, mode: 'password' });
                }}
              />
              Ask for a password when NoteCove starts
            </label>
          </div>
          {value.mode === 'password' && (
            <div>
              <label htmlFor="enc-local" style={wizardStyles.label}>
                Local password
                <input
                  id="enc-local"
                  aria-label="Local password"
                  type="password"
                  value={value.localPassword}
                  style={inputStyle}
                  onChange={(e) => {
                    onChange({ ...value, localPassword: e.target.value });
                  }}
                />
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
