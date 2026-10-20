/**
 * IPC handlers for the retroactive orphaned-SD cleanup flow (GH #59): an SD converted (encrypted
 * or decrypted) before Step 1-4's auto-offer existed has no back-pointer and can't be
 * auto-discovered. The user instead browses to the orphaned folder via the native picker; these
 * handlers verify it, then back it up and delete it using the same flow as the auto-offer path.
 */

import { basename, join } from 'path';
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import { verifyOrphanSd } from '../../storage/sd-orphan-verify';
import { backupAndDeleteSd } from '../../storage/sd-backup-and-delete';
import { resolveBackupFolderName } from '../../storage/sd-backup-destination';
import { getSdFileSystem } from '../../storage/sd-file-system';
import { isSdCaughtUp } from '../../storage/sd-caught-up';

export interface OrphanSdVerifyResult {
  sdId: string;
  targetSdId: string;
  direction: 'encrypt' | 'decrypt';
  /** Whether the MIGRATED_TO target SD is currently registered in this profile. */
  targetRegistered: boolean;
  /** Null when the target SD isn't registered here, so catch-up can't be checked. */
  targetCaughtUp: boolean | null;
}

export function registerSdOrphanCleanupHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:verifyOrphanSd', handleVerifyOrphanSd(ctx));
  ipcMain.handle('sd:deleteOrphanSdNow', handleDeleteOrphanSdNow(ctx));
}

export function unregisterSdOrphanCleanupHandlers(): void {
  ipcMain.removeHandler('sd:verifyOrphanSd');
  ipcMain.removeHandler('sd:deleteOrphanSdNow');
}

function handleVerifyOrphanSd(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdPath: string): Promise<OrphanSdVerifyResult> => {
    const info = await verifyOrphanSd(
      getSdFileSystem(),
      async (sdId) => (await ctx.database.getStorageDir(sdId)) !== null,
      sdPath
    );

    const targetEntry = await ctx.database.getStorageDir(info.targetSdId);
    const targetRegistered = targetEntry !== null;
    const targetCaughtUp = targetRegistered
      ? isSdCaughtUp(ctx.getSyncStatus, info.targetSdId)
      : null;

    return { ...info, targetRegistered, targetCaughtUp };
  };
}

function handleDeleteOrphanSdNow(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    args: { sdPath: string; backupDestination: string }
  ): Promise<{ status: 'deleted' }> => {
    const { sdPath, backupDestination } = args;
    if (!sdPath || typeof sdPath !== 'string') {
      throw new Error('A storage directory path is required.');
    }
    if (!backupDestination || typeof backupDestination !== 'string') {
      throw new Error('A backup destination is required.');
    }

    // Re-verify immediately before touching disk: defense in depth against the picked folder
    // having changed state (e.g. become registered) since the earlier sd:verifyOrphanSd call.
    const info = await verifyOrphanSd(
      getSdFileSystem(),
      async (sdId) => (await ctx.database.getStorageDir(sdId)) !== null,
      sdPath
    );

    const folderName = await resolveBackupFolderName(
      backupDestination,
      basename(sdPath),
      info.sdId
    );
    await backupAndDeleteSd(sdPath, join(backupDestination, folderName));

    return { status: 'deleted' };
  };
}
