/**
 * IPC handlers for converting a storage space between plaintext and encrypted.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { rm } from 'fs/promises';
import type { HandlerContext } from './types';
import {
  inspectSdPath,
  type AttachEncryptedOptions,
  type CreateEncryptedOptions,
} from '../../storage/sd-operations';
import { getSdFileSystem } from '../../storage/sd-file-system';
import { createSdOperations } from './sd-operations-factory';
import type { UnlockMode } from '../../storage/sd-key-service';
import { removeStorageDirFromProfile } from './sd-removal';
import { cleanupScratchSdIfPending } from '../../sd-scratch-cleanup';
import type { SqliteDatabase } from '../../database';

interface ConvertInput {
  sdId: string;
  targetPath: string;
  name: string;
}

interface EncryptInput extends ConvertInput {
  passphrase: string;
  mode?: UnlockMode;
  localPassword?: string;
}

export function registerSdConvertHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:encrypt', async (_e: IpcMainInvokeEvent, input: EncryptInput) => {
    const service = createSdOperations(ctx);
    const result = await service.encrypt({
      ...input,
      onProgress: (p) => ctx.broadcastToAll('sd:conversionProgress', { sdId: input.sdId, ...p }),
    });
    broadcastSwitchOver(ctx, result.newSdId);
    return { newSdId: result.newSdId, recoveryKey: result.recoveryKey };
  });

  ipcMain.handle('sd:decrypt', async (_e: IpcMainInvokeEvent, input: ConvertInput) => {
    const service = createSdOperations(ctx);
    const result = await service.decrypt({
      ...input,
      onProgress: (p) => ctx.broadcastToAll('sd:conversionProgress', { sdId: input.sdId, ...p }),
    });
    broadcastSwitchOver(ctx, result.newSdId);
    return { newSdId: result.newSdId };
  });

  ipcMain.handle(
    'sd:createEncrypted',
    async (_e: IpcMainInvokeEvent, input: CreateEncryptedOptions) => {
      const result = await createSdOperations(ctx).createEncrypted(input);
      broadcastSwitchOver(ctx, result.sdId);
      return { sdId: result.sdId, recoveryKey: result.recoveryKey };
    }
  );

  ipcMain.handle('sd:inspectPath', (_e: IpcMainInvokeEvent, path: string) =>
    inspectSdPath(getSdFileSystem(), path)
  );

  ipcMain.handle(
    'sd:attachEncrypted',
    async (_e: IpcMainInvokeEvent, input: AttachEncryptedOptions) => {
      const result = await createSdOperations(ctx).attachEncrypted(input);
      if (result.status === 'attached') {
        broadcastSwitchOver(ctx, result.sdId);
        const db = ctx.database as SqliteDatabase;
        await cleanupScratchSdIfPending({
          countProjects: async (sdId) =>
            (await db.getProjectRepository().listProjects(sdId)).length,
          countNotes: (sdId) => db.getNoteRepository().getAllNotesCount(sdId),
          removeFromProfile: (sdId) => removeStorageDirFromProfile(ctx, sdId),
          deleteFolder: (path) => rm(path, { recursive: true, force: true }),
        });
      }
      return result;
    }
  );

  // Lift the freeze from a storage space whose conversion never finished
  ipcMain.handle('sd:unfreeze', async (_e: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    await createSdOperations(ctx).unfreeze(sdId);
  });
}

export function unregisterSdConvertHandlers(): void {
  ipcMain.removeHandler('sd:createEncrypted');
  ipcMain.removeHandler('sd:inspectPath');
  ipcMain.removeHandler('sd:attachEncrypted');
  ipcMain.removeHandler('sd:unfreeze');
  ipcMain.removeHandler('sd:encrypt');
  ipcMain.removeHandler('sd:decrypt');
}

/** The old SD's delete broadcast comes from removeStorageDirFromProfile; announce the new one. */
function broadcastSwitchOver(ctx: HandlerContext, newId: string): void {
  ctx.broadcastToAll('storage_dir.updated', { operation: 'create', sdId: newId });
}
