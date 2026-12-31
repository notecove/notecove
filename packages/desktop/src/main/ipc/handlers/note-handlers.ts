/**
 * Note Handlers (Core)
 *
 * IPC handlers for core note operations: load, unload, getState, applyUpdate,
 * create, delete, restore, permanentDelete.
 *
 * See also:
 * - note-edit-handlers.ts for duplicate, togglePin, move, updateTitle
 * - note-query-handlers.ts for getMetadata, list, search, counts, etc.
 */

/* eslint-disable @typescript-eslint/require-await */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as Y from 'yjs';
import * as fs from 'fs/promises';
import { appendFileSync } from 'fs';
import * as path from 'path';
import { AUTO_CLEANUP_LOG, CRDT_DEBUG_LOG } from '../../debug-log-paths';
import type { HandlerContext } from './types';
import {
  generateBase32Id,
  SyncDirectoryStructure,
  getShardedPath,
  extractSnippet,
  extractHeadingsFromFragment,
  AppStateKey,
} from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import { syncNoteIndexes } from '../../sync-note-indexes.js';
import { getSdFileSystem } from '../../storage/sd-file-system.js';
import { NoteDeletionService } from '../../services/note-deletion-service.js';
import { emitLocalEvent, withVectorClock } from '../../events/emit-local-event.js';

/**
 * Per-note debounce timers for embedding indexing.
 * Keyed by noteId. Cleared when the timer fires, note is deleted, or handlers are unregistered.
 */
const embeddingDebounceTimers = new Map<string, NodeJS.Timeout>();

/** Delay after the last CRDT update before triggering embedding indexing (ms) */
const EMBEDDING_DEBOUNCE_MS = 30_000;

/**
 * Register all core note IPC handlers
 */
export function registerNoteHandlers(ctx: HandlerContext): void {
  ipcMain.handle('note:load', handleLoadNote(ctx));
  ipcMain.handle('note:loadAndGetState', handleLoadAndGetState(ctx));
  ipcMain.handle('note:unload', handleUnloadNote(ctx));
  ipcMain.handle('note:getState', handleGetState(ctx));
  ipcMain.handle('note:applyUpdate', handleApplyUpdate(ctx));
  ipcMain.handle('note:create', handleCreateNote(ctx));
  ipcMain.handle('note:delete', handleDeleteNote(ctx));
  ipcMain.handle('note:restore', handleRestoreNote(ctx));
  ipcMain.handle('note:permanentDelete', handlePermanentDeleteNote(ctx));
  ipcMain.handle('note:emptyTrash', handleEmptyTrash(ctx));

  ipcMain.on('note:opened', (_event, noteId: string) => {
    if (!noteId || !ctx.openedEventDebouncer.shouldEmit('note', noteId)) return;
    emitLocalEvent(ctx.eventBus, 'note.opened', { type: 'note', id: noteId }, { openSource: 'ui' });
  });
}

/**
 * Unregister all core note IPC handlers
 */
