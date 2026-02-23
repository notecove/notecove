/**
 * SD Watcher Callback Factories
 *
 * Factory functions to create activity and deletion sync callbacks.
 * These are extracted from SDWatcherManager to reduce complexity.
 */

import { BrowserWindow } from 'electron';
import { join } from 'path';
import { existsSync } from 'fs';
import { rm } from 'fs/promises';
import * as Y from 'yjs';
import type { Database } from '@notecove/shared';
import type { SqliteDatabase } from './database';
import {
  extractTitleFromDoc,
  extractTextAndSnippet,
  extractSnippet,
  extractLinks,
  extractTaskLinks,
  resolveLinks,
  getShardedPath,
  type ActivitySyncCallbacks,
  type ActivityItemType,
  type DeletionSyncCallbacks,
  type UUID,
} from '@notecove/shared';
import type { CRDTManager } from './crdt';
import { getSyncMetrics } from './telemetry/sync-metrics';

export interface ActivityCallbackContext {
  sdId: string;
  sdPath: string;
  crdtManager: CRDTManager;
  database: Database;
  /** Optional callback to hand off to polling group when fast path times out */
  addToPollingGroup?: (
    itemId: string,
    sdId: string,
    expectedSequences: Map<string, number>
  ) => void;
  /** Optional max delay for fast path (default 60s) */
  fastPathMaxDelayMs?: number;
}

export interface DeletionCallbackContext {
  sdId: string;
  crdtManager: CRDTManager;
  database: Database;
}

/**
 * Create activity sync callbacks for a storage directory
 */
