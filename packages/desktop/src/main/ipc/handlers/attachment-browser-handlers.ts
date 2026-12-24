/**
 * Attachment Browser Handlers
 *
 * Read-only IPC for the Attachments Browser window: browse/search all non-deleted
 * attachments across storage directories. Thumbnails, preview and export reuse the
 * existing `attachment:*` handlers.
 */

import { app, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as fs from 'fs/promises';
import {
  MediaStorage,
  SyncDirectoryStructure,
  type AttachmentBrowseQuery,
  AttachmentBrowseResult,
  AttachmentCache,
} from '@notecove/shared';
import { getSdFileSystem } from '../../storage/sd-file-system';
import type { HandlerContext } from './types';
import type { SqliteDatabase } from '../../database/database';
import { getThumbnailGenerator } from './image-handlers';
import { indexImageAttachments } from '../../services/image-attachment-indexer';
import { isHeadlessTestRun } from '../../headless';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** Minimum gap between image index passes (filesystem scan across all SDs) */
const INDEX_INTERVAL_MS = 30_000;

const ATTACHMENT_TYPES: readonly AttachmentCache['type'][] = ['image', 'pdf', 'video', 'file'];
type SortField = NonNullable<AttachmentBrowseQuery['sortBy']>;
const SORT_FIELDS: readonly SortField[] = ['name', 'created', 'size', 'type'];

export function registerAttachmentBrowserHandlers(ctx: HandlerContext): void {
  ipcMain.handle('attachmentBrowser:search', handleSearch(ctx));
  ipcMain.handle('attachmentBrowser:openOwner', handleOpenOwner(ctx));
  ipcMain.handle('attachmentBrowser:exportImage', handleExportImage(ctx));
  ipcMain.handle('attachmentBrowser:getImageThumbnail', handleGetImageThumbnail(ctx));
}

export function unregisterAttachmentBrowserHandlers(): void {
  ipcMain.removeHandler('attachmentBrowser:search');
  ipcMain.removeHandler('attachmentBrowser:openOwner');
  ipcMain.removeHandler('attachmentBrowser:exportImage');
  ipcMain.removeHandler('attachmentBrowser:getImageThumbnail');
}

/**
 * The renderer is untrusted input: whitelist enum-like fields and clamp paging
 * so nothing user-controlled reaches the SQL layer except bound parameters.
 */
function normalizeQuery(raw: unknown): AttachmentBrowseQuery {
  const input = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const query: AttachmentBrowseQuery = {};

  if (typeof input['search'] === 'string') query.search = input['search'];
  if (typeof input['sdId'] === 'string') query.sdId = input['sdId'];

  if (Array.isArray(input['types'])) {
    query.types = input['types'].filter((t): t is AttachmentCache['type'] =>
      ATTACHMENT_TYPES.includes(t as AttachmentCache['type'])
    );
  }

  const sortBy = SORT_FIELDS.find((f) => f === input['sortBy']);
  if (sortBy) query.sortBy = sortBy;
  if (input['sortDir'] === 'asc' || input['sortDir'] === 'desc') {
    query.sortDir = input['sortDir'];
  }

  const limit = typeof input['limit'] === 'number' ? input['limit'] : DEFAULT_LIMIT;
  query.limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
  const offset = typeof input['offset'] === 'number' ? input['offset'] : 0;
  query.offset = Math.max(0, Math.floor(offset));

  return query;
}

/**
 * Images are saved without an `attachments` row, so register them lazily when the browser
 * loads its first page. The first pass is awaited so images show up immediately; later
 * passes (picking up images added meanwhile) run in the background so searching stays fast.
 */
function createImageIndexer(ctx: HandlerContext): () => Promise<void> {
  let lastStarted = 0;
  let hasCompleted = false;

  const run = async (): Promise<void> => {
    try {
      await indexImageAttachments(ctx.database as SqliteDatabase);
    } catch (err) {
      console.error('[AttachmentBrowser] Image indexing failed:', err);
    } finally {
      hasCompleted = true;
    }
  };

  return async () => {
    const now = Date.now();
    if (hasCompleted && now - lastStarted < INDEX_INTERVAL_MS) return;
    const wasFirst = !hasCompleted;
    lastStarted = now;
    const pass = run();
    if (wasFirst) await pass;
  };
}

function handleSearch(ctx: HandlerContext) {
  const ensureImagesIndexed = createImageIndexer(ctx);
  return async (_event: IpcMainInvokeEvent, raw?: unknown): Promise<AttachmentBrowseResult> => {
    const query = normalizeQuery(raw);
    if (query.offset === 0) await ensureImagesIndexed();
    return ctx.database.browseAttachments(query);
  };
}

/**
 * Open the note/task that owns an attachment in a new minimal window (no folder tree/notes
 * list) and bring it to the front.
 * A task id is also a note row id, so check tasks first to route to the task view.
 */
function handleOpenOwner(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    itemId: unknown
  ): Promise<{ success: boolean; error?: string }> => {
    if (typeof itemId !== 'string' || itemId.length === 0) {
      return { success: false, error: 'Invalid owner id' };
    }
    if (!ctx.createWindowFn) return { success: false, error: 'No window factory' };

    const task = await (ctx.database as SqliteDatabase).getTaskRepository().getTask(itemId);
    let win;
    if (task) {
      win = ctx.createWindowFn({ minimal: true, taskId: itemId });
    } else if (await ctx.database.getNote(itemId)) {
      win = ctx.createWindowFn({ minimal: true, noteId: itemId });
    } else {
      return { success: false, error: 'Owner not found' };
    }

    // Skip under E2E so tests don't steal focus from the developer's desktop
    if (!isHeadlessTestRun()) {
      app.focus({ steal: true });
      if (!win.isDestroyed()) win.focus();
    }
    return { success: true };
  };
}

