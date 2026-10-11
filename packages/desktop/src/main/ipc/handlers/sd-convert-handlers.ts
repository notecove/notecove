/**
 * IPC handlers for converting a storage space between plaintext and encrypted.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import { removeStorageDirFromProfile } from './sd-removal';
import { SdConversionService } from '../../storage/sd-conversion-service';
import { getSdFileSystem, getSdKeyRegistry } from '../../storage/sd-file-system';
import { MIGRATED_TO_FILE } from '@shared/crypto/sd-transcoder';
import { getSdMigrationMonitor } from '../../sd-migration-monitor';
import type { UnlockMode } from '../../storage/sd-key-service';

interface ConvertInput {
  sdId: string;
  targetPath: string;
  name: string;
}

export interface EncryptInput extends ConvertInput {
  passphrase: string;
  mode?: UnlockMode;
  localPassword?: string;
}

export function registerSdConvertHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:encrypt', async (_e: IpcMainInvokeEvent, input: EncryptInput) => {
    const service = createService(ctx);
    const result = await service.encrypt({
      ...input,
      onProgress: (p) => ctx.broadcastToAll('sd:conversionProgress', { sdId: input.sdId, ...p }),
    });
    broadcastSwitchOver(ctx, result.newSdId);
    return { newSdId: result.newSdId, recoveryKey: result.recoveryKey };
  });

  ipcMain.handle('sd:decrypt', async (_e: IpcMainInvokeEvent, input: ConvertInput) => {
    const service = createService(ctx);
    const result = await service.decrypt({
      ...input,
      onProgress: (p) => ctx.broadcastToAll('sd:conversionProgress', { sdId: input.sdId, ...p }),
    });
    broadcastSwitchOver(ctx, result.newSdId);
    return { newSdId: result.newSdId };
  });

  // Lift the freeze from a storage space whose conversion never finished
  ipcMain.handle('sd:unfreeze', async (_e: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    const sd = await ctx.database.getStorageDir(sdId);
    if (!sd) throw new Error(`Storage directory ${sdId} not found`);
    const fs = getSdFileSystem();
    try {
      await fs.deleteFile(fs.joinPath(sd.path, MIGRATED_TO_FILE));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    getSdKeyRegistry().unfreeze(sd.path);
    await getSdMigrationMonitor()?.checkOnce();
  });
}

export function unregisterSdConvertHandlers(): void {
  ipcMain.removeHandler('sd:unfreeze');
  ipcMain.removeHandler('sd:encrypt');
  ipcMain.removeHandler('sd:decrypt');
}

/** The old SD's delete broadcast comes from removeStorageDirFromProfile; announce the new one. */
function broadcastSwitchOver(ctx: HandlerContext, newId: string): void {
  ctx.broadcastToAll('storage_dir.updated', { operation: 'create', sdId: newId });
}

function createService(ctx: HandlerContext): SdConversionService {
  if (!ctx.sdKeyService) throw new Error('Encryption is not available');
  return new SdConversionService({
    keyService: ctx.sdKeyService,
    db: ctx.database,
    fs: getSdFileSystem(),
    registry: getSdKeyRegistry(),
    addSd: async (id, path) => {
      await ctx.onStorageDirCreated?.(id, path);
    },
    removeSd: (id) => removeStorageDirFromProfile(ctx, id),
  });
}
