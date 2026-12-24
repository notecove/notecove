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
import { emitLocalEvent } from '../../events/emit-local-event';

// =============================================================================
// Registration
// =============================================================================

export function registerSmartFolderHandlers(ctx: HandlerContext): void {
  ipcMain.handle('smart-folder:list', handleListSmartFolders(ctx));
  ipcMain.handle('smart-folder:listAll', handleListAllSmartFolders(ctx));
  ipcMain.handle('smart-folder:get', handleGetSmartFolder(ctx));
  ipcMain.handle('smart-folder:create', handleCreateSmartFolder(ctx));
  ipcMain.handle('smart-folder:update', handleUpdateSmartFolder(ctx));
  ipcMain.handle('smart-folder:delete', handleDeleteSmartFolder(ctx));
  ipcMain.handle('smart-folder:query', handleQuerySmartFolder(ctx));
  ipcMain.handle('smart-folder:count', handleCountSmartFolder(ctx));
  ipcMain.handle('smart-folder:update-position', handleUpdatePosition(ctx));
  ipcMain.handle('smart-folder:duplicate', handleDuplicateSmartFolder(ctx));
  ipcMain.handle('smart-folder:reorder', handleReorderSmartFolders(ctx));
  ipcMain.handle('smart-folder:queryDirect', handleQueryDirect(ctx));
  ipcMain.handle('smart-folder:countDirect', handleCountDirect(ctx));
}

export function unregisterSmartFolderHandlers(): void {
  ipcMain.removeHandler('smart-folder:list');
  ipcMain.removeHandler('smart-folder:listAll');
  ipcMain.removeHandler('smart-folder:get');
  ipcMain.removeHandler('smart-folder:create');
  ipcMain.removeHandler('smart-folder:update');
  ipcMain.removeHandler('smart-folder:delete');
  ipcMain.removeHandler('smart-folder:query');
  ipcMain.removeHandler('smart-folder:count');
  ipcMain.removeHandler('smart-folder:update-position');
  ipcMain.removeHandler('smart-folder:duplicate');
  ipcMain.removeHandler('smart-folder:reorder');
  ipcMain.removeHandler('smart-folder:queryDirect');
  ipcMain.removeHandler('smart-folder:countDirect');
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

function handleListAllSmartFolders(ctx: HandlerContext) {
  return async (): Promise<SmartFolderCache[]> => {
    const repo = getSmartFolderRepo(ctx);
    return repo.getAllSmartFolders();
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

    ctx.broadcastToAll('smart_folder.updated', {
      sdId,
      operation: 'create',
      smartFolderId: folder.id,
    });
    emitLocalEvent(
      ctx.eventBus,
      'smart_folder.created',
      { type: 'smart_folder', id: folder.id },
      { sdId, name: folder.name }
    );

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

    ctx.broadcastToAll('smart_folder.updated', {
      sdId,
      operation: 'update',
      smartFolderId: id,
    });
    emitLocalEvent(
      ctx.eventBus,
      'smart_folder.modified',
      { type: 'smart_folder', id },
      { sdId, updates }
    );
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

    ctx.broadcastToAll('smart_folder.updated', {
      sdId,
      operation: 'delete',
      smartFolderId: id,
    });
    emitLocalEvent(ctx.eventBus, 'smart_folder.deleted', { type: 'smart_folder', id }, { sdId });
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

    // Ensure the position update's CRDT write has actually landed on disk before
    // resolving (SmartFolderManager's update listener persists fire-and-forget).
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

    ctx.broadcastToAll('smart_folder.updated', {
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

    ctx.broadcastToAll('smart_folder.updated', {
      sdId,
      operation: 'create',
      smartFolderId: duplicate.id,
    });
    emitLocalEvent(
      ctx.eventBus,
      'smart_folder.created',
      { type: 'smart_folder', id: duplicate.id },
      { sdId, name: duplicate.name, duplicatedFrom: id }
    );

    return duplicate;
  };
}

/**
 * Resolve semanticQuery → noteIdAllowList by calling the semantic search service.
 * Returns the filter with noteIdAllowList populated (and semanticQuery/textSearch cleared),
 * or the original filter if semantic search is unavailable or not requested.
 */
async function applySemanticFilter(
  filter: FilterConfig,
  ctx: HandlerContext
): Promise<FilterConfig> {
  if (!filter.semanticQuery || !ctx.semanticSearchService) return filter;

  const results = await ctx.semanticSearchService.searchSemantic(filter.semanticQuery, 100);
  const noteIdAllowList = results.map((r) => r.noteId);

  return {
    ...filter,
    // Semantic replaces text search — avoids double-filtering
    textSearch: null,
    semanticQuery: null,
    noteIdAllowList,
  };
}

/** Ad-hoc query with raw FilterConfig/SortConfig — used by Advanced Search. */
function handleQueryDirect(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    filter: FilterConfig,
    sort: SortConfig,
    limit?: number
  ): Promise<Record<string, unknown>[]> => {
    const repo = getSmartFolderRepo(ctx);
    const resolvedFilter = await applySemanticFilter(filter, ctx);
    const pagination = limit ? { limit, offset: 0 } : undefined;
    // Use a sentinel ID — manual sort positions won't apply for ad-hoc queries
    const query = buildSmartFolderQuery('__adhoc__', resolvedFilter, sort, pagination);
    return repo.executeQuery(query.sql, query.params);
  };
}

/** Ad-hoc count with raw FilterConfig/SortConfig — used by Advanced Search. */
function handleCountDirect(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    filter: FilterConfig,
    sort: SortConfig
  ): Promise<number> => {
    const repo = getSmartFolderRepo(ctx);
    const resolvedFilter = await applySemanticFilter(filter, ctx);
    const query = buildSmartFolderQuery('__adhoc__', resolvedFilter, sort);
    return repo.getQueryCount(query.sql, query.params);
  };
}

function handleReorderSmartFolders(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, folderIds: string[]): Promise<void> => {
    const sfDoc = await getSmartFolderDoc(ctx, sdId);

    // Reorder in CRDT and sync to SQLite cache
    sfDoc.reorderSmartFolders(folderIds);
    await ctx.crdtManager.syncSmartFoldersToCache(sdId);

    ctx.broadcastToAll('smart_folder.reordered', {
      sdId,
      folderIds,
    });
    for (const id of folderIds) {
      emitLocalEvent(
        ctx.eventBus,
        'smart_folder.reordered',
        { type: 'smart_folder', id },
        { sdId }
      );
    }
  };
}
