/**
 * IPC handlers for converting a storage space between plaintext and encrypted.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { CreateEncryptedOptions } from '../../storage/sd-operations';
import { createSdOperations } from './sd-operations-factory';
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

  // Lift the freeze from a storage space whose conversion never finished
  ipcMain.handle('sd:unfreeze', async (_e: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    await createSdOperations(ctx).unfreeze(sdId);
  });
}

export function unregisterSdConvertHandlers(): void {
  ipcMain.removeHandler('sd:createEncrypted');
  ipcMain.removeHandler('sd:unfreeze');
  ipcMain.removeHandler('sd:encrypt');
  ipcMain.removeHandler('sd:decrypt');
}

/** The old SD's delete broadcast comes from removeStorageDirFromProfile; announce the new one. */
function broadcastSwitchOver(ctx: HandlerContext, newId: string): void {
  ctx.broadcastToAll('storage_dir.updated', { operation: 'create', sdId: newId });
}
