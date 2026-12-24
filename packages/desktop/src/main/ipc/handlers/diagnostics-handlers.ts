/**
 * Diagnostics Handlers
 *
 * IPC handlers for diagnostics operations.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type {
  DuplicateNote,
  OrphanedCRDTFile,
  MissingCRDTFile,
  StaleMigrationLock,
  OrphanedActivityLog,
} from '../../diagnostics-manager';
import { FolderTreeHealthChecker, type FolderHealthReport } from '../../crdt/folder-tree-health';

/**
 * Register all diagnostics-related IPC handlers
 */
export function registerDiagnosticsHandlers(ctx: HandlerContext): void {
  // Config operations
  ipcMain.handle('config:getDatabasePath', handleGetDatabasePath(ctx));
  ipcMain.handle('config:setDatabasePath', handleSetDatabasePath(ctx));
  ipcMain.handle('config:getLastSeenVersion', handleGetLastSeenVersion(ctx));
  ipcMain.handle('config:markVersionSeen', handleMarkVersionSeen(ctx));

  // Diagnostics operations
  ipcMain.handle('diagnostics:getDuplicateNotes', handleGetDuplicateNotes(ctx));
  ipcMain.handle('diagnostics:getOrphanedCRDTFiles', handleGetOrphanedCRDTFiles(ctx));
  ipcMain.handle('diagnostics:getMissingCRDTFiles', handleGetMissingCRDTFiles(ctx));
  ipcMain.handle('diagnostics:getStaleMigrationLocks', handleGetStaleMigrationLocks(ctx));
  ipcMain.handle('diagnostics:getOrphanedActivityLogs', handleGetOrphanedActivityLogs(ctx));
  ipcMain.handle('diagnostics:removeStaleMigrationLock', handleRemoveStaleMigrationLock(ctx));
  ipcMain.handle('diagnostics:cleanupOrphanedActivityLog', handleCleanupOrphanedActivityLog(ctx));
  ipcMain.handle('diagnostics:importOrphanedCRDT', handleImportOrphanedCRDT(ctx));
  ipcMain.handle('diagnostics:deleteMissingCRDTEntry', handleDeleteMissingCRDTEntry(ctx));
  ipcMain.handle('diagnostics:deleteDuplicateNote', handleDeleteDuplicateNote(ctx));

  // Folder tree health
  ipcMain.handle('diagnostics:checkFolderTreeHealth', handleCheckFolderTreeHealth(ctx));
  ipcMain.handle('diagnostics:repairFolderTree', handleRepairFolderTree(ctx));
}

/**
 * Unregister all diagnostics-related IPC handlers
 */
export function unregisterDiagnosticsHandlers(): void {
  ipcMain.removeHandler('config:getDatabasePath');
  ipcMain.removeHandler('config:setDatabasePath');
  ipcMain.removeHandler('config:getLastSeenVersion');
  ipcMain.removeHandler('config:markVersionSeen');

  ipcMain.removeHandler('diagnostics:getDuplicateNotes');
  ipcMain.removeHandler('diagnostics:getOrphanedCRDTFiles');
  ipcMain.removeHandler('diagnostics:getMissingCRDTFiles');
  ipcMain.removeHandler('diagnostics:getStaleMigrationLocks');
  ipcMain.removeHandler('diagnostics:getOrphanedActivityLogs');
  ipcMain.removeHandler('diagnostics:removeStaleMigrationLock');
  ipcMain.removeHandler('diagnostics:cleanupOrphanedActivityLog');
  ipcMain.removeHandler('diagnostics:importOrphanedCRDT');
  ipcMain.removeHandler('diagnostics:deleteMissingCRDTEntry');
  ipcMain.removeHandler('diagnostics:deleteDuplicateNote');
  ipcMain.removeHandler('diagnostics:checkFolderTreeHealth');
  ipcMain.removeHandler('diagnostics:repairFolderTree');
}

// =============================================================================
// Config Handler Factories
// =============================================================================

function handleGetDatabasePath(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<string> => {
    return await ctx.configManager.getDatabasePath();
  };
}

function handleSetDatabasePath(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, path: string): Promise<void> => {
    await ctx.configManager.setDatabasePath(path);
  };
}

function handleGetLastSeenVersion(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<string | undefined> => {
    return await ctx.configManager.get('lastSeenVersion');
  };
}

