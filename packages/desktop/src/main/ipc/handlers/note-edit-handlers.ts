/**
 * Note Edit Handlers
 *
 * IPC handlers for note editing and organization operations:
 * duplicate, togglePin, move, moveToSD, updateTitle
 */

import { ipcMain, type IpcMainInvokeEvent, BrowserWindow } from 'electron';
import * as Y from 'yjs';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { HandlerContext } from './types';
import type { NoteCache, UUID } from '@notecove/shared';
import {
  extractTags,
  extractLinks,
  extractSnippet,
  resolveLinks,
  ImageStorage,
  MediaStorage,
  generateBase32Id,
  SyncDirectoryStructure,
} from '@notecove/shared';
import { extractImageReferencesFromXmlFragment } from '../../image-cleanup-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { parseMediaRef, createMediaRef } from './media-handlers';

/**
 * Register all note edit IPC handlers
 */
export function registerNoteEditHandlers(ctx: HandlerContext): void {
  ipcMain.handle('note:duplicate', handleDuplicateNote(ctx));
  ipcMain.handle('note:togglePin', handleTogglePinNote(ctx));
  ipcMain.handle('note:move', handleMoveNote(ctx));
  ipcMain.handle('note:moveToSD', handleMoveNoteToSD(ctx));
  ipcMain.handle('note:updateTitle', handleUpdateTitle(ctx));
}

/**
 * Unregister all note edit IPC handlers
 */
export function unregisterNoteEditHandlers(): void {
  ipcMain.removeHandler('note:duplicate');
  ipcMain.removeHandler('note:togglePin');
  ipcMain.removeHandler('note:move');
  ipcMain.removeHandler('note:moveToSD');
  ipcMain.removeHandler('note:updateTitle');
}

// =============================================================================
// Handler Factories
// =============================================================================

function handleDuplicateNote(ctx: HandlerContext) {
  return async (_event: IpcMainInvokeEvent, sourceNoteId: string): Promise<string> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const sourceNote = await database.getNote(sourceNoteId);
    if (!sourceNote) {
      throw new Error(`Source note ${sourceNoteId} not found`);
    }

    const newNoteId = generateBase32Id();

    let sourceDoc = crdtManager.getDocument(sourceNoteId);
    const wasSourceLoaded = sourceDoc != null;

    if (!wasSourceLoaded) {
      await crdtManager.loadNote(sourceNoteId, sourceNote.sdId);
      sourceDoc = crdtManager.getDocument(sourceNoteId);
    }

    if (!sourceDoc) {
      throw new Error(`Failed to load CRDT document for source note ${sourceNoteId}`);
    }

    const sourceState = Y.encodeStateAsUpdate(sourceDoc);

    await crdtManager.loadNote(newNoteId, sourceNote.sdId);

    const newDoc = crdtManager.getDocument(newNoteId);
    if (!newDoc) {
      throw new Error(`Failed to get CRDT document for new note ${newNoteId}`);
    }

    Y.applyUpdate(newDoc, sourceState);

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

    // Rewrite media references: notes_{sourceNoteId}_{attachmentId} → notes_{newNoteId}_{attachmentId}
    rewriteMediaReferences(contentFragment, sourceNoteId, newNoteId);

    const now = Date.now();
    const newNoteDoc = crdtManager.getNoteDoc(newNoteId);
    if (newNoteDoc) {
      newNoteDoc.initializeNote({
        id: newNoteId,
        created: now,
        modified: now,
        sdId: sourceNote.sdId,
        folderId: sourceNote.folderId,
        deleted: false,
        pinned: false,
        // Task fields (not a task by default)
        isTask: false,
        projectId: null,
        stateId: null,
        priority: null,
        typeId: null,
        color: null,
        parentTaskId: null,
        boardPositions: null,
      });
    }

    // Initialize filesystem directories and copy attachments
    const sd = await database.getStorageDir(sourceNote.sdId);
    if (sd) {
      const fsAdapter = new NodeFileSystemAdapter();
      const sdStructure = new SyncDirectoryStructure(fsAdapter, {
        id: sd.id,
        path: sd.path,
        label: sd.name,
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

    const duplicateTitle = sourceNote.title.startsWith('Copy of ')
      ? sourceNote.title
      : `Copy of ${sourceNote.title}`;

    const duplicateContentText = sourceNote.contentText.startsWith('Copy of ')
      ? sourceNote.contentText
      : `Copy of ${sourceNote.contentText}`;
    const duplicateContentPreview = sourceNote.contentPreview.startsWith('Copy of ')
      ? sourceNote.contentPreview
      : `Copy of ${sourceNote.contentPreview}`;

    await database.upsertNote({
      id: newNoteId,
      title: duplicateTitle,
      sdId: sourceNote.sdId,
      folderId: sourceNote.folderId,
      created: now,
      modified: now,
      deleted: false,
      pinned: false,
      contentPreview: duplicateContentPreview,
      contentText: duplicateContentText,
    });

    if (!wasSourceLoaded) {
      await crdtManager.unloadNote(sourceNoteId);
    }

    broadcastToAll('note:created', {
      sdId: sourceNote.sdId,
      noteId: newNoteId,
      folderId: sourceNote.folderId,
    });

    return newNoteId;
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

    broadcastToAll('note:pinned', { noteId, pinned: newPinned });
  };
}

function handleMoveNote(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    newFolderId: string | null
  ): Promise<void> => {
    const { crdtManager, database, broadcastToAll } = ctx;

    const note = await database.getNote(noteId);
    if (!note) {
      throw new Error(`Note ${noteId} not found`);
    }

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
        console.error(`[Note] Failed to load NoteDoc for ${noteId}`);
      }
    }

    await database.upsertNote({
      ...note,
      folderId: newFolderId,
      modified: Date.now(),
    });

    broadcastToAll('note:moved', { noteId, oldFolderId: note.folderId, newFolderId });
  };
}

