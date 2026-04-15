/**
 * License preload API
 *
 * Exposes license activation, deactivation, and status IPC operations
 * to the renderer process. Also provides the `onChanged` listener for
 * the `license:changed` broadcast.
 */

import { ipcRenderer } from 'electron';

export interface LicenseStatus {
  active: boolean;
  email?: string;
  features?: string[];
  licenseType?: string;
  expiresAt?: number | null;
}

export const licenseApi = {
  getStatus: (): Promise<LicenseStatus> =>
    ipcRenderer.invoke('license:getStatus') as Promise<LicenseStatus>,

  activate: (jwt: string): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('license:activate', jwt) as Promise<{ success: boolean }>,

  deactivate: (): Promise<{ success: boolean }> =>
    ipcRenderer.invoke('license:deactivate') as Promise<{ success: boolean }>,

  onChanged: (callback: (status: LicenseStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: LicenseStatus): void => {
      callback(status);
    };
    ipcRenderer.on('license:changed', listener);
    return () => {
      ipcRenderer.removeListener('license:changed', listener);
    };
  },
};
