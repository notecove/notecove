/**
 * Miscellaneous Handlers
 *
 * IPC handlers for:
 * - Tag operations
 * - Link operations (backlinks, autocomplete)
 * - Mention operations
 * - User operations (current profile)
 * - Storage inspector operations
 * - Tools operations (reindex)
 * - Test-only operations
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { HandlerContext } from './types';
import {
  AppStateKey,
  type BacklinkItem,
  type NoteCache,
  type ProfileMode,
  type HeadingInfo,
  buildFolderPath,
  isValidPageWidth,
  pageWidthStateKey,
} from '@notecove/shared';
import type { SqliteDatabase } from '../../database/database';
import { getSdFileSystem, getSdKeyRegistry } from '../../storage/sd-file-system';
import { createRawAccess } from '../../storage-inspector/raw-access';
import {
  StorageInspectorService,
  type SDContentsResult,
  type FileInfoResult,
  type ParsedFileResult,
  type InspectorFileType,
} from '../../storage-inspector';
import { getSelectedProfileMode } from '../../profile-state';
import { getActiveCliServerMaxMB } from '../../cli-server/cli-server-state';
import type { SimilarNoteResult } from '../../services/semantic-search';

// Re-export AppStateKey for use in the handlers
const AppStateKeys = {
  Username: 'username' as AppStateKey,
  UserHandle: 'userHandle' as AppStateKey,
};

/**
 * User info for @-mentions autocomplete
 */
interface MentionUser {
  profileId: string;
  handle: string;
  name: string;
}

/**
 * Current user profile info for comment authorship
 */
interface CurrentUserProfile {
  profileId: string;
  username: string;
  handle: string;
}

// Module-level instance for storage inspector
let storageInspectorService: StorageInspectorService;

/**
 * Initialize misc services
 */
export function initializeMiscServices(): void {
  storageInspectorService = new StorageInspectorService(
    getSdFileSystem(),
    createRawAccess(getSdKeyRegistry())
  );
}

/**
 * Register all miscellaneous IPC handlers
 */
export function registerMiscHandlers(ctx: HandlerContext): void {
  // Tag operations
  ipcMain.handle('tag:getAll', handleGetAllTags(ctx));
  ipcMain.handle('tag:getForNotes', handleGetTagsForNotes(ctx));

  // Link operations
  ipcMain.handle('link:getBacklinks', handleGetBacklinks(ctx));
  ipcMain.handle('link:getBacklinksEnriched', handleGetBacklinksEnriched(ctx));
  ipcMain.handle('link:getSimilarNotes', handleGetSimilarNotes(ctx));
  ipcMain.handle('link:searchNotesForAutocomplete', handleSearchNotesForAutocomplete(ctx));
  ipcMain.handle('link:searchFoldersForAutocomplete', handleSearchFoldersForAutocomplete(ctx));
  ipcMain.handle('link:getFolderById', handleGetFolderById(ctx));
  ipcMain.handle('link:getHeadingsForNote', handleGetHeadingsForNote(ctx));
  ipcMain.handle('link:debugNoteResolution', handleDebugNoteResolution(ctx));

  // Mention operations
  ipcMain.handle('mention:getUsers', handleGetMentionUsers(ctx));

  // User operations
  ipcMain.handle('user:getCurrentProfile', handleGetCurrentProfile(ctx));
  ipcMain.handle('user:getProfileMode', handleGetProfileMode());

  // Storage inspector operations
  ipcMain.handle('inspector:listSDContents', handleListSDContents(ctx));
  ipcMain.handle('inspector:readFileInfo', handleReadFileInfo(ctx));
  ipcMain.handle('inspector:parseFile', handleParseFile(ctx));

  // Tools operations
  ipcMain.handle('tools:reindexNotes', handleReindexNotes(ctx));
  ipcMain.handle('tools:reindexEmbeddings', handleReindexEmbeddings(ctx));
  ipcMain.handle('tools:embeddingStats', handleEmbeddingStats(ctx));

  // Theme operations (for cross-window sync)
  ipcMain.handle('theme:set', handleSetTheme(ctx));

  // Font operations (for cross-window sync)
  ipcMain.handle('font:set', handleSetFont(ctx));

  // Page width (wide page mode) operations
  ipcMain.handle('pageWidth:setItem', handleSetItemPageWidth(ctx));
  ipcMain.handle('pageWidth:setDefault', handleSetDefaultPageWidth(ctx));

  // File size settings
  ipcMain.handle('settings:getFileSizes', handleGetFileSizes(ctx));
  ipcMain.handle('settings:setFileSizes', handleSetFileSizes(ctx));
  ipcMain.handle('settings:getCliServerMaxMB', handleGetCliServerMaxMB());

  // Test-only operations (only available in NODE_ENV=test)
  if (process.env['NODE_ENV'] === 'test') {
    ipcMain.handle('test:setNoteTimestamp', handleSetNoteTimestamp(ctx));
    ipcMain.handle('test:getAllTags', handleTestGetAllTags(ctx));
    ipcMain.handle('test:getTagsForNote', handleTestGetTagsForNote(ctx));
    ipcMain.handle('test:getNoteById', handleTestGetNoteById(ctx));
    ipcMain.handle('internal:loadTaskCRDT', handleLoadTaskCRDT(ctx));
  }
}

