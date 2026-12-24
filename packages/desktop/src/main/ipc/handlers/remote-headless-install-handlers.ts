/**
 * Remote Headless Install Handlers
 *
 * Drives `installHeadlessOnRemote` (from `@notecove/cli/lib`) in-process to provision
 * the `notecove-headless` daemon on a remote host over SSH — no shelling out to a child
 * `notecove` process. Progress lines are streamed to the renderer via
 * `remoteHeadlessInstall:progress`, and on success the result is recorded in the
 * remote-install registry (AppConfig.remoteInstalls, see remote-install-registry.ts).
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'crypto';
import { installHeadlessOnRemote, CLI_VERSION, type ProfileTarget } from '@notecove/cli/lib';
import type { HandlerContext } from './types';
import {
  upsertRemoteInstall,
  type RemoteHeadlessInstallRecord,
} from '../../remote-install-registry';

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

function resolveProfileTarget(request: RemoteHeadlessInstallRequest): ProfileTarget {
  return request.profileId !== undefined
    ? { id: request.profileId }
    : { name: request.profile ?? 'default' };
}

/**
 * Core install logic, reused directly (in-process, no IPC round-trip) by the Phase 7
 * "upgrade" management handler. When `existingRecordId` is given, the upserted record
 * reuses that id (updating the entry in place) instead of registering a new one.
 */
export async function performRemoteHeadlessInstall(
  ctx: HandlerContext,
  request: RemoteHeadlessInstallRequest,
  existingRecordId?: string
): Promise<RemoteHeadlessInstallResult> {
  const { configManager, broadcastToAll } = ctx;

  try {
    await installHeadlessOnRemote({
      sshHost: request.sshHost,
      extraSSHOpts: request.sshOpts ?? [],
      repoRoot: request.repoRoot ?? null,
      ...(request.profileId !== undefined
        ? { profileId: request.profileId }
        : request.profile !== undefined
          ? { profile: request.profile }
          : {}),
      onProgress: (line: string) => {
        broadcastToAll('remoteHeadlessInstall:progress', { line });
      },
    });

    const record: RemoteHeadlessInstallRecord = {
      id: existingRecordId ?? randomUUID(),
      sshHost: request.sshHost,
      ...(request.sshOpts && request.sshOpts.length > 0
        ? { sshOpts: request.sshOpts.join(' ') }
        : {}),
      kind: 'headless',
      profile: resolveProfileTarget(request),
      lastDeployedVersion: CLI_VERSION,
      lastDeployedAt: Date.now(),
    };
    const current = await configManager.get('remoteInstalls');
    await configManager.set('remoteInstalls', upsertRemoteInstall(current, record));

    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    broadcastToAll('remoteHeadlessInstall:progress', { line: message, error: true });
    return { success: false, error: message };
  }
}

function handleInstallHeadlessOnRemote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    request: RemoteHeadlessInstallRequest
  ): Promise<RemoteHeadlessInstallResult> => performRemoteHeadlessInstall(ctx, request);
}

export function registerRemoteHeadlessInstallHandlers(ctx: HandlerContext): void {
  ipcMain.handle('remoteHeadlessInstall:install', handleInstallHeadlessOnRemote(ctx));
}

export function unregisterRemoteHeadlessInstallHandlers(): void {
  ipcMain.removeHandler('remoteHeadlessInstall:install');
}
