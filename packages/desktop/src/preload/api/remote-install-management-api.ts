/**
 * Remote Install Management API
 *
 * Preload bridge for the Phase 7 "Manage Remote Installs..." dialog: lists the known
 * remote CLI/headless installs (AppConfig.remoteInstalls), re-runs an install against
 * an existing entry (upgrade), or removes a local bookkeeping entry (remove never
 * touches the remote host itself). Upgrade's progress streams over the same
 * `remoteCliInstall:progress`/`remoteHeadlessInstall:progress` channels as Phase 5/6 —
 * subscribe via `remoteCliInstallApi.onProgress`/`remoteHeadlessInstallApi.onProgress`.
 */

import { ipcRenderer } from 'electron';

interface ProfileTarget {
  id?: string;
  name?: string;
}

interface RemoteInstallRecordBase {
  id: string;
  sshHost: string;
  sshOpts?: string;
  lastDeployedVersion: string;
  lastDeployedAt: number;
}

export interface RemoteCliInstallRecord extends RemoteInstallRecordBase {
  kind: 'cli';
}

export interface RemoteHeadlessInstallRecord extends RemoteInstallRecordBase {
  kind: 'headless';
  profile: ProfileTarget;
}

export type RemoteInstallRecord = RemoteCliInstallRecord | RemoteHeadlessInstallRecord;

export interface RemoteInstallListResult {
  installs: RemoteInstallRecord[];
}

export interface RemoteInstallActionResult {
  success: boolean;
  error?: string;
}

export const remoteInstallManagementApi = {
  /**
   * List the known remote CLI/headless installs.
   */
  list: (): Promise<RemoteInstallListResult> =>
    ipcRenderer.invoke('remoteInstalls:list') as Promise<RemoteInstallListResult>,

  /**
   * Re-run the install against an existing entry (upgrade). Progress streams over the
   * Phase 5/6 progress channels, matching the entry's `kind`.
   */
  upgrade: (id: string): Promise<RemoteInstallActionResult> =>
    ipcRenderer.invoke('remoteInstalls:upgrade', { id }) as Promise<RemoteInstallActionResult>,

  /**
   * Remove a local bookkeeping entry. Never touches the remote host.
   */
  remove: (id: string): Promise<RemoteInstallActionResult> =>
    ipcRenderer.invoke('remoteInstalls:remove', { id }) as Promise<RemoteInstallActionResult>,
};