/**
 * Unregister all miscellaneous IPC handlers
 */
export function unregisterMiscHandlers(): void {
  ipcMain.removeHandler('tag:getAll');
  ipcMain.removeHandler('tag:getForNotes');

  ipcMain.removeHandler('link:getBacklinks');
  ipcMain.removeHandler('link:getBacklinksEnriched');
  ipcMain.removeHandler('link:getSimilarNotes');
  ipcMain.removeHandler('link:searchNotesForAutocomplete');
  ipcMain.removeHandler('link:searchFoldersForAutocomplete');
  ipcMain.removeHandler('link:getFolderById');
  ipcMain.removeHandler('link:getHeadingsForNote');
  ipcMain.removeHandler('link:debugNoteResolution');

  ipcMain.removeHandler('mention:getUsers');

  ipcMain.removeHandler('user:getCurrentProfile');
  ipcMain.removeHandler('user:getProfileMode');

  ipcMain.removeHandler('inspector:listSDContents');
  ipcMain.removeHandler('inspector:readFileInfo');
  ipcMain.removeHandler('inspector:parseFile');

  ipcMain.removeHandler('tools:reindexNotes');
  ipcMain.removeHandler('tools:reindexEmbeddings');
  ipcMain.removeHandler('tools:embeddingStats');

  ipcMain.removeHandler('theme:set');
  ipcMain.removeHandler('font:set');

  ipcMain.removeHandler('pageWidth:setItem');
  ipcMain.removeHandler('pageWidth:setDefault');

  ipcMain.removeHandler('settings:getFileSizes');
  ipcMain.removeHandler('settings:setFileSizes');
  ipcMain.removeHandler('settings:getCliServerMaxMB');

  // Test handlers (always try to remove, safe if not registered)
  ipcMain.removeHandler('test:setNoteTimestamp');
  ipcMain.removeHandler('test:getAllTags');
  ipcMain.removeHandler('test:getTagsForNote');
  ipcMain.removeHandler('test:getNoteById');
}

// =============================================================================
// Tag Handler Factories
// =============================================================================

function handleGetAllTags(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent
  ): Promise<{ id: string; name: string; count: number }[]> => {
    return await ctx.database.getAllTags();
  };
}

function handleGetTagsForNotes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteIds: string[]
  ): Promise<Record<string, { id: string; name: string }[]>> => {
    return await ctx.database.getTagsForNotes(noteIds);
  };
}