/**
 * Resolve a media-stored (Phase 12) image attachment to its file. Everything is derived from
 * the attachment row; the renderer only supplies the id. Throws if the attachment is not a
 * live image with a media file (e.g. legacy `images` rows, which the old image APIs handle).
 */
async function resolveMediaImage(
  ctx: HandlerContext,
  attachmentId: unknown
): Promise<{ row: AttachmentCache; filePath: string }> {
  if (typeof attachmentId !== 'string' || attachmentId.length === 0) {
    throw new Error('Invalid attachment id');
  }
  const row = await ctx.database.getAttachment(attachmentId);
  if (!row || row.deletedAt !== null || row.type !== 'image' || !row.itemId) {
    throw new Error(`Image attachment not found: ${attachmentId}`);
  }
  const sd = await ctx.database.getStorageDir(row.sdId);
  if (!sd) throw new Error(`Storage directory not found: ${row.sdId}`);

  const fsAdapter = getSdFileSystem();
  const media = new MediaStorage(
    fsAdapter,
    new SyncDirectoryStructure(fsAdapter, { id: sd.id, path: sd.path, label: sd.name })
  );
  const isTask = !!(await (ctx.database as SqliteDatabase).getTaskRepository().getTask(row.itemId));
  const itemType = isTask ? 'task' : 'note';
  if (!(await media.mediaExists(itemType, row.itemId, row.id, row.mimeType))) {
    throw new Error(`Image file not found: ${attachmentId}`);
  }
  return {
    row,
    filePath: media.getMediaFilePath(itemType, row.itemId, row.id, row.mimeType),
  };
}

/**
 * Downscaled thumbnail (data URL) for a media-stored image, generated on first request and
 * cached. Returns null if the image can't be decoded; the renderer then shows an icon.
 */
function handleGetImageThumbnail(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: unknown): Promise<string | null> => {
    const { row, filePath } = await resolveMediaImage(ctx, attachmentId);
    const generator = getThumbnailGenerator();

    const cached = await generator.getThumbnailDataUrl(row.sdId, row.id);
    if (cached) return cached;

    try {
      const data = Buffer.from(await getSdFileSystem().readFile(filePath));
      await generator.generateThumbnailForSd(data, row.mimeType, row.sdId, row.id);
    } catch (err) {
      console.error(`[AttachmentBrowser] Thumbnail generation failed for ${row.id}:`, err);
      return null;
    }
    return generator.getThumbnailDataUrl(row.sdId, row.id);
  };
}

/**
 * Export a media-stored (Phase 12) image via a save dialog. The legacy `image:saveAs` only
 * knows the old `images` table, so media images need their own path.
 * @returns the saved path, or null if the dialog was cancelled
 */
function handleExportImage(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, attachmentId: unknown): Promise<string | null> => {
    const { row, filePath } = await resolveMediaImage(ctx, attachmentId);

    const result = await dialog.showSaveDialog({
      title: 'Export Image',
      defaultPath: row.filename,
    });
    if (result.canceled || !result.filePath) return null;

    // eslint-disable-next-line no-restricted-syntax -- user-chosen export destination (plain)
    await fs.writeFile(result.filePath, await getSdFileSystem().readFile(filePath));
    return result.filePath;
  };
}
