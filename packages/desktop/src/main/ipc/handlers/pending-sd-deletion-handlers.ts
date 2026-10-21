/**
 * IPC handlers for the pending-deletion cleanup flow offered after converting a storage space
 * between plaintext and encrypted (see sd-conversion-service.ts). Thin wrappers over
 * deleteSdNow() and the pending-deletions repository.
 */

import { app, ipcMain, type IpcMainInvokeEvent } from 'electron';
import { basename, join } from 'path';
import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database';
import type { PendingSdDeletion } from '../../database/pending-sd-deletions-repository';
import {
  deleteSdNow,
  PendingDeletionNotFoundError,
  type DeleteSdNowResult,
} from '../../storage/sd-pending-deletion-service';
import { resolveBackupFolderName } from '@notecove/shared';
import { resolveDefaultBackupParent } from '../../storage/sd-backup-destination';

export function registerPendingSdDeletionHandlers(ctx: HandlerContext): void {
  ipcMain.handle(
    'sd:listPendingDeletions',
    async (_e: IpcMainInvokeEvent): Promise<PendingSdDeletion[]> => {
      return (ctx.database as SqliteDatabase).getPendingSdDeletionsRepository().listAll();
    }
  );

  ipcMain.handle('sd:getDefaultBackupLocation', async (): Promise<string> => {
    return resolveDefaultBackupParent(app.getPath('downloads'), app.getPath('documents'));
  });

  ipcMain.handle(
    'sd:deletePendingSdNow',
    async (
      _e: IpcMainInvokeEvent,
      input: { sdId: string; backupDestination: unknown }
    ): Promise<DeleteSdNowResult> => {
      if (typeof input.backupDestination !== 'string' || input.backupDestination.length === 0) {
        throw new Error('A backup destination is required');
      }
      const repo = (ctx.database as SqliteDatabase).getPendingSdDeletionsRepository();
      const entry = await repo.findBySdId(input.sdId);
      if (!entry) throw new PendingDeletionNotFoundError(input.sdId);
      const folderName = await resolveBackupFolderName(
        input.backupDestination,
        basename(entry.path),
        input.sdId
      );
      return deleteSdNow(
        { repo, ...(ctx.getSyncStatus ? { getSyncStatus: ctx.getSyncStatus } : {}) },
        input.sdId,
        join(input.backupDestination, folderName),
        entry
      );
    }
  );

  ipcMain.handle(
    'sd:dismissPendingDeletion',
    async (_e: IpcMainInvokeEvent, sdId: string): Promise<void> => {
      await (ctx.database as SqliteDatabase).getPendingSdDeletionsRepository().remove(sdId);
    }
  );
}

export function unregisterPendingSdDeletionHandlers(): void {
  ipcMain.removeHandler('sd:listPendingDeletions');
  ipcMain.removeHandler('sd:getDefaultBackupLocation');
  ipcMain.removeHandler('sd:deletePendingSdNow');
  ipcMain.removeHandler('sd:dismissPendingDeletion');
}
