/**
 * Note Edit Handlers
 *
 * IPC handlers for note editing and organization operations:
 * duplicate, togglePin, move, updateTitle
 */

import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { dirname, join } from 'path';
import { safeBroadcast } from '../../safe-broadcast';
import * as Y from 'yjs';
import type { HandlerContext } from './types';
import {
  extractSnippet,
  resolveLinks,
  MediaStorage,
  generateBase32Id,
  SyncDirectoryStructure,
  getShardedPath,
} from '@notecove/shared';
import type { SqliteDatabase } from '../../database';
import { syncNoteIndexes } from '../../sync-note-indexes.js';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { parseMediaRef, createMediaRef } from './media-handlers';
import { CrdtMigrationService } from '../../services/crdt-migration-service.js';
import { replaceWikilinkId, rewriteWikilinksInFragment } from '../../utils/wikilink-rewriter.js';
import { emitLocalEvent } from '../../events/emit-local-event.js';

/**
 * Register all note edit IPC handlers
 */
export function registerNoteEditHandlers(ctx: HandlerContext): void {
  ipcMain.handle('note:duplicate', handleDuplicateNote(ctx));
  ipcMain.handle('note:togglePin', handleTogglePinNote(ctx));
  ipcMain.handle('note:move', handleMoveNote(ctx));
  ipcMain.handle('note:updateTitle', handleUpdateTitle(ctx));
  ipcMain.handle('note:updateListPosition', handleUpdateListPosition(ctx));
  ipcMain.handle('note:updateFolderListPosition', handleUpdateFolderListPosition(ctx));
}

/**
 * Unregister all note edit IPC handlers
 */