// =============================================================================
// Link Handler Factories
// =============================================================================

function handleGetBacklinks(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<NoteCache[]> => {
    return await ctx.database.getBacklinks(noteId);
  };
}

function handleGetBacklinksEnriched(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<BacklinkItem[]> => {
    return await ctx.database.getBacklinksEnriched(noteId);
  };
}

function handleGetSimilarNotes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    limit = 10
  ): Promise<SimilarNoteResult[]> => {
    if (!ctx.semanticSearchService) return [];
    const enabled = await ctx.database.getState(AppStateKey.SemanticSearchEnabled);
    if (enabled === 'false') return [];
    return ctx.semanticSearchService.findSimilarNotes(noteId, limit);
  };
}

function handleSearchFoldersForAutocomplete(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    query: string
  ): Promise<{ id: string; name: string; path: string; sdId: string; sdName: string }[]> => {
    const { database } = ctx;

    const sds = await database.getAllStorageDirs();
    const results: { id: string; name: string; path: string; sdId: string; sdName: string }[] = [];

    for (const sd of sds) {
      const folders = await database.getVisibleFoldersBySd(sd.id);
      const lowerQuery = query.trim().toLowerCase();

      const matchingFolders = lowerQuery
        ? folders.filter((f) => f.name.toLowerCase().includes(lowerQuery))
        : folders;

      for (const folder of matchingFolders) {
        const folderPath = buildFolderPath(folder.id, folders);
        results.push({
          id: folder.id,
          name: folder.name,
          path: `${sd.name} / ${folderPath}`,
          sdId: sd.id,
          sdName: sd.name,
        });
      }
    }

    return results.slice(0, 50);
  };
}

function handleGetFolderById(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    folderId: string
  ): Promise<{ id: string; name: string; path: string; sdId: string; sdName: string } | null> => {
    const { database } = ctx;

    const folder = await database.getFolder(folderId);
    if (!folder) return null;

    const sd = await database.getStorageDir(folder.sdId);
    const folders = await database.getVisibleFoldersBySd(folder.sdId);
    const folderPath = buildFolderPath(folder.id, folders);

    return {
      id: folder.id,
      name: folder.name,
      path: sd ? `${sd.name} / ${folderPath}` : folderPath,
      sdId: folder.sdId,
      sdName: sd?.name ?? '',
    };
  };
}

function handleSearchNotesForAutocomplete(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    query: string
  ): Promise<
    {
      id: string;
      title: string;
      sdId: string;
      folderId: string | null;
      folderPath: string;
      created: number;
      modified: number;
    }[]
  > => {
    const { database } = ctx;

    // For autocomplete, we want simple prefix matching on titles
    const allNotes = await database.getActiveNotes();

    let notes: NoteCache[];
    if (query.trim() === '') {
      // Empty query: return all notes
      notes = allNotes;
    } else {
      // Filter notes by title prefix (case-insensitive)
      const lowerQuery = query.toLowerCase();
      notes = allNotes.filter((note) => note.title.toLowerCase().includes(lowerQuery));
    }

    // Remove deleted notes and deduplicate
    const combinedMap = new Map<string, NoteCache>();
    notes.forEach((note) => {
      if (!note.deleted) {
        combinedMap.set(note.id, note);
      }
    });

    const results = Array.from(combinedMap.values());

    // Get folder paths for each note
    const resultsWithPaths = await Promise.all(
      results.map(async (note) => {
        let folderPath = '';
        if (note.folderId) {
          try {
            const folder = await database.getFolder(note.folderId);
            if (folder) {
              // For now, just use the folder name
              folderPath = folder.name;
            }
          } catch (err) {
            ctx.logger.error(
              `Failed to get folder path for note ${note.id}`,
              err instanceof Error ? err : undefined
            );
          }
        }

        return {
          id: note.id,
          title: note.title,
          sdId: note.sdId,
          folderId: note.folderId,
          folderPath,
          created: note.created,
          modified: note.modified,
        };
      })
    );

    // Sort by modified date (most recent first)
    return resultsWithPaths.sort((a, b) => b.modified - a.modified).slice(0, 50);
  };
}

function handleGetHeadingsForNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<HeadingInfo[]> => {
    const { database } = ctx;

    return database.getHeadingsForNote(noteId);
  };
}

interface NoteResolutionDebugInfo {
  noteId: string;
  existsInDatabase: boolean;
  noteData: {
    id: string;
    title: string;
    deleted: boolean;
    sdId: string;
    created: number;
    modified: number;
  } | null;
  isTask: boolean;
  taskData: unknown;
  foundInGetActiveNotes: boolean;
  foundInSearchNotesForAutocomplete: boolean;
  allActiveNotesCount: number;
  searchResults: Array<{ id: string; title: string }>;
}

function handleDebugNoteResolution(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<NoteResolutionDebugInfo> => {
    const { database } = ctx;

    // 1. Check if note exists in database
    const noteData = await database.getNote(noteId);

    // 2. Check if note is a task
    const taskData = await database
      .getAdapter()
      .get('SELECT * FROM tasks WHERE note_id = ?', [noteId]);

    // 3. Get all active notes
    const activeNotes = await database.getActiveNotes();
    const foundInGetActiveNotes = activeNotes.some((n) => n.id === noteId);

    // 4. Try searchNotesForAutocomplete with the note ID
    const searchResults = await database.searchNotes(noteId);
    const foundInSearchNotesForAutocomplete = searchResults.some((n) => n.noteId === noteId);

    return {
      noteId,
      existsInDatabase: noteData !== null,
      noteData: noteData
        ? {
            id: noteData.id,
            title: noteData.title,
            deleted: noteData.deleted,
            sdId: noteData.sdId,
            created: noteData.created,
            modified: noteData.modified,
          }
        : null,
      isTask: taskData !== undefined,
      taskData,
      foundInGetActiveNotes,
      foundInSearchNotesForAutocomplete,
      allActiveNotesCount: activeNotes.length,
      searchResults: searchResults.slice(0, 5).map((n) => ({ id: n.noteId, title: n.title })),
    };
  };
}

// =============================================================================
// Mention Handler Factories
// =============================================================================

function handleGetMentionUsers(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<MentionUser[]> => {
    const { database, profileId } = ctx;
    const users: MentionUser[] = [];
    const seenProfileIds = new Set<string>();

    // Current user
    const currentProfileId = profileId;
    const currentName = (await database.getState(AppStateKeys.Username)) ?? '';
    const currentHandle = (await database.getState(AppStateKeys.UserHandle)) ?? '';

    if (currentHandle) {
      users.push({
        profileId: currentProfileId,
        handle: currentHandle,
        name: currentName,
      });
      seenProfileIds.add(currentProfileId);
    }

    // Users from profile presence cache in all SDs
    try {
      const sds = await database.getAllStorageDirs();
      for (const sd of sds) {
        const presences = await database.getProfilePresenceCacheBySd(sd.id);
        for (const presence of presences) {
          // Skip current user and duplicates
          if (seenProfileIds.has(presence.profileId)) continue;
          if (!presence.user) continue;

          users.push({
            profileId: presence.profileId,
            handle: presence.user,
            name: presence.username ?? presence.user, // Fall back to handle if no name
          });
          seenProfileIds.add(presence.profileId);
        }
      }
    } catch (error) {
      ctx.logger.error(
        '[IPC] Failed to get profile presences for mentions',
        error instanceof Error ? error : undefined
      );
      // Return what we have (at least current user)
    }

    return users;
  };
}

// =============================================================================
// User Handler Factories
// =============================================================================

