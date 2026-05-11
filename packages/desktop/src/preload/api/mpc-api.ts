import { ipcRenderer } from 'electron';
import type { TrustedPeer } from '@notecove/shared';
import type { NearbySyncState } from '../../main/ipc/contract';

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

  // Discovery flow (Sync Nearby UI)
  getCurrentState: (): Promise<NearbySyncState> =>
    ipcRenderer.invoke('mpc:getCurrentState') as Promise<NearbySyncState>,

  startDiscovery: (): Promise<void> => ipcRenderer.invoke('mpc:startDiscovery') as Promise<void>,

  invitePeer: (peerId: string): Promise<void> =>
    ipcRenderer.invoke('mpc:invitePeer', peerId) as Promise<void>,

  cancelDiscovery: (): Promise<void> => ipcRenderer.invoke('mpc:cancelDiscovery') as Promise<void>,

  onPeerDiscovered: (callback: (peerId: string, displayName: string) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      peerId: string,
      displayName: string
    ): void => {
      callback(peerId, displayName);
    };
    ipcRenderer.on('mpc:peerDiscovered', listener);
    return () => ipcRenderer.removeListener('mpc:peerDiscovered', listener);
  },

  onPeerLost: (callback: (peerId: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, peerId: string): void => {
      callback(peerId);
    };
    ipcRenderer.on('mpc:peerLost', listener);
    return () => ipcRenderer.removeListener('mpc:peerLost', listener);
  },

  onNearbyStateChanged: (callback: (state: NearbySyncState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: NearbySyncState): void => {
      callback(state);
    };
    ipcRenderer.on('mpc:nearbyStateChanged', listener);
    return () => ipcRenderer.removeListener('mpc:nearbyStateChanged', listener);
  },

  // Test-mode mock helpers (only available when TEST_MPC_MOCK=1)
  testMockPeerFound: (peerId: string, displayName: string): Promise<void> =>
    ipcRenderer.invoke('mpc:testMockPeerFound', peerId, displayName) as Promise<void>,

  testMockConnectAndSync: (peerName: string, itemsExchanged: number): Promise<void> =>
    ipcRenderer.invoke('mpc:testMockConnectAndSync', peerName, itemsExchanged) as Promise<void>,

  testMockFireState: (state: NearbySyncState): Promise<void> =>
    ipcRenderer.invoke('mpc:testMockFireState', state) as Promise<void>,
};