export function unregisterNoteEditHandlers(): void {
  ipcMain.removeHandler('note:duplicate');
  ipcMain.removeHandler('note:togglePin');
  ipcMain.removeHandler('note:move');
  ipcMain.removeHandler('note:updateTitle');
  ipcMain.removeHandler('note:updateListPosition');
  ipcMain.removeHandler('note:updateFolderListPosition');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleDuplicateNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    sourceNoteId: string,
    targetSdId?: string,
    targetFolderId?: string | null
  ): Promise<string> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const sourceNote = await database.getNote(sourceNoteId);
    if (!sourceNote) {
      throw new Error(`Source note ${sourceNoteId} not found`);
    }

    // Determine destination SD and folder
    const destSdId = targetSdId ?? sourceNote.sdId;
    const destFolderId = targetSdId !== undefined ? (targetFolderId ?? null) : sourceNote.folderId;
    const isCrossSD = destSdId !== sourceNote.sdId;

    // Validate target SD exists before doing any work
    if (isCrossSD) {
      const targetSd = await database.getStorageDir(destSdId);
      if (!targetSd) {
        throw new Error(`Target storage directory ${destSdId} not found`);
      }
    }

    const newNoteId = generateBase32Id();

    // Copy CRDT directory from source to destination before loading the new note.
    // Y.applyUpdate() is not safe here: it triggers handleUpdate →
    // assertNotFullStateSnapshot which throws for multi-client notes (and the
    // error is silently swallowed, leaving the new note's CRDT directory empty).
    // Filesystem copy preserves logs+snapshots intact; we then apply only
    // incremental mutations (heading prefix, media refs, metadata) on top.
    const fsp = await import('fs/promises');
    const sourceSd = await database.getStorageDir(sourceNote.sdId);
    const destSd = isCrossSD ? await database.getStorageDir(destSdId) : sourceSd;

    if (sourceSd && destSd) {
      const sourceCrdtDir = join(sourceSd.path, getShardedPath('notes', sourceNoteId));
      const destCrdtDir = join(destSd.path, getShardedPath('notes', newNoteId));
      try {
        await fsp.cp(sourceCrdtDir, destCrdtDir, { recursive: true });
      } catch {
        // Source CRDT dir may not exist (e.g. test environment or brand-new note) —
        // proceed with empty doc; incremental mutations will still be applied.
      }
    }

    await crdtManager.loadNote(newNoteId, destSdId);

    try {
      const newDoc = crdtManager.getDocument(newNoteId);
      if (!newDoc) {
        throw new Error(`Failed to get CRDT document for new note ${newNoteId}`);
      }

      // Update content to include "Copy of" prefix
      const contentFragment = newDoc.getXmlFragment('content');
      if (contentFragment.length > 0) {
        const firstElement = contentFragment.get(0);
        if (firstElement instanceof Y.XmlElement) {
          const firstText = firstElement.get(0);
          if (firstText instanceof Y.XmlText) {
            const currentText = firstText.toString() as string;
            if (typeof currentText === 'string' && !currentText.startsWith('Copy of ')) {
              firstText.insert(0, 'Copy of ');
            }
          }
        }
      }

      // For cross-SD duplicates, extract image references BEFORE rewriting so we know
      // where to find the original attachments (they may be in a different SD than
      // sourceNote.sdId if the note was previously moved across SDs).
      const imageRefs = isCrossSD ? extractImageReferences(contentFragment) : [];

      // Rewrite media references: notes_{sourceNoteId}_{attachmentId} → notes_{newNoteId}_{attachmentId}
      rewriteMediaReferences(contentFragment, sourceNoteId, newNoteId);

      // For cross-SD duplicates, rewrite all sdId attributes to point to the target SD
      if (isCrossSD) {
        rewriteSdIdAttributes(contentFragment, destSdId);
      }

      const now = Date.now();
      const duplicateTitle = sourceNote.title.startsWith('Copy of ')
        ? sourceNote.title
        : `Copy of ${sourceNote.title}`;

      const newNoteDoc = crdtManager.getNoteDoc(newNoteId);
      if (newNoteDoc) {
        newNoteDoc.initializeNote({
          id: newNoteId,
          title: duplicateTitle, // Set title in CRDT so other instances see correct title
          created: now,
          modified: now,
          sdId: destSdId,
          folderId: destFolderId,
          deleted: false,
          pinned: false,
          // Task fields (not a task by default)
          isTask: false,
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
      }

      // Initialize filesystem directories and copy attachments
      if (isCrossSD) {
        // Cross-SD: copy attachments based on CRDT references (not just disk listing).
        // Images may reference SDs other than sourceNote.sdId if the note was moved.
        // Target SD was already validated above, so re-fetch it.
        const targetSd = await database.getStorageDir(destSdId);
        if (!targetSd) {
          throw new Error(`Target storage directory ${destSdId} disappeared during duplicate`);
        }

        const targetFsAdapter = new NodeFileSystemAdapter();
        const targetStructure = new SyncDirectoryStructure(targetFsAdapter, {
          id: targetSd.id,
          path: targetSd.path,
          label: targetSd.name,
        });
        await targetStructure.initializeNote(newNoteId);
        const targetMediaStorage = new MediaStorage(targetFsAdapter, targetStructure);

        // Copy each referenced attachment from its actual SD location
        for (const ref of imageRefs) {
          const refSd = await database.getStorageDir(ref.sdId);
          if (!refSd) continue;

          const refFsAdapter = new NodeFileSystemAdapter();
          const refStructure = new SyncDirectoryStructure(refFsAdapter, {
            id: refSd.id,
            path: refSd.path,
            label: refSd.name,
          });
          const refMediaStorage = new MediaStorage(refFsAdapter, refStructure);

          const discovered = await refMediaStorage.discoverMediaOnDisk(
            'note',
            ref.noteId,
            ref.attachmentId
          );
          if (!discovered) continue;

          const data = await refMediaStorage.readMedia(
            'note',
            ref.noteId,
            ref.attachmentId,
            discovered.mimeType
          );
          if (data) {
            const metadata = await refMediaStorage.readMediaMetadata(
              'note',
              ref.noteId,
              ref.attachmentId
            );
            const originalFilename = metadata?.filename ?? `image_${ref.attachmentId}`;
            await targetMediaStorage.saveMedia(
              'note',
              newNoteId,
              data,
              discovered.mimeType,
              originalFilename,
              ref.attachmentId
            );
          }
        }

        // Also copy any disk-only attachments from the source note's current SD
        // that aren't referenced in the CRDT (belt-and-suspenders)
        if (sourceSd) {
          const sourceFsAdapter = new NodeFileSystemAdapter();
          const sourceStructure = new SyncDirectoryStructure(sourceFsAdapter, {
            id: sourceSd.id,
            path: sourceSd.path,
            label: sourceSd.name,
          });
          const sourceMediaStorage = new MediaStorage(sourceFsAdapter, sourceStructure);
          const diskMedia = await sourceMediaStorage.listMedia('note', sourceNoteId);
          const copiedIds = new Set(imageRefs.map((r) => r.attachmentId));

          for (const media of diskMedia) {
            if (copiedIds.has(media.attachmentId)) continue;
            const data = await sourceMediaStorage.readMedia(
              'note',
              sourceNoteId,
              media.attachmentId,
              media.mimeType
            );
            if (data) {
              const metadata = await sourceMediaStorage.readMediaMetadata(
                'note',
                sourceNoteId,
                media.attachmentId
              );
              const originalFilename = metadata?.filename ?? `image_${media.attachmentId}`;
              await targetMediaStorage.saveMedia(
                'note',
                newNoteId,
                data,
                media.mimeType,
                originalFilename,
                media.attachmentId
              );
            }
          }
        }
      } else if (sourceSd) {
        // Same-SD: read and write within the same SD
        const fsAdapter = new NodeFileSystemAdapter();
        const sdStructure = new SyncDirectoryStructure(fsAdapter, {
          id: sourceSd.id,
          path: sourceSd.path,
          label: sourceSd.name,
        });
        await sdStructure.initializeNote(newNoteId);

        // Copy co-located attachments from source note to new note
        const mediaStorage = new MediaStorage(fsAdapter, sdStructure);
        const mediaList = await mediaStorage.listMedia('note', sourceNoteId);
        for (const media of mediaList) {
          const data = await mediaStorage.readMedia(
            'note',
            sourceNoteId,
            media.attachmentId,
            media.mimeType
          );
          if (data) {
            const metadata = await mediaStorage.readMediaMetadata(
              'note',
              sourceNoteId,
              media.attachmentId
            );
            const originalFilename = metadata?.filename ?? `image_${media.attachmentId}`;
            await mediaStorage.saveMedia(
              'note',
              newNoteId,
              data,
              media.mimeType,
              originalFilename,
              media.attachmentId
            );
          }
        }
      }

      // Flush CRDT to disk BEFORE SQL and broadcast.
      // unloadNote waits for all pending async writes to complete,
      // ensuring remote instances that receive note:created can load
      // the full CRDT content from disk (not an empty document).
      await crdtManager.unloadNote(newNoteId);

      const duplicateContentText = sourceNote.contentText.startsWith('Copy of ')
        ? sourceNote.contentText
        : `Copy of ${sourceNote.contentText}`;
      const duplicateContentPreview = sourceNote.contentPreview.startsWith('Copy of ')
        ? sourceNote.contentPreview
        : `Copy of ${sourceNote.contentPreview}`;

      await database.upsertNote({
        id: newNoteId,
        title: duplicateTitle,
        sdId: destSdId,
        folderId: destFolderId,
        created: now,
        modified: now,
        deleted: false,
        pinned: false,
        contentPreview: duplicateContentPreview,
        contentText: duplicateContentText,
        headingsJson: sourceNote.headingsJson ?? null,
      });

      broadcastToAll('note.created', {
        sdId: destSdId,
        noteId: newNoteId,
        folderId: destFolderId,
      });

      return newNoteId;
    } catch (error) {
      // Clean up the newly created CRDT document on failure (if not already unloaded)
      await crdtManager.unloadNote(newNoteId);
      // Also remove any partially-created CRDT directory from disk so iCloud doesn't
      // sync orphaned files to other devices, creating phantom "Untitled" notes.
      if (destSd) {
        const destCrdtDir = join(destSd.path, getShardedPath('notes', newNoteId));
        await fsp.rm(destCrdtDir, { recursive: true, force: true }).catch(() => {});
      }
      throw error;
    }
  };
}

function handleTogglePinNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, noteId: string): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    const newPinned = !note.pinned;
    const now = Date.now();

    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.updateMetadata({
        pinned: newPinned,
        modified: now,
      });
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.updateMetadata({
          pinned: newPinned,
          modified: now,
        });
      }
    }

    await database.upsertNote({
      ...note,
      pinned: newPinned,
      modified: now,
    });

    broadcastToAll('note.modified', { noteId, pinned: newPinned });
    emitLocalEvent(
      ctx.eventBus,
      'note.modified',
      { type: 'note', id: noteId },
      { pinned: newPinned }
    );
  };
}

function handleMoveNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    newFolderId: string | null,
    targetSdId?: string
  ): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    const isCrossSD = targetSdId !== undefined && targetSdId !== note.sdId;

    if (isCrossSD) {
      await handleMoveNoteCrossSD({
        ctx,
        database: database as SqliteDatabase,
        crdtManager,
        broadcastToAll,
        note,
        newFolderId,
        targetSdId,
      });
      return;
    }

    // Same-SD move: update CRDT metadata and upsert note
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.updateMetadata({
        folderId: newFolderId,
        modified: Date.now(),
      });
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.updateMetadata({
          folderId: newFolderId,
          modified: Date.now(),
        });
      } else {
        ctx.logger.error(`[Note] Failed to load NoteDoc for ${noteId}`);
      }
    }

    await database.upsertNote({
      ...note,
      folderId: newFolderId,
      modified: Date.now(),
    });

    broadcastToAll('note:moved', { noteId, oldFolderId: note.folderId, newFolderId });
    emitLocalEvent(
      ctx.eventBus,
      'note.modified',
      { type: 'note', id: noteId },
      { folderId: newFolderId }
    );
  };
}