function handleMoveNoteToSD(ctx: HandlerContext) {
  return async (
    _event: IpcMainInvokeEvent,
    noteId: string,
    sourceSdId: string,
    targetSdId: string,
    targetFolderId: string | null,
    conflictResolution: 'replace' | 'keepBoth' | null
  ): Promise<void> => {
    const { crdtManager, database, noteMoveManager, broadcastToAll } = ctx;

    const sourceNote = await database.getNote(noteId);
    if (sourceNote?.sdId !== sourceSdId) {
      throw new Error(`Note ${noteId} not found in source SD ${sourceSdId}`);
    }

    const targetNotes = await database.getNotesBySd(targetSdId);
    const existingNote = targetNotes.find((n) => n.id === noteId);
    const hasConflict = existingNote !== undefined && !existingNote.deleted;

    if (hasConflict && !conflictResolution) {
      throw new Error('Note already exists in target SD');
    }

    // Handle 'keepBoth' with legacy code path
    if (hasConflict && conflictResolution === 'keepBoth') {
      await moveNoteToSD_Legacy(ctx, noteId, sourceSdId, targetSdId, targetFolderId, sourceNote);
      return;
    }

    // Handle 'replace' by deleting existing
    if (hasConflict && conflictResolution === 'replace') {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
      await (database as any).adapter.exec('DELETE FROM notes WHERE id = ? AND sd_id = ?', [
        noteId,
        targetSdId,
      ]);
      console.log('[IPC] Deleted existing note from target SD for replace:', {
        noteId,
        targetSdId,
      });
    }

    const sourceSD = await database.getStorageDir(sourceSdId);
    const targetSD = await database.getStorageDir(targetSdId);

    if (!sourceSD?.uuid) {
      throw new Error(`Source SD ${sourceSdId} not found or missing UUID`);
    }
    if (!targetSD?.uuid) {
      throw new Error(`Target SD ${targetSdId} not found or missing UUID`);
    }

    // Copy images BEFORE moving the note (atomic: fail if any image can't be copied)
    await copyNoteImages(ctx, noteId, sourceSdId, targetSdId, sourceSD.path, targetSD.path);

    const moveId = await noteMoveManager.initiateMove({
      noteId,
      sourceSdUuid: sourceSD.uuid,
      targetSdUuid: targetSD.uuid,
      targetFolderId,
      sourceSdPath: sourceSD.path,
      targetSdPath: targetSD.path,
      instanceId: '',
    });

    const result = await noteMoveManager.executeMove(moveId);

    if (!result.success) {
      throw new Error(result.error ?? 'Move failed');
    }

    await crdtManager.recordMoveActivity(noteId, targetSdId);

    broadcastToAll('note:deleted', noteId);
    broadcastToAll('note:created', {
      sdId: targetSdId,
      noteId: noteId,
      folderId: targetFolderId,
    });
  };
}

