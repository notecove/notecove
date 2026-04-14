/**
 * Note Query Handlers
 *
 * IPC handlers for note query operations:
 * getMetadata, list, search, counts, createSnapshot, getInfo, reloadFromCRDTLogs
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { HandlerContext } from './types';
import type { NoteMetadata } from '../types';
import type { NoteCache, Database, UnifiedSearchResult } from '@notecove/shared';
import { getShardedPath, AppStateKey } from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import { fuseResults } from '../../services/rrf-scoring';

/**
 * Register all note query IPC handlers
 */
export function registerNoteQueryHandlers(ctx: HandlerContext): void {
  ipcMain.handle('note:getMetadata', handleGetMetadata(ctx));
  ipcMain.handle('note:list', handleListNotes(ctx));
  ipcMain.handle('note:search', handleSearchNotes(ctx));
  ipcMain.handle('note:searchUnified', handleSearchUnified(ctx));
  ipcMain.handle('note:getRecentlyModified', handleGetRecentlyModified(ctx));
  ipcMain.handle('note:getCountForFolder', handleGetNoteCountForFolder(ctx));
  ipcMain.handle('note:getAllNotesCount', handleGetAllNotesCount(ctx));
  ipcMain.handle('note:getDeletedNoteCount', handleGetDeletedNoteCount(ctx));
  ipcMain.handle('note:createSnapshot', handleCreateSnapshot(ctx));
  ipcMain.handle('note:getInfo', handleGetNoteInfo(ctx));
  ipcMain.handle('note:reloadFromCRDTLogs', handleReloadFromCRDTLogs(ctx));
  ipcMain.handle('note:getSyncEvents', handleGetSyncEvents(ctx));
  ipcMain.handle('note:getFolderWordCount', handleGetFolderWordCount(ctx));
  ipcMain.handle('note:getTotalWordCount', handleGetTotalWordCount(ctx));
  ipcMain.handle('note:findByIdPrefix', handleFindNoteByIdPrefix(ctx));
}

/**
 * Unregister all note query IPC handlers
 */
export function unregisterNoteQueryHandlers(): void {
  ipcMain.removeHandler('note:getMetadata');
  ipcMain.removeHandler('note:list');
  ipcMain.removeHandler('note:search');
  ipcMain.removeHandler('note:searchUnified');
  ipcMain.removeHandler('note:getRecentlyModified');
  ipcMain.removeHandler('note:getCountForFolder');
  ipcMain.removeHandler('note:getAllNotesCount');
  ipcMain.removeHandler('note:getDeletedNoteCount');
  ipcMain.removeHandler('note:createSnapshot');
  ipcMain.removeHandler('note:getInfo');
  ipcMain.removeHandler('note:reloadFromCRDTLogs');
  ipcMain.removeHandler('note:getSyncEvents');
  ipcMain.removeHandler('note:getFolderWordCount');
  ipcMain.removeHandler('note:getTotalWordCount');
  ipcMain.removeHandler('note:findByIdPrefix');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleGetMetadata(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<NoteMetadata> => {
    const { database } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    // ADR data-flow: read from DB only — never load CRDT for a metadata query
    return {
      noteId,
      sdId: note.sdId,
      title: note.title,
      folderId: note.folderId ?? '',
      createdAt: note.created,
      modifiedAt: note.modified,
      deleted: note.deleted,
      pinned: note.pinned,
    };
  };
}

function handleListNotes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    folderId?: string | null,
    tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
  ): Promise<NoteCache[]> => {
    const { database } = ctx;

    console.log('[IPC] note:list called with:', { sdId, folderId, tagFilter });

    let notes: NoteCache[];

    if (folderId && (folderId === 'all-notes' || folderId.startsWith('all-notes:'))) {
      notes = await database.getNotesBySd(sdId, tagFilter);
    } else if (
      folderId &&
      (folderId === 'recently-deleted' || folderId.startsWith('recently-deleted:'))
    ) {
      notes = await database.getDeletedNotes(sdId, tagFilter);
    } else if (folderId !== undefined) {
      notes = await database.getNotesByFolder(folderId, tagFilter, sdId);
    } else {
      notes = await database.getNotesBySd(sdId, tagFilter);
    }

    console.log('[IPC] note:list returning', notes.length, 'notes for sdId:', sdId);
    return notes;
  };
}