/**
 * Cross-SD note migration handler.
 * Called when note:move targets a folder in a different Storage Directory.
 *
 * Protocol (see ADR/architecture/cross-sd-migration-protocol.md):
 *   1. CrdtMigrationService copies CRDT files to target SD under new ID (Y)
 *   2. moveNoteToFolderCrossSD creates SQL record for Y and soft-deletes X
 *   3. Broadcasts note:deleted (for X) and note:moved (for Y)
 */
async function handleMoveNoteCrossSD(args: {
  ctx: HandlerContext;
  database: SqliteDatabase;
  crdtManager: HandlerContext['crdtManager'];
  broadcastToAll: HandlerContext['broadcastToAll'];
  note: import('@notecove/shared').NoteCache;
  newFolderId: string | null;
  targetSdId: string;
}): Promise<void> {
  const { ctx, database, crdtManager, broadcastToAll, note, newFolderId, targetSdId } = args;

  const fs = await import('fs/promises');

  const migrationService = new CrdtMigrationService(
    // copyDir
    (src, dest) => fs.cp(src, dest, { recursive: true }),
    // writeTextFile (creates parent dirs)
    async (path, content) => {
      await fs.mkdir(dirname(path), { recursive: true });
      await fs.writeFile(path, content, 'utf8');
    },
    // dirExists
    (path) =>
      fs
        .access(path)
        .then(() => true)
        .catch(() => false),
    // sdDirProvider
    async (sdId) => {
      const sd = await database.getStorageDir(sdId);
      return sd?.path ?? null;
    },
    crdtManager,
    // deletionLoggerProvider
    (sdId) => (ctx.getDeletionLogger ? ctx.getDeletionLogger(sdId) : undefined)
  );

  const newNoteId = generateBase32Id();

  // Step 1-4: CRDT file migration (copy Y, update metadata, tombstone X, write mapping)
  await migrationService.migrate({
    itemType: 'note',
    itemId: note.id,
    newItemId: newNoteId,
    sourceSdId: note.sdId,
    targetSdId: targetSdId,
    targetFolderId: newFolderId,
    title: note.title,
  });

  // SQL: create Y in target SD, soft-delete X
  const noteRepo = database.getNoteRepository();
  await noteRepo.moveNoteToFolderCrossSD(note.id, newNoteId, newFolderId, targetSdId);

  // Update X's title to "[Moved] <original>" in SQL (the CRDT was already updated
  // in step 2.5 of the migration service, but SQL is the immediate cache used by
  // the renderer until the CRDT activity log is processed).
  const movedTitle = `[Moved] ${note.title}`;
  const movedModified = Date.now();
  await database.upsertNote({
    ...note,
    deleted: true,
    title: movedTitle,
    modified: movedModified,
  });

  // Rewrite [[X_id|...]] wikilinks in all notes that link to X, replacing the
  // ID with Y's new ID. This keeps backlinks functional after the move.
  await rewriteWikilinksForMove(note.id, newNoteId, database, crdtManager, broadcastToAll);

  ctx.logger.info(
    `[Note] Cross-SD migration complete: ${note.id} → ${newNoteId} (${note.sdId} → ${targetSdId})`
  );

  // Notify UI: update title first so the renderer's cached state reflects the
  // [Moved] prefix before the deletion event moves it to Recently Deleted.
  broadcastToAll('note.modified', {
    noteId: note.id,
    title: movedTitle,
    modified: movedModified,
  });
  // Notify UI: old note X is deleted; new note Y arrived in target SD/folder
  broadcastToAll('note.deleted', note.id);
  broadcastToAll('note.created', {
    sdId: targetSdId,
    noteId: newNoteId,
    folderId: newFolderId,
  });
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Rewrite [[fromId|...]] wikilinks in all notes that link to fromId,
 * replacing the ID with toId. Updates both the CRDT documents and the
 * DB contentText / note_links index.
 *
 * Called after a cross-SD note migration so backlinks remain functional.
 */
async function rewriteWikilinksForMove(
  fromId: string,
  toId: string,
  database: SqliteDatabase,
  crdtManager: HandlerContext['crdtManager'],
  broadcastToAll: HandlerContext['broadcastToAll']
): Promise<void> {
  const linkingNoteIds = await database.getLinksToNote(fromId);
  if (linkingNoteIds.length === 0) return;

  for (const linkingNoteId of linkingNoteIds) {
    try {
      const linkingNote = await database.getNote(linkingNoteId);
      if (!linkingNote) continue;

      // Rewrite CRDT text nodes (this is the authoritative storage)
      const wasLoaded = crdtManager.getDocument(linkingNoteId) != null;
      await crdtManager.loadNote(linkingNoteId, linkingNote.sdId);
      const noteDoc = crdtManager.getNoteDoc(linkingNoteId);

      if (noteDoc) {
        noteDoc.doc.transact(() => {
          rewriteWikilinksInFragment(noteDoc.content, fromId, toId);
        });
        crdtManager.markDirty(linkingNoteId);
      }

      if (!wasLoaded) {
        await crdtManager.unloadNote(linkingNoteId);
      }

      // Rewrite DB contentText and update the note_links index
      const newContentText = replaceWikilinkId(linkingNote.contentText, fromId, toId);
      await database.upsertNote({ ...linkingNote, contentText: newContentText });
      await syncNoteIndexes(database, linkingNoteId, newContentText);

      // Notify other windows that this note's content changed
      broadcastToAll('note.modified', { ...linkingNote, contentText: newContentText });
    } catch (err) {
      console.error(`[Migration] Failed to rewrite wikilinks in note ${linkingNoteId}:`, err);
    }
  }
}

/**
 * Rewrite media references in a content fragment from one note ID to another.
 * Traverses all notecoveImage nodes and updates imageId attributes that reference
 * the source note to point to the target note instead.
 *
 * Only rewrites co-located media references (notes_{noteId}_{attachmentId} format).
 * Legacy hash-based references are left unchanged.
 */
function rewriteMediaReferences(
  content: Y.XmlFragment,
  sourceNoteId: string,
  targetNoteId: string
): void {
  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
      const imageId = element.getAttribute('imageId') as string | null | undefined;
      if (imageId && typeof imageId === 'string') {
        const parsed = parseMediaRef(imageId);
        if (parsed && parsed.itemType === 'note' && parsed.itemId === sourceNoteId) {
          const newRef = createMediaRef('note', targetNoteId, parsed.attachmentId);
          element.setAttribute('imageId', newRef);
        }
      }
    }

    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(content);
}

