import { ipcRenderer } from 'electron';
import type { TrustedPeer } from '@notecove/shared';

export const mpcApi = {
  isAvailable: (): Promise<boolean> => ipcRenderer.invoke('mpc:isAvailable') as Promise<boolean>,

  startSync: (): Promise<void> => ipcRenderer.invoke('mpc:startSync') as Promise<void>,

  stopSync: (): Promise<void> => ipcRenderer.invoke('mpc:stopSync') as Promise<void>,

  getTrustedPeers: (): Promise<TrustedPeer[]> =>
    ipcRenderer.invoke('mpc:getTrustedPeers') as Promise<TrustedPeer[]>,

  removeTrustedPeer: (instanceId: string): Promise<void> =>
    ipcRenderer.invoke('mpc:removeTrustedPeer', instanceId) as Promise<void>,

  onRequestApproval: (
    callback: (peerId: string, hostname: string, sharedSdKeys: string[]) => Promise<boolean>
  ): (() => void) => {
    const asyncHandler = async (
      peerId: string,
      hostname: string,
      sharedSdKeys: string[]
    ): Promise<void> => {
      const approved = await callback(peerId, hostname, sharedSdKeys);
      ipcRenderer.send('mpc:approvalResponse', peerId, approved);
    };
    const listener = (
      _event: Electron.IpcRendererEvent,
      peerId: string,
      hostname: string,
      sharedSdKeys: string[]
    ): void => {
      void asyncHandler(peerId, hostname, sharedSdKeys);
    };
    ipcRenderer.on('mpc:requestApproval', listener);
    return () => ipcRenderer.removeListener('mpc:requestApproval', listener);
  },

  onSyncStatusChanged: (callback: (isSyncing: boolean) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, isSyncing: boolean): void => {
      callback(isSyncing);
    };
    ipcRenderer.on('mpc:syncStatusChanged', listener);
    return () => ipcRenderer.removeListener('mpc:syncStatusChanged', listener);
  },
};