function handleGetCurrentProfile(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<CurrentUserProfile> => {
    const { database, profileId } = ctx;

    // Get username and handle from app state
    const username = (await database.getState(AppStateKeys.Username)) ?? '';
    const handle = (await database.getState(AppStateKeys.UserHandle)) ?? '';

    return {
      profileId,
      username,
      handle,
    };
  };
}

function handleGetProfileMode() {
  return (_event: IpcMainInvokeEvent): ProfileMode => {
    return getSelectedProfileMode();
  };
}

// =============================================================================
// Storage Inspector Handler Factories
// =============================================================================

function handleListSDContents(_ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdPath: string): Promise<SDContentsResult> => {
    return storageInspectorService.listSDContents(sdPath);
  };
}

function handleReadFileInfo(_ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdPath: string,
    relativePath: string
  ): Promise<FileInfoResult> => {
    return storageInspectorService.readFileInfo(sdPath, relativePath);
  };
}

function handleParseFile(_ctx: HandlerContext) {
  return (
    _event: IpcMainInvokeEvent,
    data: Uint8Array,
    type: InspectorFileType
  ): ParsedFileResult => {
    return storageInspectorService.parseFile(data, type);
  };
}

// =============================================================================
// Tools Handler Factories
// =============================================================================

function handleReindexNotes(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<{ success: boolean; error?: string }> => {
    const { database, broadcastToAll } = ctx;

    try {
      await database.reindexNotes((current, total) => {
        broadcastToAll('tools:reindex-progress', { current, total });
      });
      broadcastToAll('tools:reindex-complete');
      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      broadcastToAll('tools:reindex-error', { error: message });
      return { success: false, error: message };
    }
  };
}

function handleReindexEmbeddings(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent
  ): Promise<{
    success: boolean;
    indexed: number;
    errors: number;
    total: number;
    withContent: number;
    error?: string;
  }> => {
    const { database, embeddingIndexer, broadcastToAll } = ctx;

    if (!embeddingIndexer) {
      return {
        success: false,
        indexed: 0,
        errors: 0,
        total: 0,
        withContent: 0,
        error: 'Embedding indexer not available',
      };
    }

    try {
      const enabled = await database.getState(AppStateKey.SemanticSearchEnabled);
      if (enabled === 'false') {
        return {
          success: false,
          indexed: 0,
          errors: 0,
          total: 0,
          withContent: 0,
          error: 'Semantic search is not enabled',
        };
      }

      // Query ALL content rows (notes + task descriptions) — getNotesBySd/getActiveNotes
      // exclude tasks via `tasks.note_id IS NULL`, which is wrong here: task descriptions
      // live in the notes table and must be embedded too.
      const adapter = (database as SqliteDatabase).getAdapter();
      const allRows = await adapter.all<{
        id: string;
        sd_id: string;
        content_text: string | null;
      }>(`SELECT id, sd_id, content_text FROM notes WHERE deleted = 0`);

      const total = allRows.length;
      const withContent = allRows.filter((r) => r.content_text && r.content_text.trim()).length;
      let indexed = 0;
      let errorCount = 0;
      let firstError: string | undefined;

      ctx.logger.info(
        `[Embedding] Starting bulk reindex: ${total} items, ${withContent} with content`
      );

      for (const row of allRows) {
        if (!row.content_text?.trim()) {
          // No content to embed — skip without counting as indexed or error
          continue;
        }
        try {
          await embeddingIndexer.indexNote(row.id, row.sd_id, row.content_text);
          indexed++;
          broadcastToAll('tools:embedding-progress', { current: indexed, total: withContent });
        } catch (err) {
          errorCount++;
          let msg: string;
          if (err instanceof Error) {
            msg = err.message || err.constructor.name || 'unknown error';
          } else if (err !== null && err !== undefined) {
            msg = typeof err === 'string' ? err : typeof err;
          } else {
            msg = 'null/undefined thrown';
          }
          ctx.logger.error(`[Embedding] Failed to index ${row.id}: ${msg}`);
          if (firstError === undefined) firstError = msg;
        }
      }

      ctx.logger.info(`[Embedding] Bulk reindex done: ${indexed} indexed, ${errorCount} errors`);
      broadcastToAll('tools:embedding-complete', { indexed });

      if (firstError !== undefined) {
        return {
          success: false,
          indexed,
          errors: errorCount,
          total,
          withContent,
          error: `Model error on ${errorCount} note(s): ${firstError}`,
        };
      }
      return { success: true, indexed, errors: 0, total, withContent };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message || error.constructor.name || 'unknown outer error'
          : String(error);
      return { success: false, indexed: 0, errors: 0, total: 0, withContent: 0, error: message };
    }
  };
}

