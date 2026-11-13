/**
 * Remote Install Management Handlers
 *
 * Surfaces the Phase 4 registry (AppConfig.remoteInstalls) so the user can see what's
 * installed where and act on it: list the known entries, re-run an install against an
 * existing entry (upgrade — reuses Phase 5/6's install orchestration via
 * `performRemoteCliInstall`/`performRemoteHeadlessInstall`, so the record is updated in
 * place rather than duplicated), or remove a local bookkeeping entry (remove never
 * touches the remote host itself).
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import {
  performRemoteCliInstall,
  type RemoteCliInstallResult,
} from './remote-cli-install-handlers';
import {
  performRemoteHeadlessInstall,
  type RemoteHeadlessInstallResult,
} from './remote-headless-install-handlers';
import {
  listRemoteInstalls,
  removeRemoteInstall,
  type RemoteInstallRecord,
} from '../../remote-install-registry';

export interface RemoteInstallListResult {
  installs: RemoteInstallRecord[];
}

export interface RemoteInstallUpgradeRequest {
  id: string;
}

export interface RemoteInstallRemoveRequest {
  id: string;
}

export interface RemoteInstallRemoveResult {
  success: boolean;
}

function handleList(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<RemoteInstallListResult> => {
    const current = await ctx.configManager.get('remoteInstalls');
    return { installs: listRemoteInstalls(current) };
  };
}

function handleUpgrade(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    request: RemoteInstallUpgradeRequest
  ): Promise<RemoteCliInstallResult | RemoteHeadlessInstallResult> => {
    const current = await ctx.configManager.get('remoteInstalls');
    const record = listRemoteInstalls(current).find((r) => r.id === request.id);
    if (!record) {
      return { success: false, error: `No remote install found with id '${request.id}'` };
    }

    const sshOpts = record.sshOpts !== undefined ? record.sshOpts.split(' ') : undefined;

    if (record.kind === 'cli') {
      return performRemoteCliInstall(
        ctx,
        {
          sshHost: record.sshHost,
          ...(sshOpts !== undefined ? { sshOpts } : {}),
        },
        record.id
      );
    }

    return performRemoteHeadlessInstall(
      ctx,
      {
        sshHost: record.sshHost,
        ...(sshOpts !== undefined ? { sshOpts } : {}),
        ...('id' in record.profile
          ? { profileId: record.profile.id }
          : { profile: record.profile.name }),
      },
      record.id
    );
  };
}

function handleRemove(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    request: RemoteInstallRemoveRequest
  ): Promise<RemoteInstallRemoveResult> => {
    const current = await ctx.configManager.get('remoteInstalls');
    await ctx.configManager.set('remoteInstalls', removeRemoteInstall(current, request.id));
    return { success: true };
  };
}

export function registerRemoteInstallManagementHandlers(ctx: HandlerContext): void {
  ipcMain.handle('remoteInstalls:list', handleList(ctx));
  ipcMain.handle('remoteInstalls:upgrade', handleUpgrade(ctx));
  ipcMain.handle('remoteInstalls:remove', handleRemove(ctx));
}

export function unregisterRemoteInstallManagementHandlers(): void {
  ipcMain.removeHandler('remoteInstalls:list');
  ipcMain.removeHandler('remoteInstalls:upgrade');
  ipcMain.removeHandler('remoteInstalls:remove');
}
