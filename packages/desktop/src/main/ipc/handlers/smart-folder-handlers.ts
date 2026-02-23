/**
 * Smart Folder IPC Handlers
 *
 * IPC handlers for smart folder operations: list, get, create, update,
 * delete, query, count, update-position, duplicate.
 *
 * Uses SmartFolderDoc CRDT as source of truth, with SQLite cache for queries.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';
import { SmartFolderDoc, buildSmartFolderQuery } from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import type { SmartFolderCache } from '../../database/smart-folder-repository';

// =============================================================================
// Registration
// =============================================================================

export function registerSmartFolderHandlers(ctx: HandlerContext): void {
  ipcMain.handle('smart-folder:list', handleListSmartFolders(ctx));
  ipcMain.handle('smart-folder:get', handleGetSmartFolder(ctx));
  ipcMain.handle('smart-folder:create', handleCreateSmartFolder(ctx));
  ipcMain.handle('smart-folder:update', handleUpdateSmartFolder(ctx));
  ipcMain.handle('smart-folder:delete', handleDeleteSmartFolder(ctx));
  ipcMain.handle('smart-folder:query', handleQuerySmartFolder(ctx));
  ipcMain.handle('smart-folder:count', handleCountSmartFolder(ctx));
  ipcMain.handle('smart-folder:update-position', handleUpdatePosition(ctx));
  ipcMain.handle('smart-folder:duplicate', handleDuplicateSmartFolder(ctx));
}

export function unregisterSmartFolderHandlers(): void {
  ipcMain.removeHandler('smart-folder:list');
  ipcMain.removeHandler('smart-folder:get');
  ipcMain.removeHandler('smart-folder:create');
  ipcMain.removeHandler('smart-folder:update');
  ipcMain.removeHandler('smart-folder:delete');
  ipcMain.removeHandler('smart-folder:query');
  ipcMain.removeHandler('smart-folder:count');
  ipcMain.removeHandler('smart-folder:update-position');
  ipcMain.removeHandler('smart-folder:duplicate');
}

// =============================================================================
// Helpers
// =============================================================================

function getSmartFolderRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getSmartFolderRepository();
}

/**
 * Load the SmartFolderDoc CRDT for the given SD.
 * Creates a new one if none exists on disk.
 */
async function loadSmartFolderDoc(ctx: HandlerContext, sdId: string): Promise<SmartFolderDoc> {
  const loadResult = await ctx.storageManager.loadSmartFolders(sdId);
  return new SmartFolderDoc(sdId, loadResult.doc);
}

/**
 * Save the SmartFolderDoc CRDT update and snapshot.
 */
async function saveSmartFolderDoc(
  ctx: HandlerContext,
  sdId: string,
  sfDoc: SmartFolderDoc
): Promise<void> {
  const update = sfDoc.encodeStateAsUpdate();
  await ctx.storageManager.writeSmartFolderUpdate(sdId, update);
  await ctx.storageManager.saveSmartFolderSnapshot(sdId, sfDoc.doc);
}

/**
 * Sync a SmartFolder from CRDT to the SQLite cache.
 */
async function syncFolderToCache(
  ctx: HandlerContext,
  sdId: string,
  folder: SmartFolder
): Promise<void> {
  const repo = getSmartFolderRepo(ctx);
  await repo.syncFromCRDT(sdId, {
    id: folder.id,
    name: folder.name,
    icon: folder.icon,
    filter: folder.filter as unknown as Record<string, unknown>,
    sort: folder.sort as unknown as Record<string, unknown>,
    created: folder.created,
    modified: folder.modified,
    deleted: folder.deleted,
  });
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleListSmartFolders(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<SmartFolderCache[]> => {
    const repo = getSmartFolderRepo(ctx);
    return repo.getSmartFoldersBySd(sdId);
  };
}

function handleGetSmartFolder(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, id: string): Promise<SmartFolderCache | null> => {
    const repo = getSmartFolderRepo(ctx);
    return repo.getSmartFolder(id);
  };
}

function handleCreateSmartFolder(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    name: string,
    icon: string,
    filter: FilterConfig,
    sort: SortConfig
  ): Promise<SmartFolder> => {
    if (!name || name.trim().length === 0) {
      throw new Error('Smart folder name cannot be empty');
    }

    const sfDoc = await loadSmartFolderDoc(ctx, sdId);
    const folder = sfDoc.createFolder({
      name: name.trim(),
      icon: icon as SmartFolder['icon'],
      filter,
      sort,
      sdId,
    });

    await saveSmartFolderDoc(ctx, sdId, sfDoc);
    await syncFolderToCache(ctx, sdId, folder);
    sfDoc.destroy();

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'create',
      smartFolderId: folder.id,
    });

    return folder;
  };
}

