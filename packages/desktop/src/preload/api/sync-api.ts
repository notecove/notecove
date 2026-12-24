/**
 * Sync API
 */

import { ipcRenderer } from 'electron';
import type { SyncProgress, SyncStatus } from '../../main/ipc/types';
import type { PollingGroupStoredSettings, PollingGroupStatus } from '@notecove/shared';
import type { ActiveSyncEntry } from '../../main/ipc/handlers/types';

export const pollingApi = {
  getSettings: (): Promise<PollingGroupStoredSettings> =>
    ipcRenderer.invoke('polling:getSettings') as Promise<PollingGroupStoredSettings>,
  setSettings: (settings: Partial<PollingGroupStoredSettings>): Promise<void> =>
    ipcRenderer.invoke('polling:setSettings', settings) as Promise<void>,
  getSettingsForSd: (sdId: string): Promise<PollingGroupStoredSettings> =>
    ipcRenderer.invoke('polling:getSettingsForSd', sdId) as Promise<PollingGroupStoredSettings>,
  setSettingsForSd: (sdId: string, settings: Partial<PollingGroupStoredSettings>): Promise<void> =>
    ipcRenderer.invoke('polling:setSettingsForSd', sdId, settings) as Promise<void>,
  getGroupStatus: (): Promise<PollingGroupStatus | null> =>
    ipcRenderer.invoke('polling:getGroupStatus') as Promise<PollingGroupStatus | null>,
};

export const syncApi = {
  openWindow: (): Promise<void> => ipcRenderer.invoke('sync:openWindow') as Promise<void>,
  getStatus: (): Promise<SyncStatus> => ipcRenderer.invoke('sync:getStatus') as Promise<SyncStatus>,
  exportDiagnostics: (): Promise<{ success: boolean; filePath?: string; error?: string }> =>
    ipcRenderer.invoke('sync:exportDiagnostics') as Promise<{
      success: boolean;
      filePath?: string;
      error?: string;
    }>,
  onProgress: (callback: (sdId: string, progress: SyncProgress) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      sdId: string,
      progress: SyncProgress
    ): void => {
      callback(sdId, progress);
    };
    ipcRenderer.on('sync:progress', listener);
    return () => {
      ipcRenderer.removeListener('sync:progress', listener);
    };
  },
  onStatusChanged: (callback: (status: SyncStatus) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: SyncStatus): void => {
      callback(status);
    };
    ipcRenderer.on('sync:status-changed', listener);
    return () => {
      ipcRenderer.removeListener('sync:status-changed', listener);
    };
  },
  getActiveSyncs: (): Promise<ActiveSyncEntry[]> =>
    ipcRenderer.invoke('sync:getActiveSyncs') as Promise<ActiveSyncEntry[]>,
  onActiveSyncsChanged: (callback: (activeSyncs: ActiveSyncEntry[]) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, activeSyncs: ActiveSyncEntry[]): void => {
      callback(activeSyncs);
    };
    ipcRenderer.on('sync:activeSyncsChanged', listener);
    return () => {
      ipcRenderer.removeListener('sync:activeSyncsChanged', listener);
    };
  },
};