// =============================================================================
// Helper Functions
// =============================================================================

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
 * Copy all images referenced by a note from source SD to target SD.
 * This is called BEFORE moving the note to ensure atomic behavior:
 * if any image copy fails, the note move is aborted.
 *
 * @param ctx Handler context
 * @param noteId The note ID
 * @param sourceSdId Source storage directory ID
 * @param targetSdId Target storage directory ID
 * @param sourceSdPath Source storage directory path
 * @param targetSdPath Target storage directory path
 * @throws Error if any image copy fails
 */
async function copyNoteImages(
  ctx: HandlerContext,
  noteId: string,
  sourceSdId: string,
  targetSdId: string,
  sourceSdPath: string,
  targetSdPath: string
): Promise<void> {
  const { crdtManager, database } = ctx;

  // Load the note CRDT to extract image references
  let doc = crdtManager.getDocument(noteId);
  const wasLoaded = doc != null;

  if (!wasLoaded) {
    await crdtManager.loadNote(noteId, sourceSdId);
    doc = crdtManager.getDocument(noteId);
  }

  if (!doc) {
    console.log(`[IPC] Could not load CRDT for note ${noteId}, skipping image copy`);
    return;
  }

  // Extract image IDs from the note content
  const content = doc.getXmlFragment('content');
  const imageIds = extractImageReferencesFromXmlFragment(content);

  if (imageIds.length === 0) {
    console.log(`[IPC] Note ${noteId} has no images to copy`);
    if (!wasLoaded) {
      await crdtManager.unloadNote(noteId);
    }
    return;
  }

  console.log(
    `[IPC] Copying ${imageIds.length} images for note ${noteId} from SD ${sourceSdId} to ${targetSdId}`
  );

  // Copy each legacy image to the target SD (hash-based format)
  for (const imageId of imageIds) {
    // Skip ordinal-based media refs - they'll be handled by copyNoteMediaToSD
    if (imageId.startsWith('notes_') || imageId.startsWith('tasks_')) {
      console.log(
        `[IPC] Skipping ordinal-based mediaRef ${imageId} - will be copied with media folder`
      );
      continue;
    }

    const result = await copyImageToSD(
      database,
      sourceSdId,
      targetSdId,
      imageId,
      sourceSdPath,
      targetSdPath
    );

    if (!result.success && !result.alreadyExists) {
      // Image copy failed - abort the move
      if (!wasLoaded) {
        await crdtManager.unloadNote(noteId);
      }
      throw new Error(`Failed to copy image ${imageId}: ${result.error}`);
    }

    if (result.alreadyExists) {
      console.log(`[IPC] Image ${imageId} already exists in target SD ${targetSdId}`);
    } else {
      console.log(`[IPC] Copied image ${imageId} to target SD ${targetSdId}`);
    }
  }

  // Phase 12.3: Also copy ordinal-based media for this note
  await copyNoteMediaToSD(noteId, sourceSdId, targetSdId, sourceSdPath, targetSdPath);

  // Unload the note if we loaded it
  if (!wasLoaded) {
    await crdtManager.unloadNote(noteId);
  }
}

/**
 * Copy a single image from source SD to target SD.
 * Handles deduplication: if image already exists in target, returns success with alreadyExists flag.
 */
