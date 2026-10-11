/**
 * IPC handlers for locking and unlocking encrypted storage spaces.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import { createSdLockOperations } from './sd-operations-factory';
import type { SdUnlockInput, UnlockOptions } from '../../storage/sd-key-service';

export function registerSdLockHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:getLockStates', async () => createSdLockOperations(ctx).list());

  ipcMain.handle(
    'sd:unlock',
    async (_e: IpcMainInvokeEvent, sdId: string, input: SdUnlockInput, opts?: UnlockOptions) =>
      createSdLockOperations(ctx).unlock(sdId, input, opts)
  );

  ipcMain.handle('sd:lock', async (_e: IpcMainInvokeEvent, sdId: string) =>
    createSdLockOperations(ctx).lock(sdId)
  );
}

export function unregisterSdLockHandlers(): void {
  ipcMain.removeHandler('sd:getLockStates');
  ipcMain.removeHandler('sd:unlock');
  ipcMain.removeHandler('sd:lock');
}