function handleUpdateSmartFolder(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    id: string,
    sdId: string,
    updates: { name?: string; icon?: string; filter?: FilterConfig; sort?: SortConfig }
  ): Promise<void> => {
    const sfDoc = await loadSmartFolderDoc(ctx, sdId);

    sfDoc.updateFolder(
      id,
      updates as {
        name?: string;
        icon?: SmartFolder['icon'];
        filter?: FilterConfig;
        sort?: SortConfig;
      }
    );

    const folder = sfDoc.getFolder(id);
    if (folder) {
      await saveSmartFolderDoc(ctx, sdId, sfDoc);
      await syncFolderToCache(ctx, sdId, folder);
    }
    sfDoc.destroy();

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'update',
      smartFolderId: id,
    });
  };
}

function handleDeleteSmartFolder(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, id: string, sdId: string): Promise<void> => {
    const sfDoc = await loadSmartFolderDoc(ctx, sdId);

    sfDoc.deleteFolder(id);

    const folder = sfDoc.getFolder(id);
    if (folder) {
      await saveSmartFolderDoc(ctx, sdId, sfDoc);
      await syncFolderToCache(ctx, sdId, folder);
    }
    sfDoc.destroy();

    // Clean up position cache
    const repo = getSmartFolderRepo(ctx);
    await repo.deleteAllItemPositions(id);

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'delete',
      smartFolderId: id,
    });
  };
}

function handleQuerySmartFolder(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    id: string,
    limit?: number
  ): Promise<Record<string, unknown>[]> => {
    const repo = getSmartFolderRepo(ctx);
    const cached = await repo.getSmartFolder(id);

    if (!cached) {
      throw new Error(`Smart folder not found: ${id}`);
    }

    const filter = JSON.parse(cached.filterJson) as FilterConfig;
    const sort = JSON.parse(cached.sortJson) as SortConfig;
    const pagination = limit ? { limit, offset: 0 } : undefined;

    const query = buildSmartFolderQuery(id, filter, sort, pagination);
    return repo.executeQuery(query.sql, query.params);
  };
}

function handleCountSmartFolder(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, id: string): Promise<number> => {
    const repo = getSmartFolderRepo(ctx);
    const cached = await repo.getSmartFolder(id);

    if (!cached) {
      throw new Error(`Smart folder not found: ${id}`);
    }

    const filter = JSON.parse(cached.filterJson) as FilterConfig;
    const sort = JSON.parse(cached.sortJson) as SortConfig;

    const query = buildSmartFolderQuery(id, filter, sort);
    return repo.getQueryCount(query.sql, query.params);
  };
}

function handleUpdatePosition(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    smartFolderId: string,
    sdId: string,
    itemId: string,
    itemType: string,
    position: string
  ): Promise<void> => {
    // Update in CRDT
    const sfDoc = await loadSmartFolderDoc(ctx, sdId);
    sfDoc.updateItemPosition(smartFolderId, itemId, position);
    await saveSmartFolderDoc(ctx, sdId, sfDoc);
    sfDoc.destroy();

    // Update SQLite cache
    const repo = getSmartFolderRepo(ctx);
    await repo.upsertItemPosition(smartFolderId, itemId, itemType, position);

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'update-position',
      smartFolderId,
    });
  };
}

function handleDuplicateSmartFolder(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, id: string, sdId: string): Promise<SmartFolder> => {
    const repo = getSmartFolderRepo(ctx);
    const cached = await repo.getSmartFolder(id);

    if (!cached) {
      throw new Error(`Smart folder not found: ${id}`);
    }

    const filter = JSON.parse(cached.filterJson) as FilterConfig;
    const sort = JSON.parse(cached.sortJson) as SortConfig;

    const sfDoc = await loadSmartFolderDoc(ctx, sdId);
    const duplicate = sfDoc.createFolder({
      name: `${cached.name} (copy)`,
      icon: cached.icon as SmartFolder['icon'],
      filter,
      sort,
      sdId,
    });

    await saveSmartFolderDoc(ctx, sdId, sfDoc);
    await syncFolderToCache(ctx, sdId, duplicate);
    sfDoc.destroy();

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'create',
      smartFolderId: duplicate.id,
    });

    return duplicate;
  };
}
