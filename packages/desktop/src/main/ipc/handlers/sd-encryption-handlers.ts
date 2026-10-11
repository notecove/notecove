/**
 * IPC handlers for per-SD encryption settings (unlock mode, passwords, key slots).
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import { createSdEncryptionOperations } from './sd-operations-factory';
import type { UnlockMode } from '../../storage/sd-key-service';

export function registerSdEncryptionHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:encryption:details', async (_e: IpcMainInvokeEvent, sdId: string) =>
    createSdEncryptionOperations(ctx).details(sdId)
  );

  ipcMain.handle(
    'sd:encryption:setUnlockMode',
    async (_e: IpcMainInvokeEvent, sdId: string, mode: UnlockMode, localPassword?: string) =>
      createSdEncryptionOperations(ctx).setUnlockMode(sdId, mode, localPassword)
  );

  ipcMain.handle(
    'sd:encryption:changeLocalPassword',
    async (_e: IpcMainInvokeEvent, sdId: string, oldPassword: string, newPassword: string) =>
      createSdEncryptionOperations(ctx).changeLocalPassword(sdId, oldPassword, newPassword)
  );

  ipcMain.handle(
    'sd:encryption:changePassphrase',
    async (_e: IpcMainInvokeEvent, sdId: string, oldPassphrase: string, newPassphrase: string) =>
      createSdEncryptionOperations(ctx).changePassphrase(sdId, oldPassphrase, newPassphrase)
  );

  ipcMain.handle(
    'sd:encryption:removeSlot',
    async (_e: IpcMainInvokeEvent, sdId: string, slotId: string) =>
      createSdEncryptionOperations(ctx).removeSlot(sdId, slotId)
  );
}

export function unregisterSdEncryptionHandlers(): void {
  ipcMain.removeHandler('sd:encryption:details');
  ipcMain.removeHandler('sd:encryption:setUnlockMode');
  ipcMain.removeHandler('sd:encryption:changeLocalPassword');
  ipcMain.removeHandler('sd:encryption:changePassphrase');
  ipcMain.removeHandler('sd:encryption:removeSlot');
}
