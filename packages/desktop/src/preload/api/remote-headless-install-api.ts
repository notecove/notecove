/**
 * Remote Headless Install API
 *
 * Preload bridge for provisioning the `notecove-headless` daemon on a remote host
 * over SSH, driven by the `remoteHeadlessInstall:install` main-process handler.
 */

import { ipcRenderer } from 'electron';

export interface RemoteHeadlessInstallRequest {
  sshHost: string;
  sshOpts?: string[];
  repoRoot?: string | null;
  profile?: string;
  profileId?: string;
}

export interface RemoteHeadlessInstallResult {
  success: boolean;
  error?: string;
}

export interface RemoteHeadlessInstallProgress {
  line: string;
  error?: boolean;
}

export const remoteHeadlessInstallApi = {
  /**
   * Install the `notecove-headless` daemon on a remote host over SSH.
   */
  install: (request: RemoteHeadlessInstallRequest): Promise<RemoteHeadlessInstallResult> =>
    ipcRenderer.invoke(
      'remoteHeadlessInstall:install',
      request
    ) as Promise<RemoteHeadlessInstallResult>,

  /**
   * Subscribe to progress lines streamed from the main process while an install is running.
   */
  onProgress: (callback: (progress: RemoteHeadlessInstallProgress) => void): (() => void) => {
    const listener = (_event: unknown, data: RemoteHeadlessInstallProgress): void => {
      callback(data);
    };
    ipcRenderer.on('remoteHeadlessInstall:progress', listener);
    return () => {
      ipcRenderer.removeListener('remoteHeadlessInstall:progress', listener);
    };
  },
};