function handleSearchNotes(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    query: string,
    limit?: number
  ): Promise<import('@notecove/shared').SearchResult[]> => {
    return await ctx.database.searchNotes(query, limit);
  };
}

function handleSearchUnified(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    query: string,
    limit?: number,
    tagFilter?: { includeTagIds?: string[]; excludeTagIds?: string[] }
  ): Promise<UnifiedSearchResult[]> => {
    const effectiveLimit = limit ?? 50;

    // Check if semantic search is available and enabled
    const semanticService = ctx.semanticSearchService;
    if (!semanticService) {
      return await ctx.database.searchUnified(query, effectiveLimit, tagFilter);
    }

    const enabled = await ctx.database.getState(AppStateKey.SemanticSearchEnabled);
    if (enabled !== 'true') {
      return await ctx.database.searchUnified(query, effectiveLimit, tagFilter);
    }

    // Run FTS and semantic search in parallel
    const fetchLimit = effectiveLimit * 2;
    const [ftsResults, semanticResults] = await Promise.all([
      ctx.database.searchUnified(query, fetchLimit, tagFilter),
      semanticService.searchSemantic(query, fetchLimit),
    ]);

    if (semanticResults.length === 0) {
      return ftsResults.slice(0, effectiveLimit);
    }

    // Build ranked lists for RRF (1-indexed ranks based on position)
    const ftsRanked = ftsResults.map((r, i) => ({
      id: r.type === 'task' ? r.noteId : r.noteId,
      rank: i + 1,
    }));
    const semRanked = semanticResults.map((r, i) => ({ id: r.noteId, rank: i + 1 }));

    const fused = fuseResults(ftsRanked, semRanked, effectiveLimit);

    // Map fused IDs back to UnifiedSearchResult objects
    const resultById = new Map<string, UnifiedSearchResult>();
    for (const r of ftsResults) {
      resultById.set(r.noteId, r);
    }

    // For semantic-only results, construct a basic UnifiedSearchResult
    for (const sr of semanticResults) {
      if (!resultById.has(sr.noteId)) {
        resultById.set(sr.noteId, {
          type: 'note',
          noteId: sr.noteId,
          title: sr.title,
          snippet: sr.heading ? `§ ${sr.heading}` : '',
          rank: sr.distance,
          folderId: sr.folderId,
          created: sr.created,
          modified: sr.modified,
          sdId: sr.sdId,
        });
      }
    }

    return fused
      .map((f) => resultById.get(f.id))
      .filter((r): r is UnifiedSearchResult => r !== undefined);
  };
}

function handleGetRecentlyModified(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    limit?: number
  ): Promise<import('@notecove/shared').UnifiedSearchResult[]> => {
    return await ctx.database.getRecentlyModified(limit);
  };
}

function handleGetNoteCountForFolder(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    folderId: string | null
  ): Promise<number> => {
    return await ctx.database.getNoteCountForFolder(sdId, folderId);
  };
}

function handleGetAllNotesCount(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<number> => {
    return await ctx.database.getAllNotesCount(sdId);
  };
}

function handleGetDeletedNoteCount(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<number> => {
    return await ctx.database.getDeletedNoteCount(sdId);
  };
}

function handleCreateSnapshot(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): Promise<{ success: boolean; filename?: string; error?: string }> => {
    const { crdtManager, storageManager } = ctx;

    try {
      const noteDoc = crdtManager.getNoteDoc(noteId);
      if (!noteDoc) {
        throw new Error(`Note ${noteId} not loaded`);
      }

      const metadata = noteDoc.getMetadata();
      const sdId = metadata.sdId;

      const doc = crdtManager.getDocument(noteId);
      if (!doc) {
        throw new Error(`Note ${noteId} document not found`);
      }

      const encodedState = Y.encodeStateAsUpdate(doc);
      await storageManager.saveNoteSnapshot(sdId, noteId, encodedState);

      console.log(`[IPC] Manual snapshot created for note ${noteId}`);
      return { success: true, filename: 'db-snapshot' };
    } catch (error) {
      ctx.logger.error(
        `[IPC] Failed to create snapshot for note ${noteId}`,
        error instanceof Error ? error : undefined
      );
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  };
}

