/**
 * Remote CLI Install Handlers
 *
 * Drives `installCliOnRemote` (from `@notecove/cli/lib`) in-process to provision the
 * `notecove` CLI binary on a remote host over SSH — no shelling out to a child
 * `notecove` process. Progress lines are streamed to the renderer via
 * `remoteCliInstall:progress`, and on success the result is recorded in the
 * remote-install registry (AppConfig.remoteInstalls, see remote-install-registry.ts).
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { randomUUID } from 'crypto';
import { installCliOnRemote, CLI_VERSION } from '@notecove/cli/lib';
import type { HandlerContext } from './types';
import { upsertRemoteInstall, type RemoteCliInstallRecord } from '../../remote-install-registry';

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

/**
 * Core install logic, reused directly (in-process, no IPC round-trip) by the Phase 7
 * "upgrade" management handler. When `existingRecordId` is given, the upserted record
 * reuses that id (updating the entry in place) instead of registering a new one.
 */
export async function performRemoteCliInstall(
  ctx: HandlerContext,
  request: RemoteCliInstallRequest,
  existingRecordId?: string
): Promise<RemoteCliInstallResult> {
  const { configManager, broadcastToAll } = ctx;

  try {
    await installCliOnRemote({
      sshHost: request.sshHost,
      extraSSHOpts: request.sshOpts ?? [],
      repoRoot: request.repoRoot ?? null,
      ...(request.force !== undefined ? { force: request.force } : {}),
      onProgress: (line: string) => {
        broadcastToAll('remoteCliInstall:progress', { line });
      },
    });

    const record: RemoteCliInstallRecord = {
      id: existingRecordId ?? randomUUID(),
      sshHost: request.sshHost,
      ...(request.sshOpts && request.sshOpts.length > 0
        ? { sshOpts: request.sshOpts.join(' ') }
        : {}),
      kind: 'cli',
      lastDeployedVersion: CLI_VERSION,
      lastDeployedAt: Date.now(),
    };
    const current = await configManager.get('remoteInstalls');
    await configManager.set('remoteInstalls', upsertRemoteInstall(current, record));

    return { success: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    broadcastToAll('remoteCliInstall:progress', { line: message, error: true });
    return { success: false, error: message };
  }
}

function handleInstallCliOnRemote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    request: RemoteCliInstallRequest
  ): Promise<RemoteCliInstallResult> => performRemoteCliInstall(ctx, request);
}

/**
 * Register the remote CLI install IPC handler.
 */
export function registerRemoteCliInstallHandlers(ctx: HandlerContext): void {
  ipcMain.handle('remoteCliInstall:install', handleInstallCliOnRemote(ctx));
}

/**
 * Unregister the remote CLI install IPC handler.
 */
export function unregisterRemoteCliInstallHandlers(): void {
  ipcMain.removeHandler('remoteCliInstall:install');
}