function handleEmbeddingStats(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent
  ): Promise<{ embeddedNoteCount: number; totalSectionCount: number; modelVersion: string }> => {
    if (!ctx.embeddingIndexer) {
      return { embeddedNoteCount: 0, totalSectionCount: 0, modelVersion: 'N/A' };
    }
    return ctx.embeddingIndexer.getEmbeddingStats();
  };
}

// =============================================================================
// Theme Handler Factories
// =============================================================================

type ThemePresetId = 'light' | 'vs-code-dark' | 'github-dark' | 'warm-dark' | 'high-contrast';
const VALID_PRESET_IDS: readonly ThemePresetId[] = [
  'light',
  'vs-code-dark',
  'github-dark',
  'warm-dark',
  'high-contrast',
];

/**
 * Set theme preset and broadcast to all windows.
 * Used by Settings dialog to ensure all windows update theme together.
 */
function handleSetTheme(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, presetId: ThemePresetId): Promise<void> => {
    const { database, broadcastToAll, onThemeChanged } = ctx;

    if (!VALID_PRESET_IDS.includes(presetId)) {
      throw new Error(`Invalid theme preset: ${String(presetId)}`);
    }

    // Save to database
    await database.setState(AppStateKey.ThemePreset, presetId);

    // Broadcast to all windows (including hidden pool windows via BrowserWindow.getAllWindows())
    broadcastToAll('theme:changed', presetId);

    // Notify main process so it can update cachedWindowBackgroundColor and pool windows
    onThemeChanged?.(presetId);
  };
}

/**
 * Set body font family and broadcast to all windows.
 * Used by Settings dialog to ensure all windows update font together.
 */
function handleSetFont(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    fontFamily: 'system' | 'helvetica' | 'verdana' | 'georgia' | 'times' | 'palatino' | 'monospace'
  ): Promise<void> => {
    const { database, broadcastToAll } = ctx;

    // Save to database
    await database.setState(AppStateKey.BodyFontFamily, fontFamily);

    // Broadcast to all windows
    broadcastToAll('font:changed', fontFamily);
  };
}

/**
 * Set the page width (wide page mode) for one note/task and broadcast to all windows.
 * Local-only: stored in app_state, not synced.
 */
function handleSetItemPageWidth(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, itemId: string, width: unknown): Promise<void> => {
    if (!isValidPageWidth(width)) {
      throw new Error(`Invalid page width: ${String(width)}`);
    }
    await ctx.database.setState(pageWidthStateKey(itemId), width);
    ctx.broadcastToAll('pageWidth:changed', { itemId, width });
  };
}

/**
 * Set the default page width (for items without a per-item choice) and broadcast.
 */
function handleSetDefaultPageWidth(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, width: unknown): Promise<void> => {
    if (!isValidPageWidth(width)) {
      throw new Error(`Invalid page width: ${String(width)}`);
    }
    await ctx.database.setState(AppStateKey.PageWidthDefault, width);
    ctx.broadcastToAll('pageWidth:changed', { itemId: null, width });
  };
}

// =============================================================================
// Test-Only Handler Factories
// =============================================================================