export function unregisterNoteHandlers(): void {
  // Cancel any pending embedding debounce timers
  for (const timer of embeddingDebounceTimers.values()) {
    clearTimeout(timer);
  }
  embeddingDebounceTimers.clear();
  ipcMain.removeAllListeners('note:opened');
  ipcMain.removeHandler('note:load');
  ipcMain.removeHandler('note:loadAndGetState');
  ipcMain.removeHandler('note:unload');
  ipcMain.removeHandler('note:getState');
  ipcMain.removeHandler('note:applyUpdate');
  ipcMain.removeHandler('note:create');
  ipcMain.removeHandler('note:delete');
  ipcMain.removeHandler('note:restore');
  ipcMain.removeHandler('note:permanentDelete');
  ipcMain.removeHandler('note:emptyTrash');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleLoadNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    const t0 = performance.now();
    console.log(`[IPC Handler] handleLoadNote called for note ${noteId}`);
    if (process.env['NODE_ENV'] === 'test') {
      appendFileSync(
        CRDT_DEBUG_LOG,
        `${new Date().toISOString()} [IPC Handler] handleLoadNote called for note ${noteId}\n`
      );
    }

    const { crdtManager, database, storageManager } = ctx;

    // Check tasks table FIRST. Tasks are also stored in the notes table (description storage),
    // so database.getNote(taskId) would return a row — but we must use isTask=true routing
    // so that description and metadata CRDT both land in tasks/ dir (not notes/ dir).
    const tDbLookup = performance.now();
    const task = await (database as SqliteDatabase).getTaskRepository().getTask(noteId);
    console.log(
      `[IPC Handler] task DB lookup took ${(performance.now() - tDbLookup).toFixed(1)}ms`
    );
    if (task) {
      console.log(
        `[IPC Handler] handleLoadNote: loading task CRDT for ${noteId}, sdId: ${task.sdId}`
      );
      // isTask=true routes CRDT log I/O to the tasks/ shard directory
      const tCrdtLoad = performance.now();
      await crdtManager.loadNote(noteId, task.sdId, true);
      console.log(
        `[IPC Handler] crdtManager.loadNote (task) took ${(performance.now() - tCrdtLoad).toFixed(1)}ms`
      );

      // Migration: if task description CRDT was previously stored under notes/ dir (legacy routing
      // where database.getNote returned the task row and isTask=false was used), migrate it now.
      // This runs at most once per task: once the content is in tasks/ it won't be empty again.
      const doc = crdtManager.getDocument(noteId);
      if (doc && doc.getXmlFragment('content').length === 0) {
        try {
          const legacyLoad = await storageManager.loadNote(task.sdId, noteId);
          const legacyContent = legacyLoad.doc.getXmlFragment('content');
          if (legacyContent.length > 0) {
            console.log(
              `[IPC Handler] Migrating legacy description CRDT for task ${noteId} from notes/ to tasks/ dir`
            );
            // Encode the full legacy state and apply it to the tasks/ doc.
            // The doc.on('update') listener will write it to tasks/ dir automatically.
            const migrationUpdate = Y.encodeStateAsUpdate(legacyLoad.doc);
            Y.applyUpdate(doc, migrationUpdate, 'migration');
          }
        } catch {
          // notes/ CRDT doesn't exist or failed to load — no migration needed
        }
      }
      // Task-specific SQLite metadata sync is handled by task-handlers; nothing to do here.
      return;
    }

    // Not a task — look up as a regular note
    const tNoteLookup = performance.now();
    const note = await database.getNote(noteId);
    console.log(
      `[IPC Handler] note DB lookup took ${(performance.now() - tNoteLookup).toFixed(1)}ms`
    );
    if (!note) {
      throw new Error(`Cannot load document: ${noteId} not found as note or task`);
    }

    const { sdId } = note;
    console.log(
      `[IPC Handler] About to call crdtManager.loadNote for note ${noteId}, sdId: ${sdId}`
    );
    if (process.env['NODE_ENV'] === 'test') {
      appendFileSync(
        CRDT_DEBUG_LOG,
        `${new Date().toISOString()} [IPC Handler] About to call crdtManager.loadNote for ${noteId}, sdId: ${sdId}\n`
      );
    }

    const tCrdtLoad = performance.now();
    await crdtManager.loadNote(noteId, sdId, false);
    console.log(
      `[IPC Handler] crdtManager.loadNote (note) took ${(performance.now() - tCrdtLoad).toFixed(1)}ms`
    );

    // Sync CRDT metadata to SQLite cache
    const tMetaSync = performance.now();
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      const crdtMetadata = noteDoc.getMetadata();

      // Only update if CRDT has initialized metadata.
      // Use hasMetadata() which checks that ALL required fields (including modified)
      // are actually present in the CRDT map — not just their fallback defaults.
      // Without this guard, getMetadata() returns Date.now() for missing timestamp
      // fields, causing opened notes to appear newly modified.
      if (noteDoc.hasMetadata()) {
        await database.upsertNote({
          ...note,
          folderId: crdtMetadata.folderId,
          created: crdtMetadata.created,
          modified: crdtMetadata.modified,
          deleted: crdtMetadata.deleted,
          pinned: crdtMetadata.pinned,
        });
      }
    }
    console.log(`[IPC Handler] metadata sync took ${(performance.now() - tMetaSync).toFixed(1)}ms`);
    console.log(
      `[IPC Handler] handleLoadNote total: ${(performance.now() - t0).toFixed(1)}ms (note ${noteId})`
    );
  };
}

function handleUnloadNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    await ctx.crdtManager.unloadNote(noteId);
  };
}