function handleGetNoteInfo(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): Promise<{
    id: string;
    title: string;
    sdId: string;
    sdName: string;
    sdPath: string;
    folderId: string | null;
    folderName: string | null;
    folderPath: string | null;
    fullFolderPath: string;
    created: number;
    modified: number;
    tags: string[];
    characterCount: number;
    wordCount: number;
    paragraphCount: number;
    vectorClock: Record<string, { sequence: number; offset: number; file: string }>;
    documentHash: string;
    crdtUpdateCount: number;
    noteDirPath: string;
    totalFileSize: number;
    snapshotCount: number;
    deleted: boolean;
    pinned: boolean;
    contentPreview: string;
  } | null> => {
    const { crdtManager, database, storageManager } = ctx;

    // Try to get as a task first (tasks have priority over notes to handle any overlap in IDs)
    const taskRepo = (database as SqliteDatabase).getTaskRepository();
    const task = await taskRepo.getTask(noteId);
    let noteData;
    let itemBaseDir: 'notes' | 'tasks';

    if (task) {
      console.log(`[NoteInfo] Found as task: ${noteId}`);
      // Convert task to note-like object for processing
      noteData = {
        id: task.id,
        title: task.title,
        sdId: task.sdId,
        folderId: task.folderId,
        created: task.created,
        modified: task.modified,
        deleted: task.deleted,
        pinned: task.pinned,
        contentPreview: task.contentPreview,
        contentText: '', // Tasks don't store full content text in cache
      };
      itemBaseDir = 'tasks';
    } else {
      // Try as a note
      console.log(`[NoteInfo] Not found as task, checking as note: ${noteId}`);
      noteData = await database.getNote(noteId);
      if (!noteData) {
        console.log(`[NoteInfo] Not found as note either: ${noteId}`);
        return null;
      }
      console.log(`[NoteInfo] Found as note: ${noteId}`);
      itemBaseDir = 'notes';
    }

    console.log(`[NoteInfo] itemBaseDir set to: ${itemBaseDir}`);

    // At this point noteData is guaranteed to be non-null
    const note = noteData;
    const sd = await database.getStorageDir(note.sdId);
    if (!sd) {
      return null;
    }

    let folderName: string | null = null;
    let folderPath: string | null = null;
    if (note.folderId) {
      const folder = await database.getFolder(note.folderId);
      if (folder) {
        folderName = folder.name;
        const pathParts: string[] = [folder.name];
        let currentFolder = folder;
        while (currentFolder.parentId) {
          const parentFolder = await database.getFolder(currentFolder.parentId);
          if (!parentFolder) break;
          pathParts.unshift(parentFolder.name);
          currentFolder = parentFolder;
        }
        folderPath = pathParts.join(' / ');
      }
    }

    const tagRecords = await database.getTagsForNote(noteId);
    const tags = tagRecords.map((t) => t.name);

    const doc = crdtManager.getDocument(noteId);

    const extractTextFromContent = (content: Y.XmlFragment): string => {
      let text = '';
      content.forEach((item) => {
        if (item instanceof Y.XmlText) {
          text += String(item.toString()) + '\n';
        } else if (item instanceof Y.XmlElement) {
          const extractText = (el: Y.XmlElement | Y.XmlText): string => {
            if (el instanceof Y.XmlText) {
              return String(el.toString());
            }
            let innerText = '';
            el.forEach((child: unknown) => {
              const childElement = child as Y.XmlElement | Y.XmlText;
              innerText += extractText(childElement);
            });
            return innerText;
          };
          text += extractText(item) + '\n';
        }
      });
      return text;
    };

    const countParagraphs = (content: Y.XmlFragment): number => {
      let count = 0;
      content.forEach((item) => {
        if (item instanceof Y.XmlText) {
          if (String(item.toString()).trim()) {
            count++;
          }
        } else if (item instanceof Y.XmlElement) {
          const extractText = (el: Y.XmlElement | Y.XmlText): string => {
            if (el instanceof Y.XmlText) {
              return String(el.toString());
            }
            let text = '';
            el.forEach((child: unknown) => {
              const childElement = child as Y.XmlElement | Y.XmlText;
              text += extractText(childElement);
            });
            return text;
          };
          if (extractText(item).trim()) {
            count++;
          }
        }
      });
      return count;
    };

    let contentText = '';
    let paragraphCount = 0;
    let characterCount = 0;
    let wordCount = 0;
    let vectorClock: Record<string, { sequence: number; offset: number; file: string }> = {};
    let documentHash = '';

    if (doc) {
      console.log(`[NoteInfo] Note ${noteId} is loaded in memory`);
      const content = doc.getXmlFragment('content');
      contentText = extractTextFromContent(content);
      paragraphCount = countParagraphs(content);
      characterCount = contentText.length;
      wordCount = contentText
        .trim()
        .split(/\s+/)
        .filter((word) => word.length > 0).length;

      // Get vector clock from in-memory document snapshot (not storageManager's map)
      // The storageManager map only tracks local writes, but the snapshot has the full clock
      vectorClock = crdtManager.getVectorClock(noteId) ?? {};
      console.log(`[NoteInfo] Vector clock from snapshot:`, JSON.stringify(vectorClock));

      documentHash = crypto
        .createHash('sha256')
        .update(Y.encodeStateAsUpdate(doc))
        .digest('hex')
        .substring(0, 16);
    } else {
      console.log(`[NoteInfo] Note ${noteId} NOT in memory, checking DB cache`);
      const syncState = await database.getNoteSyncState(noteId, note.sdId);

      if (syncState) {
        console.log(`[NoteInfo] Found DB sync state, vectorClock from DB:`, syncState.vectorClock);
        try {
          vectorClock = JSON.parse(syncState.vectorClock) as Record<
            string,
            { sequence: number; offset: number; file: string }
          >;
        } catch {
          vectorClock = {};
        }

        if (syncState.documentState.length > 0) {
          try {
            const tempDoc = new Y.Doc();
            Y.applyUpdate(tempDoc, syncState.documentState);
            const content = tempDoc.getXmlFragment('content');
            contentText = extractTextFromContent(content);
            paragraphCount = countParagraphs(content);
            characterCount = contentText.length;
            wordCount = contentText
              .trim()
              .split(/\s+/)
              .filter((word) => word.length > 0).length;

            documentHash = crypto
              .createHash('sha256')
              .update(syncState.documentState)
              .digest('hex')
              .substring(0, 16);
          } catch (err) {
            ctx.logger.error(
              '[NoteInfo] Failed to parse document state from sync cache',
              err instanceof Error ? err : undefined
            );
          }
        }
      } else {
        console.log(`[NoteInfo] No DB cache for note ${noteId}, loading from disk`);
        try {
          const loadResult =
            itemBaseDir === 'tasks'
              ? await storageManager.loadTask(note.sdId, noteId)
              : await storageManager.loadNote(note.sdId, noteId);
          vectorClock = loadResult.vectorClock;
          console.log(`[NoteInfo] Loaded from disk, vectorClock:`, JSON.stringify(vectorClock));

          const content = loadResult.doc.getXmlFragment('content');
          contentText = extractTextFromContent(content);
          paragraphCount = countParagraphs(content);
          characterCount = contentText.length;
          wordCount = contentText
            .trim()
            .split(/\s+/)
            .filter((word) => word.length > 0).length;

          documentHash = crypto
            .createHash('sha256')
            .update(Y.encodeStateAsUpdate(loadResult.doc))
            .digest('hex')
            .substring(0, 16);

          loadResult.doc.destroy();
        } catch (err) {
          ctx.logger.error(
            `[NoteInfo] Failed to load note ${noteId} from disk`,
            err instanceof Error ? err : undefined
          );
          // Leave vectorClock as empty - the load failed so we have no reliable source
        }
      }
    }

    // Use sharded path structure: {SD}/{notes|tasks}/{first}/{second}/{id}/
    const shardedRelativePath = getShardedPath(itemBaseDir, noteId);
    // Remove trailing slash for joining with subdirectories
    const noteDir = path.join(sd.path, shardedRelativePath.slice(0, -1));
    const noteDirPath = noteDir;
    const logsDir = path.join(noteDir, 'logs');
    const snapshotsDir = path.join(noteDir, 'snapshots');

    let logs: string[] = [];
    let snapshots: string[] = [];

    try {
      logs = await fs.readdir(logsDir);
      logs = logs.filter((f) => f.endsWith('.crdtlog'));
    } catch {
      // Directory may not exist
    }

    try {
      snapshots = await fs.readdir(snapshotsDir);
      snapshots = snapshots.filter((f) => f.endsWith('.snapshot') || f.endsWith('.snapshot.zst'));
    } catch {
      // Directory may not exist
    }

    const crdtUpdateCount = Object.values(vectorClock).reduce(
      (sum, entry) => sum + entry.sequence,
      0
    );
    const snapshotCount = snapshots.length;

    const logSizes = await Promise.all(
      logs.map(async (log) => {
        try {
          const logPath = path.join(logsDir, log);
          const stats = await fs.stat(logPath);
          return stats.size;
        } catch {
          return 0;
        }
      })
    );

    const snapshotSizes = await Promise.all(
      snapshots.map(async (snapshot) => {
        try {
          const snapshotPath = path.join(snapshotsDir, snapshot);
          const stats = await fs.stat(snapshotPath);
          return stats.size;
        } catch {
          return 0;
        }
      })
    );

    const totalFileSize =
      logSizes.reduce((sum, size) => sum + size, 0) +
      snapshotSizes.reduce((sum, size) => sum + size, 0);

    const fullFolderPath = folderPath ? `${sd.name} / ${folderPath}` : sd.name;

    // Get CRDT metadata for timestamps and pinned (source of truth)
    // We need to ensure the note is loaded to get accurate metadata
    let created = note.created;
    let modified = note.modified;
    let pinned = note.pinned;

    let noteDoc = crdtManager.getNoteDoc(noteId);
    if (!noteDoc) {
      // Note not in memory, load it temporarily to get accurate metadata
      await crdtManager.loadNote(noteId, note.sdId);
      noteDoc = crdtManager.getNoteDoc(noteId);
    }

    if (noteDoc) {
      const crdtMetadata = noteDoc.getMetadata();
      created = crdtMetadata.created;
      modified = crdtMetadata.modified;
      pinned = crdtMetadata.pinned;
    }

    return {
      id: noteId,
      title: note.title,
      sdId: note.sdId,
      sdName: sd.name,
      sdPath: sd.path,
      folderId: note.folderId,
      folderName,
      folderPath,
      fullFolderPath,
      created,
      modified,
      tags,
      characterCount,
      wordCount,
      paragraphCount,
      vectorClock,
      documentHash,
      crdtUpdateCount,
      noteDirPath,
      totalFileSize,
      snapshotCount,
      deleted: note.deleted,
      pinned,
      contentPreview: note.contentPreview,
    };
  };
}

