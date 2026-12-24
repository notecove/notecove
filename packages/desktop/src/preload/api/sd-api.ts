/**
 * Storage Directory (SD) API
 */

import { ipcRenderer } from 'electron';

export interface SdEncryptionDetailsDto {
  sdId: string;
  name: string;
  locked: boolean;
  mode: 'passwordless' | 'password' | null;
  passwordlessAvailable: boolean;
  slots: { slotId: string; kind: 'passphrase' | 'recovery'; createdAt: number }[];
}
export interface PendingSdDeletionDto {
  sdId: string;
  path: string;
  name: string;
  wasEncrypted: boolean;
  newSdId: string;
  recordedAt: number;
}
export interface OrphanSdVerifyResultDto {
  sdId: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
  targetRegistered: boolean;
  targetCaughtUp: boolean | null;
}
export const sdApi = {
  list: (): Promise<
    {
      id: string;
      name: string;
      path: string;
      created: number;
      isActive: boolean;
    }[]
  > =>
    ipcRenderer.invoke('sd:list') as Promise<
      {
        id: string;
        name: string;
        path: string;
        created: number;
        isActive: boolean;
      }[]
    >,
  create: (name: string, path: string): Promise<string> =>
    ipcRenderer.invoke('sd:create', name, path) as Promise<string>,
  createNew: (name: string, parentPath: string): Promise<string> =>
    ipcRenderer.invoke('sd:createNew', name, parentPath) as Promise<string>,
  setFolderIcon: (sdPath: string): Promise<void> =>
    ipcRenderer.invoke('sd:setFolderIcon', sdPath) as Promise<void>,
  setActive: (sdId: string): Promise<void> =>
    ipcRenderer.invoke('sd:setActive', sdId) as Promise<void>,
  getActive: (): Promise<string | null> =>
    ipcRenderer.invoke('sd:getActive') as Promise<string | null>,
  delete: (sdId: string): Promise<void> => ipcRenderer.invoke('sd:delete', sdId) as Promise<void>,
  rename: (sdId: string, newName: string): Promise<void> =>
    ipcRenderer.invoke('sd:rename', sdId, newName) as Promise<void>,
  selectPath: (defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('sd:selectPath', defaultPath) as Promise<string | null>,
  checkExistingSd: (folderPath: string): Promise<boolean> =>
    ipcRenderer.invoke('sd:checkExistingSd', folderPath) as Promise<boolean>,
  getCloudStoragePaths: (): Promise<Record<string, string>> =>
    ipcRenderer.invoke('sd:getCloudStoragePaths') as Promise<Record<string, string>>,

  takeAttachSuggestions: (): Promise<{ name: string; path: string }[]> =>
    ipcRenderer.invoke('sd:takeAttachSuggestions') as Promise<{ name: string; path: string }[]>,

  // Event listeners
  onOpenSettings: (callback: () => void): (() => void) => {
    const listener = (): void => {
      callback();
    };
    ipcRenderer.on('settings:open', listener);
    return () => {
      ipcRenderer.removeListener('settings:open', listener);
    };
  },
  onUpdated: (callback: (data: { operation: string; sdId: string }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { operation: string; sdId: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('storage_dir.updated', listener);
    return () => {
      ipcRenderer.removeListener('storage_dir.updated', listener);
    };
  },
  onInitProgress: (
    callback: (data: {
      sdId: string;
      step: number;
      total: number;
      message: string;
      itemCurrent?: number;
      itemTotal?: number;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        sdId: string;
        step: number;
        total: number;
        message: string;
        itemCurrent?: number;
        itemTotal?: number;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:init-progress', listener);
    return () => {
      ipcRenderer.removeListener('sd:init-progress', listener);
    };
  },
  onInitComplete: (callback: (data: { sdId: string }) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { sdId: string }): void => {
      callback(data);
    };
    ipcRenderer.on('sd:init-complete', listener);
    return () => {
      ipcRenderer.removeListener('sd:init-complete', listener);
    };
  },
  onInitError: (callback: (data: { sdId: string; error: string }) => void): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; error: string }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:init-error', listener);
    return () => {
      ipcRenderer.removeListener('sd:init-error', listener);
    };
  },
  onCloudSyncWarning: (
    callback: (data: {
      sdId: string;
      provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
      providerName: string;
      canAutoPin: boolean;
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: {
        sdId: string;
        provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
        providerName: string;
        canAutoPin: boolean;
      }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:cloud-sync-warning', listener);
    return () => {
      ipcRenderer.removeListener('sd:cloud-sync-warning', listener);
    };
  },
  pinCloudSync: (data: {
    sdId: string;
    provider: 'icloud' | 'gdrive' | 'dropbox' | 'onedrive';
  }): Promise<{
    success: boolean;
    needsManualAction: boolean;
    instructions?: string;
    error?: string;
  }> => ipcRenderer.invoke('sd:pinCloudSync', data),
  getMigratedSds: (): Promise<
    { sdId: string; name: string; targetSdId: string; direction: 'encrypt' | 'decrypt' }[]
  > => ipcRenderer.invoke('sd:getMigratedSds'),
  onMigrated: (
    callback: (data: {
      sdId: string;
      name: string;
      targetSdId: string;
      direction: 'encrypt' | 'decrypt';
    }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; name: string; targetSdId: string; direction: 'encrypt' | 'decrypt' }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:migrated', listener);
    return () => {
      ipcRenderer.removeListener('sd:migrated', listener);
    };
  },
  onMigrationCleared: (callback: (sdId: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: { sdId: string }): void => {
      callback(data.sdId);
    };
    ipcRenderer.on('sd:migrationCleared', listener);
    return () => {
      ipcRenderer.removeListener('sd:migrationCleared', listener);
    };
  },
  encrypt: (data: {
    sdId: string;
    targetPath: string;
    name: string;
    passphrase: string;
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  }): Promise<{ newSdId: string; recoveryKey: string }> =>
    ipcRenderer.invoke('sd:encrypt', data) as Promise<{ newSdId: string; recoveryKey: string }>,
  createEncrypted: (data: {
    name: string;
    parentPath: string;
    passphrase: string;
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  }): Promise<{ sdId: string; recoveryKey: string }> =>
    ipcRenderer.invoke('sd:createEncrypted', data) as Promise<{
      sdId: string;
      recoveryKey: string;
    }>,
  inspectPath: (
    path: string
  ): Promise<{ isSd: boolean; encrypted: boolean; sdId: string | null; keysPresent: boolean }> =>
    ipcRenderer.invoke('sd:inspectPath', path) as Promise<{
      isSd: boolean;
      encrypted: boolean;
      sdId: string | null;
      keysPresent: boolean;
    }>,
  attachEncrypted: (data: {
    name: string;
    path: string;
    secret: { passphrase: string } | { recoveryKey: string };
    mode?: 'passwordless' | 'password';
    localPassword?: string;
  }): Promise<
    | { status: 'attached'; sdId: string; keyId: string; mode: 'passwordless' | 'password' }
    | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' }
  > =>
    ipcRenderer.invoke('sd:attachEncrypted', data) as Promise<
      | { status: 'attached'; sdId: string; keyId: string; mode: 'passwordless' | 'password' }
      | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' }
    >,
  decrypt: (data: {
    sdId: string;
    targetPath: string;
    name: string;
  }): Promise<{ newSdId: string }> =>
    ipcRenderer.invoke('sd:decrypt', data) as Promise<{ newSdId: string }>,
  getLockStates: (): Promise<
    { sdId: string; name: string; locked: boolean; mode: 'passwordless' | 'password' | null }[]
  > =>
    ipcRenderer.invoke('sd:getLockStates') as Promise<
      { sdId: string; name: string; locked: boolean; mode: 'passwordless' | 'password' | null }[]
    >,
  unlock: (
    sdId: string,
    input: { passphrase: string } | { recoveryKey: string } | { localPassword: string },
    opts?: { mode?: 'passwordless' | 'password'; localPassword?: string }
  ): Promise<
    | { status: 'unlocked'; mode: 'passwordless' | 'password' }
    | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' | 'no-cached-key' }
  > =>
    ipcRenderer.invoke('sd:unlock', sdId, input, opts) as Promise<
      | { status: 'unlocked'; mode: 'passwordless' | 'password' }
      | { status: 'wrong-secret' | 'not-synced' | 'local-password-required' | 'no-cached-key' }
    >,
  lock: (sdId: string): Promise<{ status: 'locked' | 'not-lockable' }> =>
    ipcRenderer.invoke('sd:lock', sdId) as Promise<{ status: 'locked' | 'not-lockable' }>,
  onLockStateChanged: (
    callback: (data: { sdId: string; state: 'locked' | 'unlocked' }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; state: 'locked' | 'unlocked' }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:lockStateChanged', listener);
    return () => {
      ipcRenderer.removeListener('sd:lockStateChanged', listener);
    };
  },
  encryption: {
    details: (sdId: string): Promise<SdEncryptionDetailsDto> =>
      ipcRenderer.invoke('sd:encryption:details', sdId) as Promise<SdEncryptionDetailsDto>,
    setUnlockMode: (
      sdId: string,
      mode: 'passwordless' | 'password',
      localPassword?: string
    ): Promise<{
      status: 'changed' | 'locked' | 'local-password-required' | 'passwordless-unavailable';
      mode?: 'passwordless' | 'password';
    }> =>
      ipcRenderer.invoke('sd:encryption:setUnlockMode', sdId, mode, localPassword) as Promise<{
        status: 'changed' | 'locked' | 'local-password-required' | 'passwordless-unavailable';
        mode?: 'passwordless' | 'password';
      }>,
    changeLocalPassword: (
      sdId: string,
      oldPassword: string,
      newPassword: string
    ): Promise<{ status: 'changed' | 'wrong-secret' | 'not-password-mode' }> =>
      ipcRenderer.invoke(
        'sd:encryption:changeLocalPassword',
        sdId,
        oldPassword,
        newPassword
      ) as Promise<{ status: 'changed' | 'wrong-secret' | 'not-password-mode' }>,
    changePassphrase: (
      sdId: string,
      oldPassphrase: string,
      newPassphrase: string
    ): Promise<{ status: 'changed' | 'wrong-secret' | 'not-synced' }> =>
      ipcRenderer.invoke(
        'sd:encryption:changePassphrase',
        sdId,
        oldPassphrase,
        newPassphrase
      ) as Promise<{ status: 'changed' | 'wrong-secret' | 'not-synced' }>,
    removeSlot: (
      sdId: string,
      slotId: string
    ): Promise<
      | { status: 'removed' }
      | { status: 'refused'; reason: 'last-passphrase-slot' | 'recovery-slot-protected' }
    > =>
      ipcRenderer.invoke('sd:encryption:removeSlot', sdId, slotId) as Promise<
        | { status: 'removed' }
        | { status: 'refused'; reason: 'last-passphrase-slot' | 'recovery-slot-protected' }
      >,
  },
  unfreeze: (sdId: string): Promise<void> =>
    ipcRenderer.invoke('sd:unfreeze', sdId) as Promise<void>,
  onConversionProgress: (
    callback: (data: { sdId: string; filesCopied: number }) => void
  ): (() => void) => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      data: { sdId: string; filesCopied: number }
    ): void => {
      callback(data);
    };
    ipcRenderer.on('sd:conversionProgress', listener);
    return () => {
      ipcRenderer.removeListener('sd:conversionProgress', listener);
    };
  },
  dismissCloudSyncWarning: (data: { sdId: string }): Promise<void> =>
    ipcRenderer.invoke('sd:dismissCloudSyncWarning', data),
  listPendingDeletions: (): Promise<PendingSdDeletionDto[]> =>
    ipcRenderer.invoke('sd:listPendingDeletions') as Promise<PendingSdDeletionDto[]>,
  getDefaultBackupLocation: (): Promise<string> =>
    ipcRenderer.invoke('sd:getDefaultBackupLocation') as Promise<string>,
  /** backupDestination is the parent folder the user picked; the backup subfolder name is chosen by the main process. */
  deletePendingSdNow: (
    sdId: string,
    backupDestination: string
  ): Promise<{ status: 'deleted' | 'already-gone' }> =>
    ipcRenderer.invoke('sd:deletePendingSdNow', { sdId, backupDestination }) as Promise<{
      status: 'deleted' | 'already-gone';
    }>,
  dismissPendingDeletion: (sdId: string): Promise<void> =>
    ipcRenderer.invoke('sd:dismissPendingDeletion', sdId) as Promise<void>,
  verifyOrphanSd: (sdPath: string): Promise<OrphanSdVerifyResultDto> =>
    ipcRenderer.invoke('sd:verifyOrphanSd', sdPath) as Promise<OrphanSdVerifyResultDto>,
  deleteOrphanSdNow: (sdPath: string, backupDestination: string): Promise<{ status: 'deleted' }> =>
    ipcRenderer.invoke('sd:deleteOrphanSdNow', { sdPath, backupDestination }) as Promise<{
      status: 'deleted';
    }>,
};
