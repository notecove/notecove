/**
 * UpdateNotification Component
 *
 * Non-intrusive banner that appears at the bottom of the window when an
 * auto-update is checking, downloading, or ready to install.
 *
 * States:
 *  - hidden (no update activity)
 *  - checking ("Checking for updates...")
 *  - downloading ("Downloading update... X%")
 *  - downloaded ("Update ready. Restart now?" with Restart/Later buttons)
 *  - error (shows error message, auto-hides after 10s)
 */

import React, { useCallback, useEffect, useState } from 'react';

type UpdateState = 'idle' | 'checking' | 'downloading' | 'downloaded' | 'error';

interface UpdateInfo {
  version: string;
  releaseNotes?: string;
  manualDownloadRequired?: boolean;
}

export function UpdateNotification(): React.ReactElement | null {
  const [state, setState] = useState<UpdateState>('idle');
  const [downloadPercent, setDownloadPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [updateVersion, setUpdateVersion] = useState('');
  const [dismissed, setDismissed] = useState(false);
  const [manualDownloadRequired, setManualDownloadRequired] = useState(false);

  useEffect(() => {
    const api = window.electronAPI?.update;
    if (!api) return;

    const unsubChecking = api.onChecking(() => {
      setState('checking');
      setDismissed(false);
    });

    const unsubNotAvailable = api.onUpdateNotAvailable(() => {
      setState('idle');
    });

    const unsubAvailable = api.onUpdateAvailable((info: UpdateInfo) => {
      setUpdateVersion(info.version);
      if (info.manualDownloadRequired) {
        setManualDownloadRequired(true);
        setState('downloaded'); // Show the notification immediately
      } else {
        setState('downloading');
        setDownloadPercent(0);
      }
    });

    const unsubProgress = api.onDownloadProgress((progress: { percent: number }) => {
      setDownloadPercent(Math.round(progress.percent));
    });

    const unsubDownloaded = api.onUpdateDownloaded((info: UpdateInfo) => {
      setState('downloaded');
      setUpdateVersion(info.version);
    });

    const unsubError = api.onUpdateError((message: string) => {
      setState('error');
      setErrorMessage(message);
    });

    return () => {
      unsubChecking();
      unsubNotAvailable();
      unsubAvailable();
      unsubProgress();
      unsubDownloaded();
      unsubError();
    };
  }, []);

  // Auto-dismiss the error banner after 10 seconds
  useEffect(() => {
    if (state !== 'error') return;
    const timer = setTimeout(() => setDismissed(true), 10_000);
    return () => clearTimeout(timer);
  }, [state]);

  const handleRestart = useCallback(() => {
    void window.electronAPI?.update?.installUpdate();
  }, []);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
  }, []);

  // Don't show anything if idle or dismissed
  if (state === 'idle' || dismissed) {
    return null;
  }

  const bannerStyle: React.CSSProperties = {
    position: 'fixed',
    bottom: 0,
    left: 0,
    right: 0,
    padding: '8px 16px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    fontSize: '0.8125rem',
    zIndex: 9999,
    backgroundColor: state === 'error' ? '#fef2f2' : '#f0f9ff',
    borderTop: state === 'error' ? '1px solid #fecaca' : '1px solid #bae6fd',
    color: state === 'error' ? '#991b1b' : '#0c4a6e',
  };

  const buttonStyle: React.CSSProperties = {
    padding: '4px 12px',
    borderRadius: '4px',
    border: 'none',
    cursor: 'pointer',
    fontSize: '0.8125rem',
  };

  const primaryButtonStyle: React.CSSProperties = {
    ...buttonStyle,
    backgroundColor: '#0284c7',
    color: 'white',
  };

  const secondaryButtonStyle: React.CSSProperties = {
    ...buttonStyle,
    backgroundColor: 'transparent',
    color: '#0284c7',
    border: '1px solid #0284c7',
  };

  return (
    <div style={bannerStyle} data-testid="update-notification">
      {state === 'checking' && <span>Checking for updates...</span>}

      {state === 'downloading' && (
        <span>
          Downloading update {updateVersion ? `v${updateVersion}` : ''}... {downloadPercent}%
        </span>
      )}

      {state === 'downloaded' && !manualDownloadRequired && (
        <>
          <span>Update {updateVersion ? `v${updateVersion} ` : ''}ready. Restart to apply.</span>
          <button style={primaryButtonStyle} onClick={handleRestart}>
            Restart Now
          </button>
          <button style={secondaryButtonStyle} onClick={handleDismiss}>
            Later
          </button>
        </>
      )}

      {state === 'downloaded' && manualDownloadRequired && (
        <>
          <span>Update {updateVersion ? `v${updateVersion} ` : ''}available.</span>
          <button
            style={primaryButtonStyle}
            onClick={() => {
              void window.electronAPI?.shell?.openExternal?.('https://notecove.com/download');
            }}
          >
            Download
          </button>
          <button style={secondaryButtonStyle} onClick={handleDismiss}>
            Later
          </button>
        </>
      )}

      {state === 'error' && (
        <>
          <span>Update error: {errorMessage}</span>
          <button style={secondaryButtonStyle} onClick={handleDismiss}>
            Dismiss
          </button>
        </>
      )}
    </div>
  );
}
