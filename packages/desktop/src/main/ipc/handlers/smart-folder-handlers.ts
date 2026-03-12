/**
 * Smart Folder IPC Handlers
 *
 * IPC handlers for smart folder operations: list, get, create, update,
 * delete, query, count, update-position, duplicate.
 *
 * Write operations use the singleton SmartFolderDoc from CRDTManager.
 * The SmartFolderManager's update listener handles disk persistence,
 * activity logging, and SQLite cache sync automatically.
 * Read operations (list, get, query, count) use the SQLite cache.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { FilterConfig, SortConfig, SmartFolder } from '@notecove/shared';
import { buildSmartFolderQuery } from '@notecove/shared';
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
  ipcMain.handle('smart-folder:reorder', handleReorderSmartFolders(ctx));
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
  ipcMain.removeHandler('smart-folder:reorder');
}

// =============================================================================
// Helpers
// =============================================================================

function getSmartFolderRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getSmartFolderRepository();
}

/**
 * Get the singleton SmartFolderDoc for an SD from CRDTManager.
 * Loads it if not already loaded.
 */
async function getSmartFolderDoc(ctx: HandlerContext, sdId: string) {
  return ctx.crdtManager.loadSmartFolderDoc(sdId);
}

// =============================================================================
// Tag Name Resolution
// =============================================================================

/**
 * Enrich a FilterConfig's tagFilter with tag names alongside IDs.
 *
 * Tag IDs are profile-local (random UUIDs generated per-profile). When a smart
 * folder syncs to a new profile, the tag IDs in filterJson don't exist there.
 * By storing tag names (which are stable across profiles), the query builder can
 * resolve them to the local profile's IDs at query time.
 *
 * This runs in the main process where the database is directly accessible.
 */
async function enrichFilterWithTagNames(
  filter: FilterConfig,
  database: SqliteDatabase
): Promise<FilterConfig> {
  if (!filter.tagFilter) return filter;

  const resolveNames = async (ids: string[] | null | undefined): Promise<string[] | null> => {
    if (!ids || ids.length === 0) return null;
    const names: string[] = [];
    for (const id of ids) {
      const tag = await database.getTag(id);
      if (tag) names.push(tag.name);
    }
    return names.length > 0 ? names : null;
  };

  const includeTagNames = await resolveNames(filter.tagFilter.includeTagIds);
  const excludeTagNames = await resolveNames(filter.tagFilter.excludeTagIds);

  return {
    ...filter,
    tagFilter: {
      ...filter.tagFilter,
      includeTagNames: includeTagNames ?? filter.tagFilter.includeTagNames ?? null,
      excludeTagNames: excludeTagNames ?? filter.tagFilter.excludeTagNames ?? null,
    },
  };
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

    const sfDoc = await getSmartFolderDoc(ctx, sdId);
    const enrichedFilter = await enrichFilterWithTagNames(filter, ctx.database as SqliteDatabase);
    const folder = sfDoc.createFolder({
      name: name.trim(),
      icon: icon as SmartFolder['icon'],
      filter: enrichedFilter,
      sort,
      sdId,
    });

    // SmartFolderManager's update listener handles persistence + cache sync.
    // Ensure cache is synced before broadcasting so renderer reads fresh data.
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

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
    const sfDoc = await getSmartFolderDoc(ctx, sdId);

    const enrichedUpdates = updates.filter
      ? {
          ...updates,
          filter: await enrichFilterWithTagNames(updates.filter, ctx.database as SqliteDatabase),
        }
      : updates;

    sfDoc.updateFolder(
      id,
      enrichedUpdates as {
        name?: string;
        icon?: SmartFolder['icon'];
        filter?: FilterConfig;
        sort?: SortConfig;
      }
    );

    // SmartFolderManager's update listener handles persistence + cache sync.
    // Ensure cache is synced before broadcasting so renderer reads fresh data.
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'update',
      smartFolderId: id,
    });
  };
}

function handleDeleteSmartFolder(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, id: string, sdId: string): Promise<void> => {
    const sfDoc = await getSmartFolderDoc(ctx, sdId);
    sfDoc.deleteFolder(id);

    // SmartFolderManager's update listener handles persistence + cache sync.
    // Ensure cache is synced before broadcasting so renderer reads fresh data.
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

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
    // Update in CRDT (SmartFolderManager handles persistence + activity logging)
    const sfDoc = await getSmartFolderDoc(ctx, sdId);
    sfDoc.updateItemPosition(smartFolderId, itemId, position);

    // Update SQLite cache directly (positions are not synced via the folder-level cache)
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

    const sfDoc = await getSmartFolderDoc(ctx, sdId);
    const duplicate = sfDoc.createFolder({
      name: `${cached.name} (copy)`,
      icon: cached.icon as SmartFolder['icon'],
      filter,
      sort,
      sdId,
    });

    // SmartFolderManager's update listener handles persistence + cache sync.
    // Ensure cache is synced before broadcasting so renderer reads fresh data.
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

    ctx.broadcastToAll('smart-folder:updated', {
      sdId,
      operation: 'create',
      smartFolderId: duplicate.id,
    });

    return duplicate;
  };
}

function handleReorderSmartFolders(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, folderIds: string[]): Promise<void> => {
    const sfDoc = await getSmartFolderDoc(ctx, sdId);

    // Reorder in CRDT and sync to SQLite cache
    sfDoc.reorderSmartFolders(folderIds);
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

    ctx.broadcastToAll('smart-folder:reordered', {
      sdId,
      folderIds,
    });
  };
}