async function copyImageToSD(
  database: HandlerContext['database'],
  sourceSdId: string,
  targetSdId: string,
  imageId: string,
  sourceSdPath: string,
  targetSdPath: string
): Promise<{ success: boolean; alreadyExists?: boolean; error?: string }> {
  // Check if image already exists in target SD (in database cache)
  const existingImage = await database.getImage(imageId);
  if (existingImage?.sdId === targetSdId) {
    return { success: true, alreadyExists: true };
  }

  // Look for the source image file
  const sourceMediaPath = path.join(sourceSdPath, 'media');
  let sourceFilePath: string | null = null;
  let mimeType = existingImage?.mimeType;

  try {
    const files = await fs.readdir(sourceMediaPath);
    for (const file of files) {
      if (file.startsWith(imageId)) {
        sourceFilePath = path.join(sourceMediaPath, file);
        if (!mimeType) {
          const ext = file.split('.').pop()?.toLowerCase();
          mimeType = ImageStorage.getMimeTypeFromExtension(ext ?? '') ?? 'image/png';
        }
        break;
      }
    }
  } catch {
    // Media directory doesn't exist or can't be read
  }

  if (!sourceFilePath) {
    console.log(`[IPC] Source image file not found: ${imageId} in SD ${sourceSdId}`);
    return { success: false, error: 'Source image not found' };
  }

  // Read source image data
  let imageData: Buffer;
  try {
    imageData = await fs.readFile(sourceFilePath);
  } catch (err) {
    console.log(`[IPC] Failed to read source image: ${sourceFilePath}`, err);
    return { success: false, error: 'Failed to read source image' };
  }

  // Create target SD structure and save image
  const fsAdapter = new NodeFileSystemAdapter();
  const targetSdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: targetSdId,
    path: targetSdPath,
    label: 'Target SD',
  });
  const targetImageStorage = new ImageStorage(fsAdapter, targetSdStructure);

  // Save with the same imageId
  const filename = `${imageId}.${ImageStorage.getExtensionFromMimeType(mimeType ?? 'image/png')}`;
  const targetPath = path.join(targetSdPath, 'media', filename);

  // Ensure media directory exists
  await targetImageStorage.initializeMediaDir();

  // Write the file
  await fs.writeFile(targetPath, imageData);

  // Add to database cache for target SD
  await database.upsertImage({
    id: imageId,
    sdId: targetSdId,
    filename,
    mimeType: mimeType ?? 'image/png',
    width: existingImage?.width ?? null,
    height: existingImage?.height ?? null,
    size: imageData.length,
    created: Date.now(),
  });

  return { success: true };
}

/**
 * Copy ordinal-based media for a note from source SD to target SD.
 * Phase 12.3: This copies the entire media/notes/{first}/{second}/{noteId}/ folder.
 *
 * @param noteId The note ID
 * @param sourceSdId Source storage directory ID
 * @param targetSdId Target storage directory ID
 * @param sourceSdPath Source storage directory path
 * @param targetSdPath Target storage directory path
 */
async function copyNoteMediaToSD(
  noteId: string,
  sourceSdId: string,
  targetSdId: string,
  sourceSdPath: string,
  targetSdPath: string
): Promise<void> {
  const fsAdapter = new NodeFileSystemAdapter();

  // Create MediaStorage for source and target
  const sourceSdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: sourceSdId,
    path: sourceSdPath,
    label: 'Source SD',
  });
  const sourceMediaStorage = new MediaStorage(fsAdapter, sourceSdStructure);

  const targetSdStructure = new SyncDirectoryStructure(fsAdapter, {
    id: targetSdId,
    path: targetSdPath,
    label: 'Target SD',
  });
  const targetMediaStorage = new MediaStorage(fsAdapter, targetSdStructure);

  // List all media for this note in the source SD
  const mediaList = await sourceMediaStorage.listMedia('note', noteId);

  if (mediaList.length === 0) {
    console.log(`[IPC] Note ${noteId} has no ordinal-based media to copy`);
    return;
  }

  console.log(
    `[IPC] Copying ${mediaList.length} ordinal-based media files for note ${noteId} from SD ${sourceSdId} to ${targetSdId}`
  );

  // Copy each media file
  for (const media of mediaList) {
    try {
      // Read media data from source
      const data = await sourceMediaStorage.readMedia(
        'note',
        noteId,
        media.attachmentId,
        media.mimeType
      );
      if (!data) {
        console.warn(
          `[IPC] Could not read media attachmentId=${media.attachmentId} for note ${noteId}, skipping`
        );
        continue;
      }

      // Read metadata from source
      const metadata = await sourceMediaStorage.readMediaMetadata(
        'note',
        noteId,
        media.attachmentId
      );
      const originalFilename = metadata?.filename ?? `image_${media.attachmentId}`;

      // Save to target with the same attachmentId (preserves mediaRef)
      // Phase 8: Use attachmentId (which is the ordinal string for legacy media)
      await targetMediaStorage.saveMedia(
        'note',
        noteId,
        data,
        media.mimeType,
        originalFilename,
        media.attachmentId // Preserve the original attachment ID
      );

      console.log(`[IPC] Copied media attachmentId=${media.attachmentId} for note ${noteId}`);
    } catch (err) {
      console.error(
        `[IPC] Failed to copy media attachmentId=${media.attachmentId} for note ${noteId}:`,
        err
      );
      throw new Error(
        `Failed to copy media attachmentId=${media.attachmentId} for note ${noteId}: ${err instanceof Error ? err.message : 'Unknown error'}`
      );
    }
  }

  console.log(`[IPC] Successfully copied ${mediaList.length} media files for note ${noteId}`);
}

