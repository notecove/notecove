/**
 * Storage Directory (SD) Handlers
 *
 * IPC handlers for storage directory operations: list, create, delete, rename, etc.
 */

import { ipcMain, dialog, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import type { HandlerContext } from './types';
import { setSDFolderIcon } from '../../sd-folder-icon';
import { checkIsExistingSd } from '../../sd-id-migration';
import { pinSDOffline } from '../../cloud-sync-pinner';
import type { CloudSyncProvider } from '../../cloud-sync-detector';
import { recordCloudSyncWarningDismissed } from '../../cloud-sync-warning-state';
import { getSdMigrationMonitor } from '../../sd-migration-monitor';
import { takeAttachSuggestions } from '../../sd-attach-suggestions';
import { registerSdConvertHandlers, unregisterSdConvertHandlers } from './sd-convert-handlers';
import { registerSdLockHandlers, unregisterSdLockHandlers } from './sd-lock-handlers';
import {
  registerSdEncryptionHandlers,
  unregisterSdEncryptionHandlers,
} from './sd-encryption-handlers';
import { removeStorageDirFromProfile } from './sd-removal';
import {
  registerPendingSdDeletionHandlers,
  unregisterPendingSdDeletionHandlers,
} from './pending-sd-deletion-handlers';
import {
  registerSdOrphanCleanupHandlers,
  unregisterSdOrphanCleanupHandlers,
} from './sd-orphan-cleanup-handlers';
import { getSdFileSystem } from '../../storage/sd-file-system';
import { assertNotEncryptedSd } from '../../storage/sd-operations';

/**
 * Register all SD-related IPC handlers
 */
export function registerSDHandlers(ctx: HandlerContext): void {
  ipcMain.handle('sd:list', handleListStorageDirs(ctx));
  ipcMain.handle('sd:create', handleCreateStorageDir(ctx));
  ipcMain.handle('sd:createNew', handleCreateNewStorageDir(ctx));
  ipcMain.handle('sd:setActive', handleSetActiveStorageDir(ctx));
  ipcMain.handle('sd:getActive', handleGetActiveStorageDir(ctx));
  ipcMain.handle('sd:delete', handleDeleteStorageDir(ctx));
  registerSdConvertHandlers(ctx);
  registerSdLockHandlers(ctx);
  registerSdEncryptionHandlers(ctx);
  ipcMain.handle('sd:rename', handleRenameStorageDir(ctx));
  ipcMain.handle('sd:selectPath', handleSelectSDPath(ctx));
  ipcMain.handle('sd:getCloudStoragePaths', handleGetCloudStoragePaths(ctx));
  ipcMain.handle('sd:setFolderIcon', handleSetFolderIcon(ctx));
  ipcMain.handle('sd:checkExistingSd', handleCheckExistingSd(ctx));
  ipcMain.handle('sd:pinCloudSync', handlePinCloudSync(ctx));
  ipcMain.handle('sd:dismissCloudSyncWarning', handleDismissCloudSyncWarning(ctx));
  ipcMain.handle('sd:getMigratedSds', () => getSdMigrationMonitor()?.current() ?? []);
  ipcMain.handle('sd:takeAttachSuggestions', () => takeAttachSuggestions());
  registerPendingSdDeletionHandlers(ctx);
  registerSdOrphanCleanupHandlers(ctx);
}

/**
 * Unregister all SD-related IPC handlers
 */
export function unregisterSDHandlers(): void {
  ipcMain.removeHandler('sd:list');
  ipcMain.removeHandler('sd:create');
  ipcMain.removeHandler('sd:createNew');
  ipcMain.removeHandler('sd:setActive');
  ipcMain.removeHandler('sd:getActive');
  ipcMain.removeHandler('sd:delete');
  unregisterSdConvertHandlers();
  unregisterSdLockHandlers();
  unregisterSdEncryptionHandlers();
  ipcMain.removeHandler('sd:rename');
  ipcMain.removeHandler('sd:selectPath');
  ipcMain.removeHandler('sd:takeAttachSuggestions');
  ipcMain.removeHandler('sd:getCloudStoragePaths');
  ipcMain.removeHandler('sd:setFolderIcon');
  ipcMain.removeHandler('sd:checkExistingSd');
  ipcMain.removeHandler('sd:pinCloudSync');
  ipcMain.removeHandler('sd:dismissCloudSyncWarning');
  ipcMain.removeHandler('sd:getMigratedSds');
  unregisterPendingSdDeletionHandlers();
  unregisterSdOrphanCleanupHandlers();
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleListStorageDirs(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent
  ): Promise<{ id: string; name: string; path: string; created: number; isActive: boolean }[]> => {
    return await ctx.database.getAllStorageDirs();
  };
}

function handleCreateStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, name: string, sdPath: string): Promise<string> => {
    const { database, onStorageDirCreated, broadcastToAll } = ctx;

    // Encrypted directories need a passphrase: sd:attachEncrypted
    await assertNotEncryptedSd(getSdFileSystem(), sdPath);

    // Use unified SD ID system (SD_ID file, with .sd-id migration)
    const { migrateAndGetSdId } = await import('../../sd-id-migration');
    const result = await migrateAndGetSdId(sdPath);

    const id = result.id;
    if (result.wasGenerated) {
      console.log(`[SD] Created new SD_ID in ${sdPath}: ${id}`);
    } else if (result.migrated) {
      console.log(`[SD] Migrated legacy .sd-id to SD_ID in ${sdPath}: ${id}`);
    } else {
      console.log(`[SD] Using existing SD_ID in ${sdPath}: ${id}`);
    }

    await database.createStorageDir(id, name, sdPath);

    // Initialize the new SD (register with UpdateManager, set up watchers, etc.)
    if (onStorageDirCreated) {
      await onStorageDirCreated(id, sdPath);
    }

    // Broadcast SD update to all windows
    broadcastToAll('storage_dir.updated', { operation: 'create', sdId: id });

    return id;
  };
}

function handleSetActiveStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    await ctx.database.setActiveStorageDir(sdId);
    ctx.broadcastToAll('storage_dir.updated', { operation: 'setActive', sdId });
  };
}

function handleGetActiveStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<string | null> => {
    const activeSD = await ctx.database.getActiveStorageDir();
    return activeSD ? activeSD.id : null;
  };
}

function handleDeleteStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    await removeStorageDirFromProfile(ctx, sdId);
  };
}

function handleRenameStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, newName: string): Promise<void> => {
    await ctx.database.updateStorageDirName(sdId, newName);
    ctx.broadcastToAll('storage_dir.updated', { operation: 'rename', sdId });
  };
}

function handleSelectSDPath(ctx: HandlerContext) {
  return async (event: IpcMainInvokeEvent, defaultPath?: string): Promise<string | null> => {
    void ctx; // unused but part of handler pattern

    const window = BrowserWindow.fromWebContents(event.sender);
    if (!window) {
      return null;
    }

    const dialogOptions: Electron.OpenDialogOptions = {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Storage Directory Location',
      buttonLabel: 'Select Folder',
    };

    if (defaultPath) {
      dialogOptions.defaultPath = defaultPath;
    }

    const result = await dialog.showOpenDialog(window, dialogOptions);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }

    return result.filePaths[0] ?? null;
  };
}

