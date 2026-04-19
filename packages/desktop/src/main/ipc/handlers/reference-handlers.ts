/**
 * Reference IPC Handlers
 *
 * IPC handlers for bibliographic reference operations: create, update, delete,
 * get, listBySD, getByCitekey.
 *
 * Write operations use the per-item ReferenceDoc from CRDTManager.
 * The ReferenceManager's update listener handles disk persistence,
 * activity logging, and SQLite cache sync automatically.
 * Read operations (get, listBySD, getByCitekey) use the SQLite cache.
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import type { CreateReferenceInput, UpdateReferenceInput } from '@notecove/shared';
import { Feature } from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import type { ReferenceCache } from '../../database/reference-repository';
import { EntitlementError } from '../../entitlements/entitlement-error';

// =============================================================================
// Registration
// =============================================================================

export function registerReferenceHandlers(ctx: HandlerContext): void {
  ipcMain.handle('reference:create', handleCreateReference(ctx));
  ipcMain.handle('reference:update', handleUpdateReference(ctx));
  ipcMain.handle('reference:delete', handleDeleteReference(ctx));
  ipcMain.handle('reference:get', handleGetReference(ctx));
  ipcMain.handle('reference:listBySD', handleListBySD(ctx));
  ipcMain.handle('reference:getByCitekey', handleGetByCitekey(ctx));
  ipcMain.handle('reference:getByDoi', handleGetByDoi(ctx));
}

export function unregisterReferenceHandlers(): void {
  ipcMain.removeHandler('reference:create');
  ipcMain.removeHandler('reference:update');
  ipcMain.removeHandler('reference:delete');
  ipcMain.removeHandler('reference:get');
  ipcMain.removeHandler('reference:listBySD');
  ipcMain.removeHandler('reference:getByCitekey');
  ipcMain.removeHandler('reference:getByDoi');
}

// =============================================================================
// Entitlement guard
// =============================================================================

function requireBibtex(ctx: HandlerContext): void {
  if (!ctx.entitlementService?.isFeatureEntitled(Feature.BIBTEX)) {
    throw new EntitlementError(Feature.BIBTEX);
  }
}

// =============================================================================
// Helpers
// =============================================================================

function getReferenceRepo(ctx: HandlerContext) {
  return (ctx.database as SqliteDatabase).getReferenceRepository();
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleCreateReference(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    input: CreateReferenceInput & { id: string }
  ): Promise<ReferenceCache | null> => {
    requireBibtex(ctx);
    const refDoc = await ctx.crdtManager.loadReferenceDoc(sdId, input.id);

    if (refDoc.isInitialized()) {
      throw new Error(`Reference ${input.id} already exists`);
    }

    refDoc.initialize(input);

    // ReferenceManager's update listener handles persistence + cache sync.
    ctx.broadcastToAll('reference.updated', {
      sdId,
      operation: 'create',
      referenceId: input.id,
    });
    ctx.bibTeXWatcher.triggerExport(sdId);

    return refDoc.getRecord()
      ? ({
          id: refDoc.getRecord()!.id,
          sdId: refDoc.getRecord()!.sdId,
          citekey: refDoc.getRecord()!.citekey,
          title: refDoc.getRecord()!.title,
          authorsJson: JSON.stringify(refDoc.getRecord()!.authors),
          year: refDoc.getRecord()!.year,
          abstract: refDoc.getRecord()!.abstract,
          journal: refDoc.getRecord()!.journal,
          doi: refDoc.getRecord()!.doi,
          url: refDoc.getRecord()!.url,
          type: refDoc.getRecord()!.type,
          tagsJson: JSON.stringify(refDoc.getRecord()!.tags),
          sourceFile: refDoc.getRecord()!.sourceFile,
          created: refDoc.getRecord()!.created,
          modified: refDoc.getRecord()!.modified,
          deleted: refDoc.getRecord()!.deleted,
        } satisfies ReferenceCache)
      : null;
  };
}

function handleUpdateReference(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    referenceId: string,
    updates: UpdateReferenceInput
  ): Promise<void> => {
    requireBibtex(ctx);
    const refDoc = await ctx.crdtManager.loadReferenceDoc(sdId, referenceId);
    refDoc.update(updates);

    // ReferenceManager's update listener handles persistence + cache sync.
    ctx.broadcastToAll('reference.updated', {
      sdId,
      operation: 'update',
      referenceId,
    });
    ctx.bibTeXWatcher.triggerExport(sdId);
  };
}

function handleDeleteReference(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string, referenceId: string): Promise<void> => {
    requireBibtex(ctx);
    const refDoc = await ctx.crdtManager.loadReferenceDoc(sdId, referenceId);
    refDoc.markDeleted();

    // ReferenceManager's update listener handles persistence + cache sync.
    ctx.broadcastToAll('reference.updated', {
      sdId,
      operation: 'delete',
      referenceId,
    });
    ctx.bibTeXWatcher.triggerExport(sdId);
  };
}

function handleGetReference(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    referenceId: string
  ): Promise<ReferenceCache | null> => {
    requireBibtex(ctx);
    const repo = getReferenceRepo(ctx);
    return repo.getReference(referenceId);
  };
}

function handleListBySD(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    options?: { includeDeleted?: boolean }
  ): Promise<ReferenceCache[]> => {
    requireBibtex(ctx);
    const repo = getReferenceRepo(ctx);
    return repo.getReferencesForSD(sdId, options);
  };
}

function handleGetByCitekey(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    citekey: string
  ): Promise<ReferenceCache | null> => {
    requireBibtex(ctx);
    const repo = getReferenceRepo(ctx);
    return repo.getReferenceByCitekey(sdId, citekey);
  };
}

function handleGetByDoi(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    doi: string
  ): Promise<ReferenceCache | null> => {
    requireBibtex(ctx);
    const repo = getReferenceRepo(ctx);
    return repo.getReferenceByDoi(sdId, doi);
  };
}
