/**
 * Shown once after creating an encrypted profile: the recovery key.
 */

import React, { useState } from 'react';
import { wizardStyles } from './styles';

interface StepRecoveryKeyProps {
  recoveryKey: string;
  onContinue: () => void;
}

export function StepRecoveryKey({
  recoveryKey,
  onContinue,
}: StepRecoveryKeyProps): React.ReactElement {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopyFailed(false);
      setCopied(true);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
  };

  return (
    <div style={wizardStyles.container}>
      <div style={wizardStyles.header}>
        <h2 style={wizardStyles.title}>Save your recovery key</h2>
        <p style={wizardStyles.subtitle}>Your notes are encrypted</p>
      </div>

      <div style={wizardStyles.content}>
        <div style={wizardStyles.warningBox}>
          Save this recovery key somewhere safe. It is the only way back in if you forget the
          passphrase, and it will not be shown again.
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
          <pre
            style={{
              fontFamily: 'monospace',
              userSelect: 'all',
              whiteSpace: 'pre-wrap',
              flex: 1,
              minWidth: 0,
              margin: 0,
            }}
          >
            {recoveryKey.split('-').map((group, i, all) => (
              <React.Fragment key={i}>
                {group}
                {i < all.length - 1 && (
                  <>
                    -<wbr />
                  </>
                )}
              </React.Fragment>
            ))}
          </pre>
          <button
            type="button"
            style={wizardStyles.buttonSecondary}
            onClick={() => void copy()}
            aria-label="Copy recovery key"
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        {copyFailed && (
          <div role="alert" style={{ color: '#d32f2f', fontSize: '12px' }}>
            Could not copy to the clipboard. Select the key and copy it manually.
          </div>
        )}
        <label
          htmlFor="recovery-saved"
          style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '16px' }}
        >
          <input
            id="recovery-saved"
            aria-label="I have saved the recovery key"
            type="checkbox"
            checked={saved}
            onChange={(e) => {
              setSaved(e.target.checked);
            }}
          />
          I have saved the recovery key
        </label>
      </div>

      <div style={wizardStyles.footer}>
        <div style={wizardStyles.footerLeft} />
        <div style={wizardStyles.footerRight}>
          <button
            type="button"
            style={{ ...wizardStyles.button, ...(saved ? {} : wizardStyles.buttonDisabled) }}
            disabled={!saved}
            onClick={onContinue}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}