function handleGetState(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    stateVector?: Uint8Array
  ): Promise<Uint8Array> => {
    const doc = ctx.crdtManager.getDocument(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} not loaded`);
    }

    const tEncode = performance.now();
    const result = stateVector
      ? Y.encodeStateAsUpdate(doc, stateVector)
      : Y.encodeStateAsUpdate(doc);
    console.log(
      `[IPC Handler] Y.encodeStateAsUpdate took ${(performance.now() - tEncode).toFixed(1)}ms, size: ${result.length} bytes (note ${noteId})`
    );
    return result;
  };
}

/**
 * Combined load + getState in a single IPC round trip.
 * Equivalent to calling note:load then note:getState, but saves the second
 * IPC round trip (~120ms) by returning the encoded state directly.
 */
function handleLoadAndGetState(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<Uint8Array> => {
    const t0 = performance.now();

    // Re-use the load logic inline (same as handleLoadNote but returns state)
    const { crdtManager, database } = ctx;

    const task = await (database as SqliteDatabase).getTaskRepository().getTask(noteId);
    if (task) {
      await crdtManager.loadNote(noteId, task.sdId, true);
    } else {
      const note = await database.getNote(noteId);
      if (!note) {
        throw new Error(`Cannot load document: ${noteId} not found as note or task`);
      }
      await crdtManager.loadNote(noteId, note.sdId, false);

      // Sync CRDT metadata to SQLite cache (same as handleLoadNote)
      const noteDoc = crdtManager.getNoteDoc(noteId);
      if (noteDoc?.hasMetadata()) {
        const crdtMetadata = noteDoc.getMetadata();
        await database.upsertNote({
          ...note,
          folderId: crdtMetadata.folderId,
          created: crdtMetadata.created,
          modified: crdtMetadata.modified,
          deleted: crdtMetadata.deleted,
          pinned: crdtMetadata.pinned,
        });
      }
    }

    const doc = crdtManager.getDocument(noteId);
    if (!doc) {
      throw new Error(`Note ${noteId} not loaded`);
    }

    const tEncode = performance.now();
    const state = Y.encodeStateAsUpdate(doc);
    console.log(
      `[IPC Handler] loadAndGetState: load=${(tEncode - t0).toFixed(1)}ms encode=${(performance.now() - tEncode).toFixed(1)}ms size=${state.length} bytes (note ${noteId})`
    );
    return state;
  };
}

function handleApplyUpdate(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    update: Uint8Array,
    skipTimestampUpdate?: boolean
  ): Promise<void> => {
    const { crdtManager, database, broadcastToAll, recordRecentEdit } = ctx;

    await crdtManager.applyUpdate(noteId, update, skipTimestampUpdate);

    // Sync CRDT metadata back to SQLite cache
    try {
      const noteDoc = crdtManager.getNoteDoc(noteId);
      if (noteDoc) {
        const crdtMetadata = noteDoc.getMetadata();
        const cachedNote = await database.getNote(noteId);

        // Record this as a recent edit for polling group prioritization
        if (cachedNote && recordRecentEdit) {
          recordRecentEdit(noteId, cachedNote.sdId);
        }

        if (cachedNote) {
          const deleted = crdtMetadata.deleted;
          const folderId = crdtMetadata.folderId;
          const modified = crdtMetadata.modified;
          // NOTE: We intentionally do NOT sync sdId from CRDT metadata to the database.
          // Different profiles may have different SD IDs for the same path on disk.
          // The database's sdId represents which LOCAL SD the note belongs to, not
          // which SD the creating instance used.

          const metadataChanged =
            cachedNote.deleted !== deleted || cachedNote.folderId !== folderId;

          if (metadataChanged) {
            console.log(`[IPC] Syncing CRDT metadata to SQLite cache for note ${noteId}:`, {
              deleted,
              folderId,
            });

            await database.upsertNote({
              ...cachedNote,
              deleted,
              folderId,
              modified,
            });

            if (deleted && !cachedNote.deleted) {
              console.log(`[IPC] Broadcasting note:deleted event for synced deletion of ${noteId}`);
              broadcastToAll('note:deleted', noteId);
            } else if (!deleted && cachedNote.deleted) {
              console.log(
                `[IPC] Broadcasting note:restored event for synced restoration of ${noteId}`
              );
            }
          }
        }
      }
    } catch (err) {
      ctx.logger.error(
        `[IPC] Failed to sync CRDT metadata to SQLite for note ${noteId}`,
        err instanceof Error ? err : undefined
      );
    }

    // Reindex tags after applying update
    try {
      const note = await database.getNote(noteId);
      if (note) {
        const doc = crdtManager.getDocument(noteId);
        if (doc) {
          const content = doc.getXmlFragment('content');
          let contentText = '';

          content.forEach((item) => {
            if (item instanceof Y.XmlText) {
              contentText += String(item.toString()) + '\n';
            } else if (item instanceof Y.XmlElement) {
              const extractText = (elem: Y.XmlElement): string => {
                let text = '';
                elem.forEach((child) => {
                  if (child instanceof Y.XmlText) {
                    text += String(child.toString());
                  } else if (child instanceof Y.XmlElement) {
                    text += extractText(child);
                  }
                });
                return text;
              };
              contentText += extractText(item) + '\n';
            }
          });

          // Sync tags, links, and task links to DB
          await syncNoteIndexes(database, noteId, contentText);

          // Update contentPreview in DB cache so list views stay current
          // Check if this is a task — tasks don't have a title line in their
          // content (title is stored in metadata), so skipTitle must be false
          const taskRepo = (database as SqliteDatabase).getTaskRepository();
          let taskCache = null;
          try {
            taskCache = await taskRepo.getTask(noteId);
          } catch {
            // Task repo unavailable — treat as note
          }
          const skipTitle = taskCache === null;
          const contentPreview = extractSnippet(contentText, 200, skipTitle);

          // Extract headings from CRDT for DB cache (data-flow ADR compliance)
          const headings = extractHeadingsFromFragment(content);
          const headingsJson = headings.length > 0 ? JSON.stringify(headings) : null;

          if (
            note.contentPreview !== contentPreview ||
            note.headingsJson !== headingsJson ||
            note.contentText !== contentText
          ) {
            // Use a targeted UPDATE that only touches content-derived columns.
            // Spreading `note` into upsertNote() would clobber any title update
            // that arrived concurrently (title debounce vs. many fire-and-forget
            // applyUpdate calls read the note early, before the title is set).
            await (database as SqliteDatabase)
              .getNoteRepository()
              .updateNoteContentCache(noteId, contentPreview, contentText, headingsJson);

            // If this is a task, broadcast task:updated so kanban/project views refresh
            if (taskCache) {
              // Re-fetch to get updated contentPreview in the TaskCache
              const updatedTask = await taskRepo.getTask(noteId);
              if (updatedTask) {
                broadcastToAll('task:updated', { task: updatedTask });
              }
              emitLocalEvent(
                ctx.eventBus,
                'task.modified',
                { type: 'task', id: noteId },
                withVectorClock(crdtManager, noteId, {})
              );
            } else {
              emitLocalEvent(
                ctx.eventBus,
                'note.modified',
                { type: 'note', id: noteId },
                withVectorClock(crdtManager, noteId, {})
              );
            }
          }
        }
      }
    } catch (err) {
      ctx.logger.error(
        `[IPC] Failed to reindex tags/links after CRDT update for note ${noteId}`,
        err instanceof Error ? err : undefined
      );
    }

    // Index embeddings for semantic search — debounced per note to avoid
    // hammering the model on every keystroke. Only fires after 30s of inactivity.
    if (ctx.embeddingIndexer) {
      const existing = embeddingDebounceTimers.get(noteId);
      if (existing) clearTimeout(existing);

      const timer = setTimeout(() => {
        embeddingDebounceTimers.delete(noteId);
        void (async () => {
          try {
            const enabled = await database.getState(AppStateKey.SemanticSearchEnabled);
            if (enabled === 'false') return;
            const note = await database.getNote(noteId);
            if (!note || note.deleted) return;
            await ctx.embeddingIndexer!.indexNote(noteId, note.sdId, note.contentText ?? '');
          } catch (err) {
            ctx.logger.error(
              `[Embedding] Failed to index note ${noteId}`,
              err instanceof Error ? err : undefined
            );
          }
        })();
      }, EMBEDDING_DEBOUNCE_MS);

      embeddingDebounceTimers.set(noteId, timer);
    }

    // Broadcast update to all other windows
    broadcastToAll('note:updated', noteId, update);
  };
}

function handleCreateNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sdId: string,
    folderId: string | null,
    initialContent?: string
  ): Promise<string> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const noteId = generateBase32Id();

    // Create all note subdirectories upfront to prevent iCloud sync conflicts
    const sd = await ctx.database.getStorageDir(sdId);
    if (sd) {
      const fsAdapter = getSdFileSystem();
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
      });
      await sdStructure.initializeNote(noteId);
    }

    await crdtManager.loadNote(noteId, sdId);

    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      const now = Date.now();
      noteDoc.initializeNote({
        id: noteId,
        created: now,
        modified: now,
        sdId: sdId,
        folderId: folderId,
        deleted: false,
        pinned: false,
        // Task fields (not a task by default)
        isTask: false,
        title: null, // Notes extract title from content
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: null,
        folderListPosition: null,

        assigneeId: null,
      });
    } else {
      ctx.logger.error(`[Note] Failed to get NoteDoc for ${noteId} after loading`);
    }

    if (initialContent) {
      console.log('[Note] Initial content not yet implemented:', initialContent);
    }

    await database.upsertNote({
      id: noteId,
      title: 'Untitled',
      sdId,
      folderId,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
    });

    broadcastToAll('note:created', { sdId, noteId, folderId });
    emitLocalEvent(
      ctx.eventBus,
      'note.created',
      { type: 'note', id: noteId },
      withVectorClock(crdtManager, noteId, { sdId, folderId })
    );

    return noteId;
  };
}

function handleDeleteNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    const now = Date.now();

    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.markDeleted();
      // Unpin note when deleting - pinned notes in trash don't make sense
      if (note.pinned) {
        noteDoc.updateMetadata({ pinned: false, modified: now });
      }
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.markDeleted();
        if (note.pinned) {
          loadedNoteDoc.updateMetadata({ pinned: false, modified: now });
        }
      } else {
        ctx.logger.error(`[Note] Failed to load NoteDoc for ${noteId}`);
      }
    }

    await database.upsertNote({
      ...note,
      deleted: true,
      pinned: false, // Always unpin when deleting
      modified: now,
    });

    // Mark attachments for deletion (soft delete for undo support)
    const fs = getSdFileSystem();
    const deletionService = new NoteDeletionService(database, fs);
    await deletionService.markNoteAttachmentsDeleted(noteId, note.sdId);

    // Cancel any pending debounced index for this note
    const pendingTimer = embeddingDebounceTimers.get(noteId);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      embeddingDebounceTimers.delete(noteId);
    }

    // Remove embeddings for deleted note
    if (ctx.embeddingIndexer) {
      void ctx.embeddingIndexer.deleteEmbeddings(noteId).catch((err) => {
        ctx.logger.error(
          `[Embedding] Failed to delete embeddings for note ${noteId}`,
          err instanceof Error ? err : undefined
        );
      });
    }

    broadcastToAll('note:deleted', noteId);
    emitLocalEvent(
      ctx.eventBus,
      'note.deleted',
      { type: 'note', id: noteId },
      { sdId: note.sdId, folderId: note.folderId ?? null }
    );
  };
}

function handleRestoreNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.markRestored();
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.markRestored();
      } else {
        ctx.logger.error(`[Note] Failed to load NoteDoc for ${noteId}`);
      }
    }

    await database.upsertNote({
      ...note,
      deleted: false,
      modified: Date.now(),
    });

    // Restore attachments (unmark deleted_at)
    const fs = getSdFileSystem();
    const deletionService = new NoteDeletionService(database, fs);
    await deletionService.unmarkNoteAttachmentsDeleted(noteId, note.sdId);

    broadcastToAll('note:restored', noteId);
  };
}

// =============================================================================
// Exported Functions (used by other modules)
// =============================================================================

/**
 * Internal function to permanently delete a note (used by IPC handler and auto-cleanup)
 */
async function permanentlyDeleteNote(
  ctx: HandlerContext,
  noteId: string,
  skipDeletedCheck = false
): Promise<void> {
  const { crdtManager, database, getDeletionLogger, broadcastToAll } = ctx;

  const logMsg = (msg: string) => {
    console.log(msg);
    if (process.env['NODE_ENV'] === 'test') {
      void fs.appendFile(AUTO_CLEANUP_LOG, `${new Date().toISOString()} ${msg}\n`).catch(() => {
        // Ignore logging errors
      });
    }
  };

  try {
    logMsg(`[permanentlyDeleteNote] Starting permanent delete for note ${noteId}`);

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    logMsg(`[permanentlyDeleteNote] Found note ${noteId} in SD ${note.sdId}`);

    if (!skipDeletedCheck && !note.deleted) {
      throw new Error(`Note ${noteId} must be soft-deleted before permanent delete`);
    }

    // Get vector clock before unloading (Phase 4: deletion with vector clocks)
    const detailedVectorClock = crdtManager.getVectorClock(noteId) || {};
    // Convert detailed format {sequence, offset, file} to simple format (just sequence numbers)
    const vectorClock: Record<string, number> = {};
    for (const [instanceId, entry] of Object.entries(detailedVectorClock)) {
      vectorClock[instanceId] = entry.sequence;
    }
    logMsg(
      `[permanentlyDeleteNote] Retrieved vector clock for note ${noteId}: ${JSON.stringify(vectorClock)}`
    );

    // Deliberately not calling crdtManager.unloadNote() here: it never
    // balanced that with its own loadNote() (getVectorClock() above is a
    // read-only peek that does not acquire a ref-count), so doing so would
    // silently steal a ref-count decrement from whichever other consumer
    // (e.g. an open editor window) actually loaded the note, potentially
    // destroying their doc out from under them while they still believe
    // they hold a reference to it (gh#131 code review Finding - Concurrency,
    // same bug as permanentlyDeleteChannel/permanentlyDeleteTask, fixed
    // project-wide here). The note's files are about to be deleted from
    // disk below regardless.

    // Check if this is a task (Phase 4: separate task storage)
    const taskRepo = (
      database as import('../../database/database').SqliteDatabase
    ).getTaskRepository();
    const task = await taskRepo.getTask(noteId);
    const itemType = task ? 'task' : 'note';

    if (getDeletionLogger) {
      const deletionLogger = getDeletionLogger(note.sdId);
      if (deletionLogger) {
        // Use new deletion format with vector clocks (Phase 4.2)
        await deletionLogger.recordDeletionWithVectorClock(
          itemType,
          noteId,
          Date.now(),
          vectorClock
        );
        logMsg(
          `[permanentlyDeleteNote] Recorded ${itemType} deletion in deletion log for SD ${note.sdId}`
        );
      } else {
        logMsg(`[permanentlyDeleteNote] WARNING: No deletion logger found for SD ${note.sdId}`);
      }
    }

    const sd = await database.getStorageDir(note.sdId);
    if (!sd) {
      logMsg(
        `[permanentlyDeleteNote] WARNING: Storage directory ${note.sdId} not found, skipping file deletion`
      );
    } else {
      // Use sharded path: {SD}/{itemType}s/{first}/{second}/{itemId}/
      const baseDir = itemType === 'task' ? 'tasks' : 'notes';
      const shardedRelPath = getShardedPath(baseDir, noteId);
      const itemDir = path.join(sd.path, shardedRelPath);
      logMsg(`[permanentlyDeleteNote] Deleting ${itemType} directory: ${itemDir}`);

      try {
        await fs.rm(itemDir, { recursive: true, force: true });
        logMsg(`[permanentlyDeleteNote] Successfully deleted ${itemType} directory: ${itemDir}`);
      } catch (err) {
        logMsg(
          `[permanentlyDeleteNote] ERROR: Failed to delete ${itemType} directory: ${itemDir}, error: ${String(err)}`
        );
      }
    }

    // Clean up sync state (no FK cascade on these tables)
    const sqliteDb = database as import('../../database/database').SqliteDatabase;
    if (itemType === 'task') {
      const taskSyncStateRepo = sqliteDb.getTaskSyncStateRepository();
      await taskSyncStateRepo.deleteTaskSyncState(noteId, note.sdId);
      logMsg(`[permanentlyDeleteNote] Deleted task_sync_state for ${noteId}`);
    } else {
      await database.deleteNoteSyncState(noteId, note.sdId);
      logMsg(`[permanentlyDeleteNote] Deleted note_sync_state for ${noteId}`);
    }

    await database.deleteNote(noteId);
    logMsg(`[permanentlyDeleteNote] Deleted note ${noteId} from database`);

    // If no notes remain, mark that user has declined welcome note to prevent resurrection
    // This ensures that permanently deleting all notes doesn't cause welcome note to reappear
    const remainingNotes = await database.getActiveNotes();
    if (remainingNotes.length === 0) {
      await database.setState('welcomeNoteDeclined', 'true');
      logMsg(
        `[permanentlyDeleteNote] No notes remain, set welcomeNoteDeclined to prevent resurrection`
      );
    }

    if (itemType === 'task') {
      broadcastToAll('task:permanentDeleted', noteId);
    } else {
      broadcastToAll('note:permanentDeleted', noteId);
    }
    logMsg(`[permanentlyDeleteNote] Broadcast ${itemType}:permanentDeleted event for ${noteId}`);
  } catch (err) {
    logMsg(`[permanentlyDeleteNote] ERROR permanently deleting note ${noteId}: ${String(err)}`);
    throw err;
  }
}

/**
 * Auto-cleanup: Permanently delete notes from Recently Deleted that are older than the threshold
 * This function should be called on app startup.
 * @param ctx Handler context
 * @param thresholdDays Number of days after which deleted notes should be permanently deleted (default: 30)
 */
export async function runAutoCleanup(ctx: HandlerContext, thresholdDays = 30): Promise<void> {
  const { database } = ctx;
  const cutoffTimestamp = Date.now() - thresholdDays * 24 * 60 * 60 * 1000;

  const logMsg = (msg: string) => {
    console.log(msg);
    if (process.env['NODE_ENV'] === 'test') {
      void fs.appendFile(AUTO_CLEANUP_LOG, `${new Date().toISOString()} ${msg}\n`).catch(() => {
        // Ignore logging errors
      });
    }
  };

  logMsg(
    `[auto-cleanup] Starting auto-cleanup (threshold: ${thresholdDays} days, cutoff: ${cutoffTimestamp} = ${new Date(cutoffTimestamp).toISOString()})...`
  );

  try {
    // Get old deleted notes from database
    const noteIds: string[] = await database.autoCleanupDeletedNotes(thresholdDays);
    logMsg(`[auto-cleanup] Found ${noteIds.length} old notes to clean: ${JSON.stringify(noteIds)}`);

    if (noteIds.length > 0) {
      // Permanently delete each note (files + database entry)
      for (const noteId of noteIds) {
        try {
          logMsg(`[auto-cleanup] Permanently deleting note ${noteId}...`);
          await permanentlyDeleteNote(ctx, noteId, true); // Skip deleted check since we know they're deleted
          logMsg(`[auto-cleanup] Successfully deleted note ${noteId}`);
        } catch (err) {
          logMsg(`[auto-cleanup] Failed to permanently delete note ${noteId}: ${String(err)}`);
          // Continue with other notes even if one fails
        }
      }

      logMsg(`[auto-cleanup] Successfully cleaned up ${noteIds.length} notes`);
    } else {
      logMsg('[auto-cleanup] No notes to clean up');
    }
  } catch (err) {
    logMsg(`[auto-cleanup] Auto-cleanup failed: ${String(err)}`);
    // Don't throw - auto-cleanup failure should not prevent app startup
  }
}

function handlePermanentDeleteNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    await permanentlyDeleteNote(ctx, noteId, false);
  };
}

/**
 * Empty trash - permanently delete all notes and tasks in the trash for a specific SD
 * @returns The number of items that were permanently deleted
 */
function handleEmptyTrash(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sdId: string): Promise<number> => {
    const { database } = ctx;

    // Get all deleted notes for this SD (excludes tasks)
    const deletedNotes = await database.getDeletedNotes(sdId);

    // Get all deleted tasks for this SD
    const taskRepo = (
      database as import('../../database/database').SqliteDatabase
    ).getTaskRepository();
    const deletedTasks = await taskRepo.getDeletedTasks(sdId);

    const allDeletedItems = [...deletedNotes, ...deletedTasks];

    if (allDeletedItems.length === 0) {
      return 0;
    }

    let deletedCount = 0;

    // Permanently delete each item (notes and tasks)
    for (const item of allDeletedItems) {
      try {
        await permanentlyDeleteNote(ctx, item.id, true); // Skip deleted check since we know they're deleted
        deletedCount++;
      } catch (err) {
        ctx.logger.error(
          `[EmptyTrash] Failed to permanently delete item ${item.id}`,
          err instanceof Error ? err : undefined
        );
        // Continue with other items even if one fails
      }
    }

    return deletedCount;
  };
}