function handleCreateNewStorageDir(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, name: string, parentPath: string): Promise<string> => {
    const trimmedName = name.trim();

    if (!trimmedName || trimmedName.includes('/') || trimmedName.includes('\\')) {
      throw new Error('Invalid SD name: must be non-empty and contain no path separators');
    }

    // Check whether the user selected an existing SD folder as the location,
    // or whether the combined parent+name path is an existing SD.
    const parentIsExistingSd = await checkIsExistingSd(parentPath);
    const combinedPath = path.join(parentPath, trimmedName);
    const combinedIsExistingSd = !parentIsExistingSd && (await checkIsExistingSd(combinedPath));

    let sdPath: string;
    if (parentIsExistingSd) {
      sdPath = parentPath;
    } else if (combinedIsExistingSd) {
      sdPath = combinedPath;
    } else {
      sdPath = combinedPath;

      try {
        await fs.mkdir(sdPath, { recursive: false });
      } catch (err: unknown) {
        const e = err as NodeJS.ErrnoException;
        if (e.code === 'EEXIST') {
          // Directory already exists — register it as an existing SD instead of failing.
          // This handles the case where another instance already created the SD at this path.
          console.log(`[SD] Directory already exists at ${sdPath}, registering as existing SD`);
        } else {
          throw err;
        }
      }
    }

    // Reuse the existing SD init logic
    const { migrateAndGetSdId } = await import('../../sd-id-migration');
    const result = await migrateAndGetSdId(sdPath);
    const id = result.id;

    // Check for duplicates by SD_ID (handles symlinks pointing to the same SD)
    const existingSds = await ctx.database.getAllStorageDirs();
    const alreadyRegistered = existingSds.some((sd) => sd.id === id);
    if (alreadyRegistered) {
      throw new Error('This Storage Space is already added');
    }

    await ctx.database.createStorageDir(id, trimmedName, sdPath);

    if (ctx.onStorageDirCreated) {
      await ctx.onStorageDirCreated(id, sdPath);
    }

    ctx.broadcastToAll('storage_dir.updated', { operation: 'create', sdId: id });

    // Apply folder icon (fire-and-forget)
    void setSDFolderIcon(sdPath);

    return id;
  };
}

function handleCheckExistingSd(_ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, folderPath: string): Promise<boolean> => {
    return checkIsExistingSd(folderPath);
  };
}

function handleSetFolderIcon(_ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdPath: string): Promise<void> => {
    await setSDFolderIcon(sdPath);
  };
}

function handleGetCloudStoragePaths(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<Record<string, string>> => {
    void ctx; // unused but part of handler pattern

    const homeDir = os.homedir();
    const platform = os.platform();
    const candidatePaths: Record<string, string> = {};

    if (platform === 'darwin') {
      candidatePaths['iCloudDrive'] = path.join(
        homeDir,
        'Library/Mobile Documents/com~apple~CloudDocs'
      );
      candidatePaths['Dropbox'] = path.join(homeDir, 'Dropbox');
      candidatePaths['GoogleDrive'] = path.join(homeDir, 'Google Drive');
      candidatePaths['OneDrive'] = path.join(homeDir, 'OneDrive');
    } else if (platform === 'win32') {
      candidatePaths['iCloudDrive'] = path.join(homeDir, 'iCloudDrive');
      candidatePaths['Dropbox'] = path.join(homeDir, 'Dropbox');
      candidatePaths['GoogleDrive'] = path.join(homeDir, 'Google Drive');
      candidatePaths['OneDrive'] = path.join(homeDir, 'OneDrive');
    } else {
      candidatePaths['Dropbox'] = path.join(homeDir, 'Dropbox');
      candidatePaths['GoogleDrive'] = path.join(homeDir, 'Google Drive');
    }

    // Check which paths actually exist
    const existingPaths: Record<string, string> = {};
    for (const [name, dirPath] of Object.entries(candidatePaths)) {
      try {
        const stats = await fs.stat(dirPath);
        if (stats.isDirectory()) {
          existingPaths[name] = dirPath;
        }
      } catch {
        // Directory doesn't exist, skip it
      }
    }

    return existingPaths;
  };
}

function handlePinCloudSync(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    { sdId, provider }: { sdId: string; provider: CloudSyncProvider }
  ): Promise<{
    success: boolean;
    error?: string;
    needsManualAction?: boolean;
    instructions?: string;
  }> => {
    const sd = await ctx.database.getStorageDir(sdId);
    if (!sd) {
      return { success: false, error: 'Storage directory not found' };
    }
    const result = await pinSDOffline(sd.path, provider);
    // Record dismissal regardless of pin outcome
    const config = await ctx.configManager.load();
    const updated = recordCloudSyncWarningDismissed(sdId, config.cloudSyncWarnings);
    await ctx.configManager.set('cloudSyncWarnings', updated);
    return result;
  };
}

function handleDismissCloudSyncWarning(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, { sdId }: { sdId: string }): Promise<void> => {
    const config = await ctx.configManager.load();
    const updated = recordCloudSyncWarningDismissed(sdId, config.cloudSyncWarnings);
    await ctx.configManager.set('cloudSyncWarnings', updated);
  };
}
