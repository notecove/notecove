/**
 * Note Edit Handlers
 *
 * IPC handlers for note editing and organization operations:
 * duplicate, togglePin, move, updateTitle
 */

import { ipcMain, type IpcMainInvokeEvent, BrowserWindow } from 'electron';
import * as Y from 'yjs';
import type { HandlerContext } from './types';
import type { UUID } from '@notecove/shared';
import {
  extractTags,
  extractLinks,
  extractTaskLinks,
  extractSnippet,
  resolveLinks,
  MediaStorage,
  generateBase32Id,
  SyncDirectoryStructure,
} from '@notecove/shared';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { parseMediaRef, createMediaRef } from './media-handlers';

/**
 * Register all note edit IPC handlers
 */
export function registerNoteEditHandlers(ctx: HandlerContext): void {
  ipcMain.handle('note:duplicate', handleDuplicateNote(ctx));
  ipcMain.handle('note:togglePin', handleTogglePinNote(ctx));
  ipcMain.handle('note:move', handleMoveNote(ctx));
  ipcMain.handle('note:updateTitle', handleUpdateTitle(ctx));
  ipcMain.handle('note:updateListPosition', handleUpdateListPosition(ctx));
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

    await crdtManager.loadNote(newNoteId, destSdId);

    const newDoc = crdtManager.getDocument(newNoteId);
    if (!newDoc) {
      throw new Error(`Failed to get CRDT document for new note ${newNoteId}`);
    }

    try {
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
      const newNoteDoc = crdtManager.getNoteDoc(newNoteId);
      if (newNoteDoc) {
        newNoteDoc.initializeNote({
          id: newNoteId,
          title: null, // Title will be extracted from content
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
          color: null,
          parentTaskId: null,
          boardPositions: null,
          listPosition: null,
        });
      }

      // Initialize filesystem directories and copy attachments
      const sourceSd = await database.getStorageDir(sourceNote.sdId);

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
        sdId: destSdId,
        folderId: destFolderId,
        created: now,
        modified: now,
        deleted: false,
        pinned: false,
        contentPreview: duplicateContentPreview,
        contentText: duplicateContentText,
      });

      broadcastToAll('note:created', {
        sdId: destSdId,
        noteId: newNoteId,
        folderId: destFolderId,
      });

      return newNoteId;
    } catch (error) {
      // Clean up the newly created CRDT document on failure
      await crdtManager.unloadNote(newNoteId);
      throw error;
    } finally {
      if (!wasSourceLoaded) {
        await crdtManager.unloadNote(sourceNoteId);
      }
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

        // Extract and update task links
        const taskLinks = extractTaskLinks(contentText);
        const existingTaskLinks: UUID[] = await database.getTaskLinksFromNote(noteId);
        const existingTaskLinksSet = new Set<UUID>(existingTaskLinks);
        const newTaskLinksSet = new Set<UUID>(taskLinks);

        const taskLinksToRemove = existingTaskLinks.filter((id) => !newTaskLinksSet.has(id));
        const taskLinksToAdd = taskLinks.filter((id) => !existingTaskLinksSet.has(id));

        for (const taskId of taskLinksToRemove) {
          await database.removeTaskLink(noteId, taskId);
        }
        for (const taskId of taskLinksToAdd) {
          await database.addTaskLink(noteId, taskId);
        }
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