async function moveNoteToSD_Legacy(
  ctx: HandlerContext,
  noteId: string,
  sourceSdId: string,
  targetSdId: string,
  targetFolderId: string | null,
  sourceNote: NoteCache
): Promise<void> {
  const { database, broadcastToAll } = ctx;

  const targetNoteId: string = generateBase32Id();

  // Get SD paths for image copy
  const sourceSD = await database.getStorageDir(sourceSdId);
  const targetSD = await database.getStorageDir(targetSdId);
  if (!sourceSD || !targetSD) {
    throw new Error('Source or target SD not found');
  }

  // Copy images BEFORE copying CRDT files (atomic: fail if any image can't be copied)
  await copyNoteImages(ctx, noteId, sourceSdId, targetSdId, sourceSD.path, targetSD.path);

  await copyNoteCRDTFiles(ctx, noteId, sourceSdId, targetNoteId, targetSdId);

  // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
  await (database as any).adapter.exec('BEGIN TRANSACTION');

  try {
    await database.upsertNote({
      id: targetNoteId,
      title: sourceNote.title,
      sdId: targetSdId,
      folderId: targetFolderId,
      created: sourceNote.created,
      modified: Date.now(),
      deleted: false,
      pinned: sourceNote.pinned,
      contentPreview: sourceNote.contentPreview,
      contentText: sourceNote.contentText,
    });
    console.log('[IPC] Created note in target SD:', {
      targetNoteId,
      targetSdId,
      targetFolderId,
      title: sourceNote.title,
    });

    await database.deleteNote(noteId);
    console.log('[IPC] Permanently deleted note from source SD:', {
      noteId,
      sourceSdId,
    });

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
    await (database as any).adapter.exec('COMMIT');
  } catch (err) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any
    await (database as any).adapter.exec('ROLLBACK');
    throw err;
  }

  broadcastToAll('note:deleted', noteId);
  broadcastToAll('note:created', {
    sdId: targetSdId,
    noteId: targetNoteId,
    folderId: targetFolderId,
  });
}

async function copyNoteCRDTFiles(
  ctx: HandlerContext,
  sourceNoteId: string,
  sourceSdId: string,
  targetNoteId: string,
  targetSdId: string
): Promise<void> {
  const { database } = ctx;

  console.log('[IPC] Copying CRDT files:', {
    sourceNoteId,
    sourceSdId,
    targetNoteId,
    targetSdId,
  });

  try {
    const sourceSD = await database.getStorageDir(sourceSdId);
    const targetSD = await database.getStorageDir(targetSdId);

    if (!sourceSD) {
      throw new Error(`Source SD ${sourceSdId} not found`);
    }
    if (!targetSD) {
      throw new Error(`Target SD ${targetSdId} not found`);
    }

    const sourceNoteDir = path.join(sourceSD.path, 'notes', sourceNoteId);
    const targetNoteDir = path.join(targetSD.path, 'notes', targetNoteId);

    try {
      await fs.access(sourceNoteDir);
      await copyDirectoryRecursive(sourceNoteDir, targetNoteDir);
      console.log('[IPC] Successfully copied CRDT files from', sourceNoteDir, 'to', targetNoteDir);
    } catch {
      console.warn(`[IPC] Source note directory not found: ${sourceNoteDir}`);
    }
  } catch (err) {
    console.error('[IPC] Failed to copy CRDT files:', err);
    throw err;
  }
}

