/**
 * Remote CLI Install API
 *
 * Preload bridge for provisioning the `notecove` CLI binary on a remote host
 * over SSH, driven by the `remoteCliInstall:install` main-process handler.
 */

import { ipcRenderer } from 'electron';

export interface RemoteCliInstallRequest {
  sshHost: string;
  sshOpts?: string[];
  repoRoot?: string | null;
  force?: boolean;
}

export interface RemoteCliInstallResult {
  success: boolean;
  error?: string;
}

export interface RemoteCliInstallProgress {
  line: string;
  error?: boolean;
}

export const remoteCliInstallApi = {
  /**
   * Install the `notecove` CLI binary on a remote host over SSH.
   */
  install: (request: RemoteCliInstallRequest): Promise<RemoteCliInstallResult> =>
    ipcRenderer.invoke('remoteCliInstall:install', request) as Promise<RemoteCliInstallResult>,

  /**
   * Subscribe to progress lines streamed from the main process while an install is running.
   */
  onProgress: (callback: (progress: RemoteCliInstallProgress) => void): (() => void) => {
    const listener = (_event: unknown, data: RemoteCliInstallProgress): void => {
      callback(data);
    };
    ipcRenderer.on('remoteCliInstall:progress', listener);
    return () => {
      ipcRenderer.removeListener('remoteCliInstall:progress', listener);
    };
  },
};
