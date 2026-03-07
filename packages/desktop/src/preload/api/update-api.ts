/**
 * Auto-Update Preload API
 *
 * Exposes update operations to the renderer process via window.electronAPI.update.
 */

import { ipcRenderer } from 'electron';

export const updateApi = {
  /** Manually trigger an update check */
  checkForUpdates: (): Promise<void> => ipcRenderer.invoke('update:check') as Promise<void>,

  /** Quit the app and install the downloaded update */
  installUpdate: (): Promise<void> => ipcRenderer.invoke('update:install') as Promise<void>,

  /** Listen for 'checking for updates' state */
  onChecking: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('update:checking', listener);
    return () => ipcRenderer.removeListener('update:checking', listener);
  },

  /** Listen for update available */
  onUpdateAvailable: (
    callback: (info: {
      version: string;
      releaseNotes?: string;
      manualDownloadRequired?: boolean;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      info: { version: string; releaseNotes?: string; manualDownloadRequired?: boolean }
    ): void => {
      callback(info);
    };
    ipcRenderer.on('update:available', listener);
    return () => ipcRenderer.removeListener('update:available', listener);
  },

  /** Listen for no update available (clears checking state) */
  onUpdateNotAvailable: (callback: (info: { version: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, info: { version: string }): void => {
      callback(info);
    };
    ipcRenderer.on('update:not-available', listener);
    return () => ipcRenderer.removeListener('update:not-available', listener);
  },

  /** Listen for download progress */
  onDownloadProgress: (
    callback: (progress: {
      percent: number;
      bytesPerSecond: number;
      transferred: number;
      total: number;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      progress: { percent: number; bytesPerSecond: number; transferred: number; total: number }
    ): void => {
      callback(progress);
    };
    ipcRenderer.on('update:download-progress', listener);
    return () => ipcRenderer.removeListener('update:download-progress', listener);
  },

  /** Listen for update downloaded (ready to install) */
  onUpdateDownloaded: (
    callback: (info: {
      version: string;
      releaseNotes?: string;
      manualDownloadRequired?: boolean;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      info: { version: string; releaseNotes?: string; manualDownloadRequired?: boolean }
    ): void => {
      callback(info);
    };
    ipcRenderer.on('update:downloaded', listener);
    return () => ipcRenderer.removeListener('update:downloaded', listener);
  },

  /** Listen for update errors */
  onUpdateError: (callback: (message: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, message: string): void => {
      callback(message);
    };
    ipcRenderer.on('update:error', listener);
    return () => ipcRenderer.removeListener('update:error', listener);
  },
};