/**
 * Extract image references from CRDT content before rewriting.
 * Returns the sdId, noteId, and attachmentId for each notecoveImage node,
 * using the actual CRDT attributes (which may differ from the note's current SD).
 */
function extractImageReferences(
  content: Y.XmlFragment
): { sdId: string; noteId: string; attachmentId: string }[] {
  const refs: { sdId: string; noteId: string; attachmentId: string }[] = [];

  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
      const imageId = element.getAttribute('imageId') as string | null | undefined;
      const sdId = element.getAttribute('sdId') as string | null | undefined;
      if (imageId && sdId && typeof imageId === 'string' && typeof sdId === 'string') {
        const parsed = parseMediaRef(imageId);
        if (parsed && parsed.itemType === 'note') {
          refs.push({
            sdId,
            noteId: parsed.itemId,
            attachmentId: parsed.attachmentId,
          });
        }
      }
    }

    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(content);
  return refs;
}

/**
 * Rewrite all sdId attributes on notecoveImage nodes to point to the target SD.
 * Used during cross-SD duplicate — since all attachments are copied to the
 * target SD, every image reference must point there regardless of its current value.
 * (Images may reference an SD other than the source note's current SD if the note
 * was previously moved across SDs.)
 */
function rewriteSdIdAttributes(content: Y.XmlFragment, targetSdId: string): void {
  function traverse(element: Y.XmlElement | Y.XmlFragment): void {
    if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
      const sdId = element.getAttribute('sdId') as string | null | undefined;
      if (sdId && sdId !== targetSdId) {
        element.setAttribute('sdId', targetSdId);
      }
    }

    for (let i = 0; i < element.length; i++) {
      const child = element.get(i);
      if (child instanceof Y.XmlElement) {
        traverse(child);
      }
    }
  }

  traverse(content);
}