function handleSetNoteTimestamp(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    field: 'created' | 'modified' | 'deleted_at',
    timestamp: number
  ): Promise<void> => {
    const { database, crdtManager } = ctx;

    // Update in database
    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    if (field === 'created') {
      await database.upsertNote({ ...note, created: timestamp });
    } else if (field === 'modified') {
      // Update database
      await database.upsertNote({ ...note, modified: timestamp });
      // Also update CRDT metadata so it persists through app restarts
      // (CRDT sync on startup would otherwise overwrite the DB entry with the CRDT-stored timestamp)
      const noteDoc = crdtManager.getNoteDoc(noteId);
      if (noteDoc) {
        noteDoc.updateMetadata({ modified: timestamp });
        // Mark dirty so flushSnapshots() actually persists this change.
        // updateMetadata() bypasses the normal IPC edit path that increments editCount.
        crdtManager.markDirty(noteId);
        await crdtManager.flushSnapshots();
      } else {
        // Note not loaded in memory — load it, update, and flush
        const sdId = note.sdId;
        await crdtManager.loadNote(noteId, sdId);
        const loadedDoc = crdtManager.getNoteDoc(noteId);
        if (loadedDoc) {
          loadedDoc.updateMetadata({ modified: timestamp });
          crdtManager.markDirty(noteId);
          await crdtManager.flushSnapshots();
        }
      }
    } else {
      // For deleted_at, we need to update the CRDT metadata
      const noteDoc = crdtManager.getNoteDoc(noteId);
      if (noteDoc) {
        // Set deleted flag and update modified time
        noteDoc.markDeleted();
        await database.upsertNote({ ...note, deleted: true, modified: timestamp });
      }
    }
  };
}

function handleTestGetAllTags(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent
  ): Promise<{ id: string; name: string; count: number }[]> => {
    return await ctx.database.getAllTags();
  };
}

function handleTestGetTagsForNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): Promise<{ id: string; name: string }[]> => {
    return await ctx.database.getTagsForNote(noteId);
  };
}

function handleTestGetNoteById(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<NoteCache | null> => {
    return await ctx.database.getNote(noteId);
  };
}

/**
 * Load a task's CRDT into memory (for testing multi-instance sync with loaded tasks)
 *
 * This simulates having the task detail panel open, which keeps the task CRDT loaded.
 * Used in E2E tests to reproduce the bug where updates to loaded tasks contain stale data.
 */
function handleLoadTaskCRDT(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, taskId: string): Promise<void> => {
    const { crdtManager, database } = ctx;

    // Get task to find its SD
    // Cast to SqliteDatabase to access desktop-specific task repository
    const taskRepo = (database as SqliteDatabase).getTaskRepository();
    const task = await taskRepo.getTask(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    console.log(
      `[Test] Loading CRDT for task ${taskId.substring(0, 8)}... (SD: ${task.sdId.substring(0, 8)}...)`
    );

    // Load the task CRDT (pass isTask=true)
    await crdtManager.loadNote(taskId, task.sdId, true);

    console.log(`[Test] Task CRDT loaded for ${taskId.substring(0, 8)}...`);
  };
}

// =============================================================================
// File Size Settings Handler Factories
// =============================================================================

function handleGetFileSizes(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent): Promise<{ warnMB: number; maxMB: number }> => {
    return await ctx.configManager.getFileSizeSettings();
  };
}

function handleSetFileSizes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    settings: { warnMB?: number; maxMB?: number }
  ): Promise<void> => {
    await ctx.configManager.setFileSizeSettings(settings);
  };
}

/**
 * Returns the maxMB the running CLI server's request body limit was sized for
 * (fixed at startup), or null if the server isn't running. The settings UI uses
 * this to warn that a restart is needed when the max attachment size is raised
 * above the value the CLI server can currently accept.
 */
function handleGetCliServerMaxMB() {
  return (_event: IpcMainInvokeEvent): number | null => {
    return getActiveCliServerMaxMB();
  };
}