export function createActivitySyncCallbacks(
  context: ActivityCallbackContext
): ActivitySyncCallbacks {
  const { sdId, sdPath, crdtManager, database, addToPollingGroup, fastPathMaxDelayMs } = context;

  return {
    reloadNote: async (noteId: string, sdIdFromSync: string) => {
      // Debug: broadcast that we're attempting to reload
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('test:activity-watcher-debug', {
          sdId,
          filename: 'reloadNote',
          reason: 'reload-attempt',
          noteId,
        });
      }

      try {
        const existingNote = await database.getNote(noteId);

        if (!existingNote) {
          // Note created in another instance
          // Debug: broadcast that note doesn't exist
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('test:activity-watcher-debug', {
              sdId,
              filename: 'reloadNote',
              reason: 'note-not-exists',
              noteId,
            });
          }

          await crdtManager.loadNote(noteId, sdIdFromSync);

          // Extract metadata and insert into database
          const noteDoc = crdtManager.getNoteDoc(noteId);
          const doc = crdtManager.getDocument(noteId);
          if (!doc) {
            console.error(`[ActivitySync] Failed to get document for note ${noteId}`);
            // Debug: broadcast load failure
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('test:activity-watcher-debug', {
                sdId,
                filename: 'reloadNote',
                reason: 'doc-load-failed',
                noteId,
              });
            }
            return;
          }

          const crdtMetadata = noteDoc?.getMetadata();
          const folderId = crdtMetadata?.folderId ?? null;

          // Extract text content for caching
          const content = doc.getXmlFragment('content');

          // Debug: broadcast content length
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('test:activity-watcher-debug', {
              sdId,
              filename: 'reloadNote',
              reason: 'content-length',
              noteId,
              contentLength: content.length,
            });
          }

          // Skip empty notes to prevent importing blank/incomplete notes
          // This prevents spurious blank notes appearing on startup
          //
          // IMPORTANT: Throw an error instead of returning, so pollAndReload
          // can retry with exponential backoff
          if (content.length === 0) {
            console.log(
              `[ActivitySync] Note ${noteId} has no content - file may be incomplete, will retry`
            );
            // Debug: broadcast empty note
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('test:activity-watcher-debug', {
                sdId,
                filename: 'reloadNote',
                reason: 'empty-note-retrying',
                noteId,
              });
            }
            // Unload the note since we're not importing it
            await crdtManager.unloadNote(noteId);
            throw new Error('Note is incomplete - content is empty');
          }

          const { contentText, contentPreview } = extractTextAndSnippet(content, 200);

          // Extract title and strip any HTML/XML tags
          let newNoteTitle = extractTitleFromDoc(doc, 'content');
          newNoteTitle = newNoteTitle.replace(/<[^>]+>/g, '').trim() || 'Untitled';

          // Resolve [[uuid]] links to [[title]] in title and preview
          const linkResolver = async (linkNoteId: string) => {
            const linkedNote = await database.getNote(linkNoteId);
            return linkedNote?.title ?? null;
          };
          const resolvedTitle = await resolveLinks(newNoteTitle, linkResolver);
          const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

          await database.upsertNote({
            id: noteId,
            title: resolvedTitle,
            sdId: sdIdFromSync,
            folderId,
            created: crdtMetadata?.created ?? Date.now(),
            modified: crdtMetadata?.modified ?? Date.now(),
            deleted: crdtMetadata?.deleted ?? false,
            pinned: crdtMetadata?.pinned ?? false,
            contentPreview: resolvedPreview,
            contentText,
          });

          // Extract and store inter-note links from content
          try {
            const links = extractLinks(contentText);
            console.log(
              `[ActivitySync] Extracted ${links.length} inter-note links from new note ${noteId}`
            );

            for (const linkId of links) {
              console.log(`[ActivitySync] Adding link ${noteId} -> ${linkId}`);
              await database.addLink(noteId, linkId);
            }

            console.log(`[ActivitySync] Links stored successfully for new note ${noteId}`);

            // Store task links
            const taskLinks = extractTaskLinks(contentText);
            for (const taskId of taskLinks) {
              await database.addTaskLink(noteId, taskId);
            }
          } catch (err) {
            console.error(`[ActivitySync] Failed to store links for new note ${noteId}:`, err);
          }

          // Broadcast to all windows
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('note:created', { sdId: sdIdFromSync, noteId, folderId });
          }

          // Debug: broadcast successful import
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('test:activity-watcher-debug', {
              sdId,
              filename: 'reloadNote',
              reason: 'note-imported',
              noteId,
              title: newNoteTitle,
            });
          }
        } else {
          // Note exists, reload and update metadata
          // First check if the note is currently loaded in memory
          const wasLoaded = crdtManager.getNoteDoc(noteId) !== undefined;

          if (wasLoaded) {
            // Note is open - sync incrementally from other instances
            // This is much faster than reloadNote() because it doesn't destroy/recreate the doc
            await crdtManager.syncFromOtherInstances(noteId, sdIdFromSync);
          } else {
            // Note is NOT open - temporarily load it to sync metadata
            // This is critical for syncing title/folder/pin changes on unopened notes
            await crdtManager.loadNote(noteId, existingNote.sdId);
          }

          // Extract updated title and metadata from the (now loaded) document
          const noteDoc = crdtManager.getNoteDoc(noteId);
          const doc = crdtManager.getDocument(noteId);
          if (doc) {
            // CRITICAL: Broadcast the updated CRDT state to all renderer windows
            // This allows TipTap editors to update their Y.Doc with the new state
            const stateUpdate = Y.encodeStateAsUpdate(doc);

            // Log actual content for debugging
            const contentFrag = doc.getXmlFragment('content');
            let debugContentText = '';
            contentFrag.forEach((item) => {
              if (item instanceof Y.XmlText) {
                debugContentText += String(item.toString());
              } else if (item instanceof Y.XmlElement) {
                item.forEach((child: unknown) => {
                  if (child instanceof Y.XmlText) {
                    debugContentText += String(child.toString());
                  }
                });
              }
            });

            console.log(
              `[ActivitySync] Broadcasting note:updated for ${noteId} (${stateUpdate.length} bytes), content: "${debugContentText.substring(0, 50)}..."`
            );
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('note:updated', noteId, stateUpdate);
            }

            const crdtMetadata = noteDoc?.getMetadata();
            // Extract title and strip any HTML/XML tags
            let newTitle = extractTitleFromDoc(doc, 'content');
            newTitle = newTitle.replace(/<[^>]+>/g, '').trim() || 'Untitled';

            // Always re-extract content from CRDT to ensure proper formatting
            // (cached contentText may have old format without proper newlines)
            const content = doc.getXmlFragment('content');
            const extracted = extractTextAndSnippet(content, 200);
            const contentText = extracted.contentText;
            const contentPreview = extracted.contentPreview;

            // Resolve [[uuid]] links to [[title]] in title and preview
            const linkResolver = async (linkNoteId: string) => {
              const linkedNote = await database.getNote(linkNoteId);
              return linkedNote?.title ?? null;
            };
            const resolvedTitle = await resolveLinks(newTitle, linkResolver);
            const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

            // Detect folder change (for note:moved event)
            const oldFolderId = existingNote.folderId;
            const newFolderId = crdtMetadata?.folderId ?? existingNote.folderId;
            const folderChanged = oldFolderId !== newFolderId;

            // Preserve deleted state from database if already deleted.
            // This prevents the sync from "undeleting" notes when CRDT writes
            // didn't complete before shutdown. Once a note is deleted locally,
            // it should stay deleted unless explicitly restored.
            const deletedState = existingNote.deleted ? true : (crdtMetadata?.deleted ?? false);

            await database.upsertNote({
              id: noteId,
              title: resolvedTitle,
              sdId: existingNote.sdId,
              folderId: newFolderId,
              created: existingNote.created,
              modified: crdtMetadata?.modified ?? Date.now(),
              deleted: deletedState,
              pinned: crdtMetadata?.pinned ?? existingNote.pinned,
              contentPreview: resolvedPreview,
              contentText,
            });

            // If title changed, re-index all backlinks to update cached link titles
            const titleChanged = existingNote.title !== resolvedTitle;
            if (titleChanged) {
              console.log(`[ActivitySync] Title changed for ${noteId}, re-indexing backlinks`);
              const backlinkIds = await database.getLinksToNote(noteId);
              console.log(`[ActivitySync] Found ${backlinkIds.length} backlinks to re-index`);

              for (const backlinkId of backlinkIds) {
                try {
                  const backlinkNote = await database.getNote(backlinkId);
                  if (!backlinkNote) {
                    console.warn(`[ActivitySync] Backlink note ${backlinkId} not found, skipping`);
                    continue;
                  }

                  // Re-extract snippet from contentText and resolve links with updated title
                  const backlinkPreview = extractSnippet(backlinkNote.contentText, 200);
                  const resolvedBacklinkPreview = await resolveLinks(backlinkPreview, linkResolver);

                  // Also resolve title if it contains links
                  const resolvedBacklinkTitle = await resolveLinks(
                    backlinkNote.title,
                    linkResolver
                  );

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

                  console.log(`[ActivitySync] Re-indexed backlink ${backlinkId}`);
                } catch (err) {
                  console.error(`[ActivitySync] Failed to re-index backlink ${backlinkId}:`, err);
                }
              }

              console.log(`[ActivitySync] Backlink re-indexing complete for note ${noteId}`);
            }

            // Extract and update inter-note links from content
            try {
              const links = extractLinks(contentText);
              console.log(
                `[ActivitySync] Extracted ${links.length} inter-note links from note ${noteId}`
              );

              const existingLinks: UUID[] = await database.getLinksFromNote(noteId);
              const existingLinksSet = new Set<UUID>(existingLinks);
              const newLinksSet = new Set<UUID>(links);

              const linksToRemove: UUID[] = existingLinks.filter(
                (linkId) => !newLinksSet.has(linkId)
              );
              const linksToAdd: UUID[] = links.filter((linkId) => !existingLinksSet.has(linkId));

              for (const linkId of linksToRemove) {
                console.log(`[ActivitySync] Removing link ${noteId} -> ${linkId}`);
                await database.removeLink(noteId, linkId);
              }

              for (const linkId of linksToAdd) {
                console.log(`[ActivitySync] Adding link ${noteId} -> ${linkId}`);
                await database.addLink(noteId, linkId);
              }

              console.log(`[ActivitySync] Links updated successfully for note ${noteId}`);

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
              console.error(`[ActivitySync] Failed to update links for note ${noteId}:`, err);
            }

            // Broadcast title update to all windows (include modified for list reordering)
            const syncedModified = crdtMetadata?.modified ?? Date.now();
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('note:title-updated', {
                noteId,
                title: resolvedTitle,
                modified: syncedModified,
                contentPreview: resolvedPreview,
              });
            }

            // Broadcast folder change if folderId changed (synced from another instance)
            if (folderChanged) {
              console.log(
                `[ActivitySync] Note ${noteId} folder changed: ${oldFolderId} -> ${newFolderId}`
              );
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('note:moved', { noteId, oldFolderId, newFolderId });
              }
            }

            // If note wasn't originally loaded, unload it to free memory
            // Keep notes that were already open (user is editing them)
            if (!wasLoaded) {
              await crdtManager.unloadNote(noteId);
            }
          }
        }
      } catch (error) {
        console.error(`[ActivitySync] Error in reloadNote callback:`, error);
        // Debug: broadcast error
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send('test:activity-watcher-debug', {
            sdId,
            filename: 'reloadNote',
            reason: 'reload-error',
            noteId,
            error: String(error),
          });
        }
        // Re-throw the error so pollAndReload can handle it
        throw error;
      }
    },
    reloadItem: async (itemType: ActivityItemType, itemId: string, sdIdFromSync: string) => {
      // Handle different item types
      if (itemType === 'note') {
        // Delegate to reloadNote for backward compatibility
        // This is done inline to avoid circular reference with the callback object
        // The full reloadNote logic is above
        const existingNote = await database.getNote(itemId);
        if (!existingNote) {
          // Note created in another instance - load and import
          await crdtManager.loadNote(itemId, sdIdFromSync);
          const noteDoc = crdtManager.getNoteDoc(itemId);
          const doc = crdtManager.getDocument(itemId);
          if (!doc) {
            console.error(`[ActivitySync] Failed to get document for note ${itemId}`);
            return;
          }
          const crdtMetadata = noteDoc?.getMetadata();
          const folderId = crdtMetadata?.folderId ?? null;
          const content = doc.getXmlFragment('content');
          if (content.length === 0) {
            await crdtManager.unloadNote(itemId);
            throw new Error('Note is incomplete - content is empty');
          }
          const { contentText, contentPreview } = extractTextAndSnippet(content, 200);
          let newNoteTitle = extractTitleFromDoc(doc, 'content');
          newNoteTitle = newNoteTitle.replace(/<[^>]+>/g, '').trim() || 'Untitled';
          const linkResolver = async (linkNoteId: string) => {
            const linkedNote = await database.getNote(linkNoteId);
            return linkedNote?.title ?? null;
          };
          const resolvedTitle = await resolveLinks(newNoteTitle, linkResolver);
          const resolvedPreview = await resolveLinks(contentPreview, linkResolver);
          const isDeleted = crdtMetadata?.deleted ?? false;
          await database.upsertNote({
            id: itemId,
            title: resolvedTitle,
            sdId: sdIdFromSync,
            folderId,
            created: crdtMetadata?.created ?? Date.now(),
            modified: crdtMetadata?.modified ?? Date.now(),
            deleted: isDeleted,
            pinned: crdtMetadata?.pinned ?? false,
            contentPreview: resolvedPreview,
            contentText,
          });
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('note:created', {
              sdId: sdIdFromSync,
              noteId: itemId,
              folderId,
            });
          }
          // If note was created already deleted, also broadcast deleted event
          // so the Recently Deleted view can show it
          if (isDeleted) {
            console.log(`[ActivitySync] New note ${itemId} synced as already deleted`);
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('note:deleted', {
                noteId: itemId,
                folderId,
              });
            }
          }
        } else {
          // Note exists - reload and update
          const wasLoaded = crdtManager.getNoteDoc(itemId) !== undefined;
          const wasDeletedBefore = existingNote.deleted;
          if (wasLoaded) {
            // Sync incrementally from other instances
            await crdtManager.syncFromOtherInstances(itemId);
          } else {
            await crdtManager.loadNote(itemId, existingNote.sdId);
          }
          const noteDoc = crdtManager.getNoteDoc(itemId);
          const doc = crdtManager.getDocument(itemId);
          if (doc) {
            const stateUpdate = Y.encodeStateAsUpdate(doc);
            for (const window of BrowserWindow.getAllWindows()) {
              window.webContents.send('note:updated', itemId, stateUpdate);
            }
            const crdtMetadata = noteDoc?.getMetadata();
            let newTitle = extractTitleFromDoc(doc, 'content');
            newTitle = newTitle.replace(/<[^>]+>/g, '').trim() || 'Untitled';
            const content = doc.getXmlFragment('content');
            const extracted = extractTextAndSnippet(content, 200);
            const linkResolver = async (linkNoteId: string) => {
              const linkedNote = await database.getNote(linkNoteId);
              return linkedNote?.title ?? null;
            };
            const resolvedTitle = await resolveLinks(newTitle, linkResolver);
            const resolvedPreview = await resolveLinks(extracted.contentPreview, linkResolver);
            const oldFolderId = existingNote.folderId;
            const newFolderId = crdtMetadata?.folderId ?? existingNote.folderId;
            const folderChanged = oldFolderId !== newFolderId;
            const isDeletedNow = wasDeletedBefore ? true : (crdtMetadata?.deleted ?? false);
            await database.upsertNote({
              id: itemId,
              title: resolvedTitle,
              sdId: existingNote.sdId,
              folderId: newFolderId,
              created: existingNote.created,
              modified: crdtMetadata?.modified ?? Date.now(),
              deleted: isDeletedNow,
              pinned: crdtMetadata?.pinned ?? existingNote.pinned,
              contentPreview: resolvedPreview,
              contentText: extracted.contentText,
            });

            // Broadcast appropriate event based on deleted state change
            if (!wasDeletedBefore && isDeletedNow) {
              // Note was just soft-deleted by another instance
              console.log(`[ActivitySync] Note ${itemId} was soft-deleted by another instance`);
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('note:deleted', {
                  noteId: itemId,
                  folderId: existingNote.folderId,
                });
              }
            } else {
              // Normal title/content update
              const syncedModified = crdtMetadata?.modified ?? Date.now();
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('note:title-updated', {
                  noteId: itemId,
                  title: resolvedTitle,
                  modified: syncedModified,
                  contentPreview: resolvedPreview,
                });
              }
            }

            if (folderChanged) {
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('note:moved', { noteId: itemId, oldFolderId, newFolderId });
              }
            }
            if (!wasLoaded) {
              await crdtManager.unloadNote(itemId);
            }
          }
        }
      } else if (itemType === 'task') {
        // Task reload - load task from CRDT storage and sync to database
        const taskRepo = (database as SqliteDatabase).getTaskRepository();
        const existingTask = await taskRepo.getTask(itemId);

        try {
          if (!existingTask) {
            // Task created in another instance - load and import
            console.log(`[ActivitySync] Loading new task ${itemId} from SD ${sdIdFromSync}`);
            await crdtManager.loadNote(itemId, sdIdFromSync, true); // Pass isTask=true for correct storage path

            const noteDoc = crdtManager.getNoteDoc(itemId);
            const doc = crdtManager.getDocument(itemId);
            if (!doc) {
              console.error(`[ActivitySync] Failed to get document for task ${itemId}`);
              return;
            }

            const crdtMetadata = noteDoc?.getMetadata();
            console.log(
              `[ActivitySync] Task ${itemId} metadata:`,
              JSON.stringify(crdtMetadata, null, 2)
            );
            if (!crdtMetadata?.isTask || !crdtMetadata?.projectId) {
              console.error(
                `[ActivitySync] Task ${itemId} missing required metadata (isTask or projectId)`
              );
              await crdtManager.unloadNote(itemId);
              return;
            }

            // Extract content for caching
            const content = doc.getXmlFragment('content');
            if (content.length === 0) {
              console.log(
                `[ActivitySync] Task ${itemId} has no content - file may be incomplete, will retry`
              );
              await crdtManager.unloadNote(itemId);
              throw new Error('Task is incomplete - content is empty');
            }

            const { contentText, contentPreview } = extractTextAndSnippet(content, 200);
            // Read title from CRDT metadata (tasks store title separately from content)
            const taskTitle = crdtMetadata?.title ?? 'Untitled Task';

            // Resolve [[uuid]] links
            const linkResolver = async (linkNoteId: string) => {
              const linkedNote = await database.getNote(linkNoteId);
              return linkedNote?.title ?? null;
            };
            const resolvedTitle = await resolveLinks(taskTitle, linkResolver);
            const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

            // Upsert task to database
            const syncedTask = await taskRepo.upsertTaskFromSync({
              id: itemId,
              title: resolvedTitle,
              sdId: crdtMetadata.sdId,
              folderId: crdtMetadata.folderId,
              created: crdtMetadata.created ?? Date.now(),
              modified: crdtMetadata.modified ?? Date.now(),
              deleted: crdtMetadata.deleted ?? false,
              pinned: crdtMetadata.pinned ?? false,
              contentPreview: resolvedPreview,
              contentText,
              projectId: crdtMetadata.projectId,
              stateId: crdtMetadata.stateId,
              priority: crdtMetadata.priority,
              typeId: crdtMetadata.typeId,
              color: crdtMetadata.color,
              parentTaskId: crdtMetadata.parentTaskId,
              listPosition: crdtMetadata.listPosition ?? null,
              boardPositions: crdtMetadata.boardPositions ?? null,
            });

            // Sync task relationships from CRDT to SQL
            const { blockers, discoveredFrom } = noteDoc!.getRelationships();
            await taskRepo.syncRelationshipsFromCRDT(itemId, blockers, discoveredFrom);

            if (syncedTask) {
              // Broadcast task:created event
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('task:created', {
                  sdId: sdIdFromSync,
                  taskId: itemId,
                  projectId: crdtMetadata.projectId,
                });
              }

              // If task was created already deleted, also broadcast deleted event
              // so the Recently Deleted view can show it
              if (crdtMetadata.deleted) {
                console.log(`[ActivitySync] New task ${itemId} synced as already deleted`);
                for (const window of BrowserWindow.getAllWindows()) {
                  window.webContents.send('task:deleted', {
                    taskId: itemId,
                    projectId: crdtMetadata.projectId,
                    folderId: crdtMetadata.folderId,
                  });
                }
              }
            }

            // Unload task to free memory (unless it's being displayed)
            await crdtManager.unloadNote(itemId);
          } else {
            // Task exists - reload and update
            const wasLoaded = crdtManager.getNoteDoc(itemId) !== undefined;
            const wasDeletedBefore = existingTask.deleted;

            if (wasLoaded) {
              // Sync incrementally from other instances
              await crdtManager.syncFromOtherInstances(itemId);
            } else {
              await crdtManager.loadNote(itemId, existingTask.sdId, true); // Pass isTask=true
            }

            const noteDoc = crdtManager.getNoteDoc(itemId);
            const doc = crdtManager.getDocument(itemId);
            if (doc) {
              // Send CRDT update for real-time sync (tasks are stored as notes)
              const stateUpdate = Y.encodeStateAsUpdate(doc);
              for (const window of BrowserWindow.getAllWindows()) {
                window.webContents.send('note:updated', itemId, stateUpdate);
              }

              const crdtMetadata = noteDoc?.getMetadata();
              console.log(
                `[sd-watcher-callbacks] CRDT metadata for ${itemId.substring(0, 8)}...: stateId=${crdtMetadata?.stateId ?? 'undefined'}, existingTask.stateId=${existingTask.stateId}, wasLoaded=${wasLoaded}`
              );
              // Read title from CRDT metadata (tasks store title separately from content)
              const newTitle = crdtMetadata?.title ?? 'Untitled Task';

              const content = doc.getXmlFragment('content');
              const { contentText, contentPreview } = extractTextAndSnippet(content, 200);

              const linkResolver = async (linkNoteId: string) => {
                const linkedNote = await database.getNote(linkNoteId);
                return linkedNote?.title ?? null;
              };
              const resolvedTitle = await resolveLinks(newTitle, linkResolver);
              const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

              // Determine deleted state: once deleted, stays deleted; otherwise use CRDT value
              const isDeletedNow = wasDeletedBefore ? true : (crdtMetadata?.deleted ?? false);

              // Upsert task to database
              const syncedTask = await taskRepo.upsertTaskFromSync({
                id: itemId,
                title: resolvedTitle,
                sdId: existingTask.sdId,
                folderId: crdtMetadata?.folderId ?? existingTask.folderId,
                created: existingTask.created,
                modified: crdtMetadata?.modified ?? Date.now(),
                deleted: isDeletedNow,
                pinned: crdtMetadata?.pinned ?? existingTask.pinned,
                contentPreview: resolvedPreview,
                contentText,
                projectId: existingTask.projectId,
                stateId: crdtMetadata?.stateId ?? existingTask.stateId,
                priority: crdtMetadata?.priority ?? existingTask.priority,
                typeId: crdtMetadata?.typeId ?? existingTask.typeId,
                color: crdtMetadata?.color ?? existingTask.color,
                parentTaskId: crdtMetadata
                  ? crdtMetadata.parentTaskId
                  : existingTask.parentTaskId,
                listPosition: crdtMetadata?.listPosition ?? existingTask.listPosition,
                boardPositions: crdtMetadata?.boardPositions ?? null,
              });

              if (!syncedTask) {
                console.error(`[sd-watcher-callbacks] Failed to upsert task ${itemId} from sync`);
                return;
              }

              console.log(
                `[sd-watcher-callbacks] syncedTask for ${itemId.substring(0, 8)}...: stateId=${syncedTask.stateId}, title="${syncedTask.title}"`
              );

              // Sync task relationships from CRDT to SQL
              if (noteDoc) {
                const { blockers, discoveredFrom } = noteDoc.getRelationships();
                await taskRepo.syncRelationshipsFromCRDT(itemId, blockers, discoveredFrom);
              }

              // Broadcast appropriate event based on deleted state change
              if (!wasDeletedBefore && isDeletedNow) {
                // Task was just soft-deleted by another instance
                console.log(`[ActivitySync] Task ${itemId} was soft-deleted by another instance`);
                for (const window of BrowserWindow.getAllWindows()) {
                  window.webContents.send('task:deleted', {
                    taskId: itemId,
                    projectId: existingTask.projectId,
                    folderId: existingTask.folderId,
                  });
                }
              } else if (syncedTask) {
                // Normal update - send full task object
                console.log(
                  `[sd-watcher-callbacks] Broadcasting task:updated for ${syncedTask.id.substring(0, 8)}... to ${BrowserWindow.getAllWindows().length} window(s)`
                );
                for (const window of BrowserWindow.getAllWindows()) {
                  window.webContents.send('task:updated', { task: syncedTask });
                }
              }

              if (!wasLoaded) {
                await crdtManager.unloadNote(itemId);
              }
            }
          }
        } catch (error) {
          console.error(`[ActivitySync] Error syncing task ${itemId}:`, error);
          throw error;
        }
      } else if (itemType === 'folder') {
        // Folder reload - reload the singleton folder tree CRDT
        console.log(`[ActivitySync] Reloading folder tree from SD ${sdIdFromSync}`);
        try {
          // Reload folder tree from disk, merging with existing in-memory state
          await crdtManager.reloadFolderTree(sdIdFromSync);
          // Broadcast folder tree updated event
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('folder:updated', {
              sdId: sdIdFromSync,
              operation: 'sync',
              folderId: '0',
            });
          }
        } catch (error) {
          console.error(`[ActivitySync] Error reloading folder tree:`, error);
          throw error;
        }
      } else if (itemType === 'project') {
        // Project reload - reload the singleton projects CRDT
        console.log(`[ActivitySync] Reloading projects from SD ${sdIdFromSync}`);
        try {
          // Reload projects from disk (reloadProjects handles both CRDT reload and DB sync)
          await crdtManager.reloadProjects(sdIdFromSync);
          // Broadcast project updated event
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('project:updated', { sdId: sdIdFromSync });
          }
        } catch (error) {
          console.error(`[ActivitySync] Error reloading projects:`, error);
          // Don't rethrow - log and continue
        }
      } else if (itemType === 'virtual-folder') {
        // Smart folder reload - reload the singleton smart folder CRDT
        console.log(`[ActivitySync] Reloading smart folders from SD ${sdIdFromSync}`);
        try {
          await crdtManager.reloadSmartFolders(sdIdFromSync);
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('smart-folder:updated', {
              sdId: sdIdFromSync,
              operation: 'sync',
              smartFolderId: '0',
            });
          }
        } catch (error) {
          console.error(`[ActivitySync] Error reloading smart folders:`, error);
          // Don't rethrow - log and continue
        }
      } else if (itemType === 'media-note' || itemType === 'media-task') {
        // Media files - signal that media may have been updated
        console.log(`[ActivitySync] Media update signaled for ${itemType} ${itemId}`);
        // Broadcast media updated event so UI can refresh if needed
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send('media:updated', { itemType, itemId, sdId: sdIdFromSync });
        }
      } else {
        // This should never happen, but log if it does
        // Cast to string to satisfy TypeScript (itemType is 'never' here due to exhaustive check)
        console.warn(`[ActivitySync] Unknown item type: ${itemType as string}`);
      }
    },
    getLoadedNotes: () => crdtManager.getLoadedNotes(),
    checkCRDTLogExists: async (
      itemId: string,
      instanceId: string,
      expectedSequence: number,
      itemType: ActivityItemType
    ) => {
      return crdtManager.checkCRDTLogExists(itemId, sdId, instanceId, expectedSequence, itemType);
    },
    checkNoteExists: (noteId: string) => {
      // Check if the note directory exists on disk
      // If it doesn't exist, the note was permanently deleted and we should skip syncing
      const noteDirPath = join(sdPath, 'notes', noteId);
      return Promise.resolve(existsSync(noteDirPath));
    },
    // Hand off to polling group when fast path exponential backoff times out
    ...(addToPollingGroup && {
      onHandoffToPollingGroup: (
        itemId: string,
        _callbackSdId: string,
        expectedSequences: Map<string, number>
      ) => {
        console.log(`[ActivitySync] Fast path timeout for ${itemId}, handing off to polling group`);
        addToPollingGroup(itemId, sdId, expectedSequences);
      },
    }),
    // Max delay for fast path before handing off (default 60s)
    ...(fastPathMaxDelayMs !== undefined && { fastPathMaxDelayMs }),
    metrics: {
      recordSyncSuccess: (
        latencyMs: number,
        attempts: number,
        noteId: string,
        metricSdId: string
      ) => {
        getSyncMetrics().recordSyncSuccess(latencyMs, attempts, {
          note_id: noteId,
          sd_id: metricSdId,
        });
      },
      recordSyncFailure: (noteId: string, metricSdId: string) => {
        getSyncMetrics().recordSyncFailure({ note_id: noteId, sd_id: metricSdId });
      },
      recordSyncTimeout: (attempts: number, noteId: string, metricSdId: string) => {
        getSyncMetrics().recordSyncTimeout(attempts, { note_id: noteId, sd_id: metricSdId });
      },
      recordFullScan: (notesReloaded: number, metricSdId: string) => {
        getSyncMetrics().recordFullScan(notesReloaded, { sd_id: metricSdId });
      },
      recordActivityLogProcessed: (instanceIdAttr: string, metricSdId: string) => {
        getSyncMetrics().recordActivityLogProcessed({
          instance_id: instanceIdAttr,
          sd_id: metricSdId,
        });
      },
    },
  };
}