function handleUpdateListPosition(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    position: string | null
  ): Promise<void> => {
    const { crdtManager, database } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    // Update CRDT metadata
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.updateMetadata({ listPosition: position });
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.updateMetadata({ listPosition: position });
      }
    }

    // Update database cache
    await database.upsertNote({
      ...note,
      listPosition: position,
    });
  };
}

function handleUpdateFolderListPosition(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    position: string | null
  ): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

    // Update CRDT metadata
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.updateMetadata({ folderListPosition: position });
    } else {
      await crdtManager.loadNote(noteId, note.sdId);
      const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
      if (loadedNoteDoc) {
        loadedNoteDoc.updateMetadata({ folderListPosition: position });
      }
    }

    // Update database cache
    const updatedNote = { ...note, folderListPosition: position };
    await database.upsertNote(updatedNote);

    // Broadcast metadata change (NOT note:updated which is for Yjs binary updates)
    broadcastToAll('note:metadata-updated', updatedNote);
  };
}

function handleUpdateTitle(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    title: string,
    contentText?: string
  ): Promise<void> => {
    const { database, broadcastToAll } = ctx;

    console.log(`[IPC] handleUpdateTitle called - noteId: ${noteId}, title: "${title}"`);

    const note = await database.getNote(noteId);
    if (!note) {
      ctx.logger.error(`[IPC] Note ${noteId} not found in database`);
      throw new Error(`Note ${noteId} not found`);
    }

    console.log(`[IPC] Found note in database, current title: "${note.title}"`);

    // Check if anything actually changed before updating
    const titleChanged = note.title !== title;
    let contentChanged = false;
    if (contentText !== undefined) {
      const newPreview = extractSnippet(contentText, 200);
      contentChanged = note.contentText !== contentText || note.contentPreview !== newPreview;
    }

    if (!titleChanged && !contentChanged) {
      console.log(`[IPC] No changes detected, skipping update`);
      return;
    }

    // Resolve [[uuid]] links to [[title]] for display
    const linkResolver = async (linkNoteId: string) => {
      const linkedNote = await database.getNote(linkNoteId);
      return linkedNote?.title ?? null;
    };
    const resolvedTitle = await resolveLinks(title, linkResolver);

    const updates: Partial<typeof note> = {
      ...note,
      title: resolvedTitle,
      // NOTE: We do NOT update 'modified' timestamp here
      // The modified timestamp is the source of truth in CRDT metadata
      // and is only updated when actual content changes occur (via applyUpdate)
      // This function just updates the database cache with extracted title/content
    };

    if (contentText !== undefined) {
      updates.contentText = contentText;
      const contentPreview = extractSnippet(contentText, 200);
      const resolvedPreview = await resolveLinks(contentPreview, linkResolver);
      updates.contentPreview = resolvedPreview;
    }

    await database.upsertNote(updates as typeof note);

    console.log(
      `[IPC] Title${contentText !== undefined ? ' and content' : ''} updated successfully in database`
    );

    // If title changed, re-index all backlinks to update cached link titles
    if (titleChanged) {
      console.log(`[IPC] Title changed, re-indexing backlinks for note ${noteId}`);
      const backlinkIds = await database.getLinksToNote(noteId);
      console.log(`[IPC] Found ${backlinkIds.length} backlinks to re-index`);

      // Batch fetch all backlink notes
      const backlinkNotes = await database.getNotes(backlinkIds);
      const backlinkNoteMap = new Map(backlinkNotes.map((n) => [n.id, n]));

      for (const backlinkId of backlinkIds) {
        try {
          const backlinkNote = backlinkNoteMap.get(backlinkId);
          if (!backlinkNote) {
            ctx.logger.warn(`[IPC] Backlink note ${backlinkId} not found, skipping`);
            continue;
          }

          // Re-extract snippet from contentText with updated link titles.
          // We must resolve links BEFORE extractSnippet so that the current DB title
          // is used, not the old embedded title from the raw content.
          // resolveLinks transforms [[uuid|oldTitle]] → [[newTitle]]
          // Then we strip the [[...]] wrappers to get plain text.
          const resolvedContentText = await resolveLinks(backlinkNote.contentText, linkResolver);
          // Strip [[title]] display format (output of resolveLinks) → title
          const strippedContentText = resolvedContentText.replace(/\[\[([^\]]+)\]\]/g, '$1');
          const backlinkPreview = extractSnippet(strippedContentText, 200);
          const resolvedBacklinkPreview = backlinkPreview; // already resolved above

          // Also resolve title if it contains links
          const resolvedBacklinkTitle = await resolveLinks(backlinkNote.title, linkResolver);

          // Update backlink note with resolved preview and title
          await database.upsertNote({
            ...backlinkNote,
            title: resolvedBacklinkTitle,
            contentPreview: resolvedBacklinkPreview,
          });

          // Notify UI that this backlink's preview has changed
          safeBroadcast('note.modified', {
            noteId: backlinkId,
            title: resolvedBacklinkTitle,
            modified: backlinkNote.modified,
            contentPreview: resolvedBacklinkPreview,
          });

          console.log(`[IPC] Re-indexed backlink ${backlinkId}`);
        } catch (err) {
          ctx.logger.error(
            `[IPC] Failed to re-index backlink ${backlinkId}`,
            err instanceof Error ? err : undefined
          );
        }
      }

      console.log(`[IPC] Backlink re-indexing complete for note ${noteId}`);
    }

    // Extract and update tags if content was provided
    if (contentText !== undefined) {
      try {
        await syncNoteIndexes(database, noteId, contentText);
      } catch (err) {
        ctx.logger.error(
          `[IPC] Failed to update tags/links for note ${noteId}`,
          err instanceof Error ? err : undefined
        );
      }
    }

    // Include modified timestamp so note list can update ordering
    broadcastToAll('note.modified', {
      noteId,
      title: resolvedTitle,
      modified: updates.modified,
      ...(updates.contentPreview !== undefined && { contentPreview: updates.contentPreview }),
    });
    emitLocalEvent(
      ctx.eventBus,
      'note.modified',
      { type: 'note', id: noteId },
      { title: resolvedTitle }
    );

    // If this note is a task, also broadcast task.modified so kanban/project views update
    if (contentChanged) {
      try {
        const taskRepo = (database as SqliteDatabase).getTaskRepository();
        const task = await taskRepo.getTask(noteId);
        if (task) {
          broadcastToAll('task.modified', { task });
          // Also broadcast legacy colon-syntax channel so renderer hooks update live
          broadcastToAll('task:updated', { task, projectId: task.projectId });
          emitLocalEvent(
            ctx.eventBus,
            'task.modified',
            { type: 'task', id: noteId },
            { title: resolvedTitle }
          );
        }
      } catch {
        // Not a task or task repo unavailable — that's fine
      }
    }
  };
}
