/**
 * Optional "encrypt my notes" section of the storage step.
 */

import React, { useEffect } from 'react';
import type { WizardEncryption } from './types';
import { MIN_PASSPHRASE_LENGTH } from './types';
import { wizardStyles } from './styles';
import { PASSWORDLESS_UNAVAILABLE_NOTICE } from './passwordless-unavailable-notice';
import { ENCRYPTION_SCOPE_NOTICE } from '../../src/components/Settings/encryption-scope-notice';
import {
  ENCRYPTION_BETA,
  ENCRYPTION_BETA_WARNING,
  ENCRYPTION_BETA_ACK_LABEL,
} from '@notecove/shared';

interface EncryptionSectionProps {
  value: WizardEncryption;
  onChange: (value: WizardEncryption) => void;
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

export function EncryptionSection({
  value,
  onChange,
  passwordlessAvailable = true,
}: EncryptionSectionProps): React.ReactElement {
  // Without a keyring only password mode works, so don't leave the unusable default selected
  useEffect(() => {
    if (!passwordlessAvailable && value.enabled && value.mode === 'passwordless') {
      onChange({ ...value, mode: 'password' });
    }
  }, [passwordlessAvailable, value, onChange]);

  const mismatch = value.confirm.length > 0 && value.confirm !== value.passphrase;
  return (
    <div style={wizardStyles.fieldGroup}>
      <label
        htmlFor="enc-enabled"
        style={{
          display: 'flex',
          gap: '8px',
          alignItems: 'center',
          fontSize: '14px',
          padding: '6px 0',
        }}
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
        <span
          style={{
            fontSize: '11px',
            padding: '1px 6px',
            borderRadius: '10px',
            border: '1px solid #ed6c02',
            color: '#ed6c02',
          }}
        >
          Beta
        </span>
      </label>

      {value.enabled && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '10px' }}>
          <p role="note" style={{ margin: 0, fontSize: '13px', color: '#555' }}>
            {ENCRYPTION_SCOPE_NOTICE}
          </p>
          {ENCRYPTION_BETA && (
            <>
              <p role="note" style={wizardStyles.betaWarningBox}>
                <strong>Beta: </strong>
                {ENCRYPTION_BETA_WARNING}
              </p>
              <label
                htmlFor="enc-beta-ack"
                style={{
                  display: 'flex',
                  gap: '8px',
                  alignItems: 'center',
                  fontSize: '14px',
                  padding: '6px 0',
                }}
              >
                <input
                  id="enc-beta-ack"
                  aria-label={ENCRYPTION_BETA_ACK_LABEL}
                  type="checkbox"
                  checked={value.betaAcknowledged}
                  onChange={(e) => {
                    onChange({ ...value, betaAcknowledged: e.target.checked });
                  }}
                />
                {ENCRYPTION_BETA_ACK_LABEL}
              </label>
            </>
          )}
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
              style={{
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                fontSize: '14px',
                padding: '6px 0',
              }}
            >
              <input
                id="enc-mode-auto"
                aria-label="Unlock automatically on this device"
                type="radio"
                name="enc-mode"
                checked={value.mode === 'passwordless'}
                disabled={!passwordlessAvailable}
                onChange={() => {
                  onChange({ ...value, mode: 'passwordless' });
                }}
              />
              Unlock automatically on this device
            </label>
            <label
              htmlFor="enc-mode-password"
              style={{
                display: 'flex',
                gap: '8px',
                alignItems: 'center',
                fontSize: '14px',
                padding: '6px 0',
              }}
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
            {!passwordlessAvailable && (
              <p role="note" style={{ margin: 0, fontSize: '13px', color: '#555' }}>
                {PASSWORDLESS_UNAVAILABLE_NOTICE}
              </p>
            )}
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