function handleReloadFromCRDTLogs(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): Promise<{ success: boolean; error?: string }> => {
    const { crdtManager, database } = ctx;

    try {
      const note = await database.getNote(noteId);
      if (!note) {
        throw new Error(`Note ${noteId} not found`);
      }

      // Clear the sync state cache FIRST, before unloading
      // This is critical - if we unload first, forceUnloadNote() will call
      // checkAndCreateSnapshot() which saves the current (stale) state to DB
      await database.deleteNoteSyncState(noteId, note.sdId);

      // Force unload the note to ensure it's removed from memory
      // This is necessary because refCount may be > 1 due to multiple handlers
      // calling loadNote(), and we need to guarantee a fresh reload from disk
      // Skip snapshot creation to avoid saving stale state to DB
      crdtManager.forceUnloadNote(noteId, { skipSnapshot: true });

      // Reload the note from CRDT logs
      await crdtManager.loadNote(noteId, note.sdId);

      // Get the new document state
      const newDoc = crdtManager.getNoteDoc(noteId);
      if (!newDoc) {
        throw new Error(`Failed to reload note ${noteId}`);
      }

      // Update database cache with reloaded data
      const metadata = newDoc.getMetadata();
      const content = crdtManager.getDocument(noteId)?.getXmlFragment('content');
      let contentText = '';
      if (content) {
        content.forEach((item) => {
          if (item instanceof Y.XmlText) {
            contentText += String(item.toString()) + '\n';
          } else if (item instanceof Y.XmlElement) {
            const extractText = (el: Y.XmlElement | Y.XmlText): string => {
              if (el instanceof Y.XmlText) {
                return String(el.toString());
              }
              let text = '';
              el.forEach((child: unknown) => {
                const childElement = child as Y.XmlElement | Y.XmlText;
                text += extractText(childElement);
              });
              return text;
            };
            contentText += extractText(item) + '\n';
          }
        });
      }

      const lines = contentText.split('\n');
      const title = lines[0]?.trim() ?? 'Untitled';
      const contentAfterTitle = lines.slice(1).join('\n').trim();
      const contentPreview = contentAfterTitle.substring(0, 200);

      console.log(`[ReloadFromCRDTLogs] Extracted title after reload: "${title}"`);
      console.log(
        `[ReloadFromCRDTLogs] Vector clock after reload:`,
        crdtManager.getVectorClock(noteId)
      );

      await database.upsertNote({
        id: noteId,
        title,
        sdId: note.sdId,
        folderId: metadata.folderId,
        created: metadata.created,
        modified: metadata.modified,
        deleted: metadata.deleted,
        pinned: metadata.pinned,
        contentPreview,
        contentText,
      });

      console.log(`[ReloadFromCRDTLogs] Successfully reloaded note ${noteId} from CRDT logs`);

      return { success: true };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      ctx.logger.error(`[ReloadFromCRDTLogs] Error`, error instanceof Error ? error : undefined);
      return { success: false, error: errorMessage };
    }
  };
}