function handleMarkVersionSeen(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, version: string): Promise<void> => {
    await ctx.configManager.set('lastSeenVersion', version);
  };
}

// =============================================================================
// Diagnostics Handler Factories
// =============================================================================

function handleGetDuplicateNotes(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<DuplicateNote[]> => {
    return await ctx.diagnosticsManager.detectDuplicateNotes();
  };
}

function handleGetOrphanedCRDTFiles(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<OrphanedCRDTFile[]> => {
    return await ctx.diagnosticsManager.detectOrphanedCRDTFiles();
  };
}

function handleGetMissingCRDTFiles(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<MissingCRDTFile[]> => {
    return await ctx.diagnosticsManager.detectMissingCRDTFiles();
  };
}

function handleGetStaleMigrationLocks(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<StaleMigrationLock[]> => {
    return await ctx.diagnosticsManager.detectStaleMigrationLocks();
  };
}

function handleGetOrphanedActivityLogs(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<OrphanedActivityLog[]> => {
    return await ctx.diagnosticsManager.detectOrphanedActivityLogs();
  };
}

function handleRemoveStaleMigrationLock(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: number): Promise<void> => {
    await ctx.diagnosticsManager.removeStaleMigrationLock(sdId);
  };
}

function handleCleanupOrphanedActivityLog(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: number, instanceId: string): Promise<void> => {
    await ctx.diagnosticsManager.cleanupOrphanedActivityLog(sdId, instanceId);
  };
}

function handleImportOrphanedCRDT(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string, sdId: number): Promise<void> => {
    await ctx.diagnosticsManager.importOrphanedCRDT(noteId, sdId);
  };
}

function handleDeleteMissingCRDTEntry(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string, sdId: number): Promise<void> => {
    await ctx.diagnosticsManager.deleteMissingCRDTEntry(noteId, sdId);
  };
}

function handleDeleteDuplicateNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string, sdId: number): Promise<void> => {
    await ctx.diagnosticsManager.deleteDuplicateNote(noteId, sdId);
  };
}

// =============================================================================
// Folder Tree Health Handler Factories
// =============================================================================

interface FolderTreeHealthResult {
  reports: FolderHealthReport[];
  totalIssues: number;
}

function handleCheckFolderTreeHealth(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<FolderTreeHealthResult> => {
    const { database, crdtManager } = ctx;
    const checker = new FolderTreeHealthChecker();
    const sds = await database.getAllStorageDirs();
    const reports: FolderHealthReport[] = [];

    for (const sd of sds) {
      const folderTree = await crdtManager.loadFolderTree(sd.id);
      const sqlFolders = await database.getFoldersBySd(sd.id);
      const report = checker.checkHealth(folderTree, sqlFolders, sd.id);
      reports.push(report);
    }

    const totalIssues = reports.reduce(
      (sum, r) =>
        sum +
        r.missingFromSql.length +
        r.missingFromCrdt.length +
        r.nameMismatches.length +
        r.parentMismatches.length +
        r.deletedMismatches.length,
      0
    );

    return { reports, totalIssues };
  };
}

interface FolderTreeRepairResult {
  success: boolean;
  actionsApplied: number;
  error?: string;
}

function handleRepairFolderTree(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<FolderTreeRepairResult> => {
    const { database, crdtManager, broadcastToAll } = ctx;
    const checker = new FolderTreeHealthChecker();
    const sds = await database.getAllStorageDirs();
    let totalActions = 0;

    try {
      for (const sd of sds) {
        const folderTree = await crdtManager.loadFolderTree(sd.id);
        const sqlFolders = await database.getFoldersBySd(sd.id);
        const report = checker.checkHealth(folderTree, sqlFolders, sd.id);

        if (report.healthy) continue;

        const actions = checker.generateRepairActions(report, folderTree);
        for (const action of actions) {
          if (action.type === 'upsert_sql') {
            // Override sdId — CRDT may contain the creating instance's sdId
            await database.upsertFolder({ ...action.folder, sdId: sd.id });
          } else if (action.type === 'delete_sql') {
            await database.deleteFolder(action.folderId);
          }
        }
        totalActions += actions.length;

        if (actions.length > 0) {
          broadcastToAll('folder.updated', { sdId: sd.id, operation: 'repair' });
        }
      }

      return { success: true, actionsApplied: totalActions };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, actionsApplied: totalActions, error: message };
    }
  };
}
