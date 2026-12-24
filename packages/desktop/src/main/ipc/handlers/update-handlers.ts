/**
 * Auto-Update IPC Handlers
 *
 * Bridges the AutoUpdateService (EventEmitter) to renderer processes via IPC.
 * Listens to service events and relays them as IPC events to all windows.
 * Handles update:check and update:install commands from the renderer.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { AutoUpdateService } from '../../auto-update-service';
import type { UpdateInfo, UpdateDownloadProgress } from '../contract';

type BroadcastFn = (channel: string, ...args: unknown[]) => void;

let cleanupListeners: (() => void) | null = null;

/**
 * Register auto-update IPC handlers
 *
 * Unlike other handlers that use HandlerContext, update handlers take the
 * AutoUpdateService directly since the service is initialized independently.
 */
export function registerUpdateHandlers(
  autoUpdateService: AutoUpdateService,
  broadcastToAll: BroadcastFn
): void {
  // --- Command handlers (renderer → main) ---

  ipcMain.handle('update:check', async (_event: IpcMainInvokeEvent): Promise<void> => {
    await autoUpdateService.checkForUpdates(true);
  });

  ipcMain.handle('update:install', (_event: IpcMainInvokeEvent): void => {
    autoUpdateService.quitAndInstall();
  });

  // --- Event relay (service → renderer) ---

  const onChecking = (): void => {
    broadcastToAll('update:checking');
  };

  const onUpdateAvailable = (info: UpdateInfo): void => {
    broadcastToAll('update:available', info);
  };

  const onUpdateNotAvailable = (info: UpdateInfo): void => {
    broadcastToAll('update:not-available', info);
  };

  const onDownloadProgress = (progress: UpdateDownloadProgress): void => {
    broadcastToAll('update:download-progress', progress);
  };

  const onUpdateDownloaded = (info: UpdateInfo): void => {
    broadcastToAll('update:downloaded', info);
  };

  const onUpdateError = (message: string): void => {
    broadcastToAll('update:error', message);
  };

  autoUpdateService.on('checking', onChecking);
  autoUpdateService.on('update-available', onUpdateAvailable);
  autoUpdateService.on('update-not-available', onUpdateNotAvailable);
  autoUpdateService.on('download-progress', onDownloadProgress);
  autoUpdateService.on('update-downloaded', onUpdateDownloaded);
  autoUpdateService.on('update-error', onUpdateError);

  cleanupListeners = () => {
    autoUpdateService.off('checking', onChecking);
    autoUpdateService.off('update-available', onUpdateAvailable);
    autoUpdateService.off('update-not-available', onUpdateNotAvailable);
    autoUpdateService.off('download-progress', onDownloadProgress);
    autoUpdateService.off('update-downloaded', onUpdateDownloaded);
    autoUpdateService.off('update-error', onUpdateError);
  };
}

/**
 * Unregister auto-update IPC handlers
 */
export function unregisterUpdateHandlers(): void {
  ipcMain.removeHandler('update:check');
  ipcMain.removeHandler('update:install');

  if (cleanupListeners) {
    cleanupListeners();
    cleanupListeners = null;
  }
}