/**
 * Get sync events for a note (for the sync event viewer)
 */
function handleGetSyncEvents(ctx: HandlerContext) {
  return (
    _event: IpcMainInvokeEvent,
    noteId: string
  ): {
    id: string;
    timestamp: number;
    noteId: string;
    direction: 'outgoing' | 'incoming';
    instanceId: string;
    summary: string;
    sequence: number;
    updateSize: number;
  }[] => {
    const { crdtManager } = ctx;
    return crdtManager.getSyncEvents(noteId);
  };
}

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
}

async function collectFolderIds(
  database: Database,
  folderId: string,
  includeSubfolders: boolean
): Promise<string[]> {
  const ids = [folderId];
  if (includeSubfolders) {
    const queue = [folderId];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const children = await database.getChildFolders(current);
      for (const child of children) {
        ids.push(child.id);
        queue.push(child.id);
      }
    }
  }
  return ids;
}

function handleGetFolderWordCount(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    folderId: string,
    includeSubfolders: boolean
  ): Promise<number> => {
    const { database } = ctx;

    const folderIds = await collectFolderIds(database, folderId, includeSubfolders);
    const noteRepo = (database as SqliteDatabase).getNoteRepository();

    let totalWordCount = 0;
    for (const id of folderIds) {
      const contentTexts = await noteRepo.getNoteContentTextsByFolder(id, sdId);
      for (const text of contentTexts) {
        totalWordCount += countWords(text);
      }
    }

    return totalWordCount;
  };
}

function handleGetTotalWordCount(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<number> => {
    const noteRepo = (ctx.database as SqliteDatabase).getNoteRepository();
    const contentTexts = await noteRepo.getAllNoteContentTextsBySd(sdId);
    return contentTexts.reduce((sum, text) => sum + countWords(text), 0);
  };
}

function handleFindNoteByIdPrefix(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    partialId: string,
    limit?: number
  ): Promise<NoteCache[]> => {
    const noteRepo = (ctx.database as SqliteDatabase).getNoteRepository();
    return noteRepo.findByIdPrefix(partialId, limit);
  };
}