async function copyDirectoryRecursive(source: string, destination: string): Promise<void> {
  await fs.mkdir(destination, { recursive: true });

  const entries = await fs.readdir(source, { withFileTypes: true });

  for (const entry of entries) {
    const sourcePath = path.join(source, entry.name);
    const destPath = path.join(destination, entry.name);

    if (entry.isDirectory()) {
      await copyDirectoryRecursive(sourcePath, destPath);
    } else {
      await fs.copyFile(sourcePath, destPath);
    }
  }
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
      console.error(`[IPC] Note ${noteId} not found in database`);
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

      for (const backlinkId of backlinkIds) {
        try {
          const backlinkNote = await database.getNote(backlinkId);
          if (!backlinkNote) {
            console.warn(`[IPC] Backlink note ${backlinkId} not found, skipping`);
            continue;
          }

          // Re-extract snippet from contentText and resolve links with updated title
          const backlinkPreview = extractSnippet(backlinkNote.contentText, 200);
          const resolvedBacklinkPreview = await resolveLinks(backlinkPreview, linkResolver);

          // Also resolve title if it contains links
          const resolvedBacklinkTitle = await resolveLinks(backlinkNote.title, linkResolver);

          // Update backlink note with resolved preview and title
          await database.upsertNote({
            ...backlinkNote,
            title: resolvedBacklinkTitle,
            contentPreview: resolvedBacklinkPreview,
          });

          // Notify UI that this backlink's preview has changed
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('note:title-updated', {
              noteId: backlinkId,
              title: resolvedBacklinkTitle,
              modified: backlinkNote.modified,
              contentPreview: resolvedBacklinkPreview,
            });
          }

          console.log(`[IPC] Re-indexed backlink ${backlinkId}`);
        } catch (err) {
          console.error(`[IPC] Failed to re-index backlink ${backlinkId}:`, err);
        }
      }

      console.log(`[IPC] Backlink re-indexing complete for note ${noteId}`);
    }

    // Extract and update tags if content was provided
    if (contentText !== undefined) {
      try {
        const tags = extractTags(contentText);
        console.log(`[IPC] Extracted ${tags.length} tags from note ${noteId}:`, tags);

        const existingTags = await database.getTagsForNote(noteId);
        const existingTagsMap = new Map(existingTags.map((t) => [t.name.toLowerCase(), t]));
        const newTagNames = new Set(tags);

        const tagsToRemove = existingTags.filter((tag) => !newTagNames.has(tag.name.toLowerCase()));
        const tagsToAdd = tags.filter((tagName) => !existingTagsMap.has(tagName));

        for (const tag of tagsToRemove) {
          console.log(`[IPC] Removing tag ${tag.name} from note ${noteId}`);
          await database.removeTagFromNote(noteId, tag.id);
        }

        for (const tagName of tagsToAdd) {
          let tag = await database.getTagByName(tagName);
          if (!tag) {
            console.log(`[IPC] Creating new tag: ${tagName}`);
            tag = await database.createTag(tagName);
          }
          console.log(`[IPC] Adding tag ${tag.name} to note ${noteId}`);
          await database.addTagToNote(noteId, tag.id);
        }

        console.log(`[IPC] Tags updated successfully for note ${noteId}`);

        // Extract and update inter-note links
        const links = extractLinks(contentText);
        console.log(`[IPC] Extracted ${links.length} inter-note links from note ${noteId}`);

        const existingLinks: UUID[] = await database.getLinksFromNote(noteId);
        const existingLinksSet = new Set<UUID>(existingLinks);
        const newLinksSet = new Set<UUID>(links);

        const linksToRemove: UUID[] = existingLinks.filter((linkId) => !newLinksSet.has(linkId));
        const linksToAdd: UUID[] = links.filter((linkId) => !existingLinksSet.has(linkId));

        for (const linkId of linksToRemove) {
          console.log(`[IPC] Removing link ${noteId} -> ${linkId}`);
          await database.removeLink(noteId, linkId);
        }

        for (const linkId of linksToAdd) {
          console.log(`[IPC] Adding link ${noteId} -> ${linkId}`);
          await database.addLink(noteId, linkId);
        }

        console.log(`[IPC] Links updated successfully for note ${noteId}`);

        // Verify links were stored
        const verifyLinks = await database.getLinksFromNote(noteId);
        console.log(
          `[IPC] Verification: Note ${noteId} now has ${verifyLinks.length} outgoing links:`,
          verifyLinks
        );
      } catch (err) {
        console.error(`[IPC] Failed to update tags/links for note ${noteId}:`, err);
      }
    }

    // Include modified timestamp so note list can update ordering
    broadcastToAll('note:title-updated', {
      noteId,
      title: resolvedTitle,
      modified: updates.modified,
    });
  };
}