/**
 * Create deletion sync callbacks for a storage directory
 */
export function createDeletionSyncCallbacks(
  context: DeletionCallbackContext
): DeletionSyncCallbacks {
  const { sdId, crdtManager, database } = context;

  return {
    processRemoteDeletion: async (itemType: string, itemId: string) => {
      console.log(`[DeletionSync] Processing remote deletion for ${itemType} ${itemId}`);

      if (itemType === 'note') {
        // Check if note exists in database
        const existingNote = await database.getNote(itemId);
        if (!existingNote) {
          console.log(`[DeletionSync] Note ${itemId} already not in database`);
          return false;
        }

        // Delete from database
        await database.deleteNote(itemId);

        // Unload from CRDT manager if loaded
        if (crdtManager.getNoteDoc(itemId)) {
          await crdtManager.unloadNote(itemId);
        }

        // Broadcast to all windows
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send('note:permanentDeleted', { noteId: itemId, sdId });
        }

        console.log(`[DeletionSync] Successfully processed remote deletion for note ${itemId}`);
        return true;
      } else if (itemType === 'task') {
        // Task permanent deletion - remove SD files and hard-delete from DB
        const existingNote = await database.getNote(itemId);
        if (!existingNote) {
          console.log(`[DeletionSync] Task ${itemId} already not in database`);
          return false;
        }

        // Remove SD files using sharded path
        const sd = await database.getStorageDir(sdId);
        if (sd) {
          const shardedRelPath = getShardedPath('tasks', itemId);
          const taskDir = join(sd.path, shardedRelPath);
          try {
            await rm(taskDir, { recursive: true, force: true });
            console.log(`[DeletionSync] Removed task directory: ${taskDir}`);
          } catch (err) {
            console.error(`[DeletionSync] Failed to remove task directory ${taskDir}:`, err);
          }
        }

        // Clean up sync state (no FK cascade)
        const sqliteDb = database as SqliteDatabase;
        const taskSyncStateRepo = sqliteDb.getTaskSyncStateRepository();
        await taskSyncStateRepo.deleteTaskSyncState(itemId, sdId);

        // Hard-delete from database (cascades to tasks, task_relationships, etc.)
        await database.deleteNote(itemId);

        // Unload from memory if loaded
        if (crdtManager.getNoteDoc(itemId)) {
          await crdtManager.unloadNote(itemId);
        }

        // Broadcast to all windows
        for (const window of BrowserWindow.getAllWindows()) {
          window.webContents.send('task:permanentDeleted', { taskId: itemId, sdId });
        }

        console.log(
          `[DeletionSync] Successfully processed remote permanent deletion for task ${itemId}`
        );
        return true;
      } else if (itemType === 'folder') {
        // Folder deletion is handled via the folder tree CRDT
        // The deletion is already reflected in the CRDT document
        console.log(`[DeletionSync] Folder deletion for ${itemId} - reload folder tree`);
        try {
          await crdtManager.loadFolderTree(sdId);
          // Broadcast folder tree updated event
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('folder:tree-updated', { sdId });
          }
          return true;
        } catch (error) {
          console.error(`[DeletionSync] Error reloading folder tree:`, error);
          return false;
        }
      } else if (itemType === 'project') {
        // Project deletion - reload projects CRDT and sync to cache
        console.log(`[DeletionSync] Project deletion for ${itemId}`);
        try {
          await crdtManager.reloadProjects(sdId);
          // Broadcast project deleted event
          for (const window of BrowserWindow.getAllWindows()) {
            window.webContents.send('project:deleted', { projectId: itemId, sdId });
          }
          return true;
        } catch (error) {
          console.error(`[DeletionSync] Error reloading projects:`, error);
          return false;
        }
      } else {
        console.warn(`[DeletionSync] Unknown item type: ${itemType}`);
        return false;
      }
    },
    checkItemExists: async (itemType: string, itemId: string) => {
      if (itemType === 'note') {
        const note = await database.getNote(itemId);
        return note !== null;
      } else if (itemType === 'task') {
        // Task existence check
        const taskRepo = (database as SqliteDatabase).getTaskRepository();
        const task = await taskRepo.getTask(itemId);
        return task !== null;
      } else if (itemType === 'folder') {
        // Check if folder exists in folder cache
        const folder = await database.getFolder(itemId);
        return folder !== null;
      } else if (itemType === 'project') {
        // Project existence check - TODO: Implement proper check
        // For now, we can't easily check as ProjectsDoc is singleton
        console.log(`[DeletionSync] Project existence check for ${itemId} - not yet implemented`);
        return false;
      }
      return false;
    },
  };
}
