/**
 * BibTeX IPC Handlers
 *
 * IPC handlers for per-SD BibTeX settings: get and set the .bib file path
 * associated with a storage directory. When bibtex_path is NULL, BibTeX sync
 * is disabled for that SD.
 */

import { ipcMain, dialog, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import { lookupDOI } from '../../bibtex/crossref-service';
import { Feature } from '@notecove/shared';
import { EntitlementError } from '../../entitlements/entitlement-error';

// =============================================================================
// Registration
// =============================================================================

export function registerBibtexHandlers(ctx: HandlerContext): void {
  ipcMain.handle('bibtex:getSettings', handleGetSettings(ctx));
  ipcMain.handle('bibtex:setSettings', handleSetSettings(ctx));
  ipcMain.handle('bibtex:selectFile', handleSelectFile());
  ipcMain.handle('bibtex:reload', handleReload(ctx));
  ipcMain.handle('doi:lookup', handleLookupDOI());
}

export function unregisterBibtexHandlers(): void {
  ipcMain.removeHandler('bibtex:getSettings');
  ipcMain.removeHandler('bibtex:setSettings');
  ipcMain.removeHandler('bibtex:selectFile');
  ipcMain.removeHandler('bibtex:reload');
  ipcMain.removeHandler('doi:lookup');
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
// Handler Factories
// =============================================================================

function handleGetSettings(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string
  ): Promise<{ bibPath: string | null; citationStyle: string }> => {
    requireBibtex(ctx);
    const adapter = ctx.database.getAdapter();
    const row = await adapter.get<{ bibtex_path: string | null; citation_style: string | null }>(
      'SELECT bibtex_path, citation_style FROM storage_dirs WHERE id = ?',
      [sdId]
    );
    return { bibPath: row?.bibtex_path ?? null, citationStyle: row?.citation_style ?? 'apa' };
  };
}

function handleSetSettings(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    bibPath: string | null,
    citationStyle?: string
  ): Promise<void> => {
    requireBibtex(ctx);
    const adapter = ctx.database.getAdapter();
    await adapter.exec('UPDATE storage_dirs SET bibtex_path = ?, citation_style = ? WHERE id = ?', [
      bibPath,
      citationStyle ?? null,
      sdId,
    ]);
    ctx.bibTeXWatcher.updateWatcher(sdId, bibPath);
  };
}

function handleReload(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<void> => {
    requireBibtex(ctx);
    await ctx.bibTeXWatcher.triggerImport(sdId);
  };
}

function handleLookupDOI() {
  return async (_event: IpcMainInvokeEvent, doi: string) => lookupDOI(doi);
}

function handleSelectFile() {
  return async (_event: IpcMainInvokeEvent, defaultPath?: string): Promise<string | null> => {
    const opts: Parameters<typeof dialog.showOpenDialog>[0] = {
      title: 'Select BibTeX File',
      filters: [
        { name: 'BibTeX Files', extensions: ['bib'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['openFile'],
    };
    if (defaultPath) opts.defaultPath = defaultPath;
    const result = await dialog.showOpenDialog(opts);
    return result.canceled || result.filePaths.length === 0 ? null : (result.filePaths[0] ?? null);
  };
}
