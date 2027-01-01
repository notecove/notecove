/**
 * SD Watcher Callback Factories
 *
 * Factory functions to create activity and deletion sync callbacks.
 * These are extracted from SDWatcherManager to reduce complexity.
 */

// See safe-broadcast.ts for why a real top-level `import ... from 'electron'` is unsafe once
// this module enters the headless daemon's import graph (Phase 3+ wiring); BrowserWindow is
// obtained lazily below via getBrowserWindowClass(), which requires 'electron' only after its
// internal headless guard.
import { join } from 'path';
import { safeBroadcast } from './safe-broadcast';
import { getBrowserWindowClass } from './headless';
import { existsSync } from 'fs';
import { rm } from 'fs/promises';
import { getSdFileSystem } from './storage/sd-file-system';
import * as Y from 'yjs';
import type { Database } from '@notecove/shared';
import type { SqliteDatabase } from './database';
import {
  extractTitleFromDoc,
  extractTextAndSnippet,
  extractSnippet,
  resolveLinks,
  getShardedPath,
  extractHeadingsFromFragment,
  type ActivitySyncCallbacks,
  type ActivityItemType,
  type DeletionSyncCallbacks,
} from '@notecove/shared';
import { syncNoteIndexes } from './sync-note-indexes.js';
import { notifyTaskCommentCountChanged } from './utils/task-comment-count-notify.js';
import { buildDeletedItemSet } from './note-discovery.js';
import type { CRDTManager } from './crdt';
import type { ProjectWindowManager } from './project-window-manager';
import { mainLogger } from './logger';
import type { NoteDoc } from '@shared/crdt';
import type { EventBus } from './events/event-bus';
import type { EmbeddingIndexer } from './services/embedding-indexer';
import { randomUUID } from 'crypto';
import { dispatchTaskNotifications } from './services/notification-dispatch.js';

/** Default debounce for remote-change embedding indexing (shorter than local edit debounce) */
const REMOTE_EMBEDDING_DEBOUNCE_MS = 10_000;

/**
 * Sync comment threads from a CRDT NoteDoc to the SQLite comment_threads cache.
 *
 * Called during ActivitySync when a task (or note) is loaded from remote CRDT files.
 * Without this, comments added on iOS never appear in the desktop because the
 * comment:getThreads IPC reads from the DB cache, not the live CRDT doc.
 *
 * Handles the iOS anchor format mismatch: iOS writes anchorBlockId/Offset/Length
 * while the desktop NoteDoc exposes anchorStart/anchorEnd (Uint8Array).
 * When anchorStart/anchorEnd are missing/undefined (iOS format), empty buffers
 * are used as a safe fallback so the upsert succeeds.
 */
async function syncCommentThreadsToDb(
  noteDoc: NoteDoc,
  noteId: string,
  database: Database
): Promise<void> {
  try {
    const threads = noteDoc.getCommentThreads();
    if (threads.length === 0) return;

    console.log(`[ActivitySync] Syncing ${threads.length} comment thread(s) to DB for ${noteId}`);
    const emptyBuffer = new Uint8Array(0);

    for (const thread of threads) {
      // Use type assertion to safely handle iOS-originated comments that may lack
      // anchorStart/anchorEnd (iOS uses anchorBlockId/Offset/Length format instead).
      // At runtime these fields can be undefined despite the TypeScript type saying otherwise.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawThread = thread as any;
      await database.upsertCommentThread({
        id: thread.id,
        noteId: thread.noteId || noteId,
        anchorStart:
          rawThread.anchorStart instanceof Uint8Array ? rawThread.anchorStart : emptyBuffer,
        anchorEnd: rawThread.anchorEnd instanceof Uint8Array ? rawThread.anchorEnd : emptyBuffer,
        originalText: thread.originalText || '',
        authorId: thread.authorId || '',
        authorName: thread.authorName || '',
        authorHandle: thread.authorHandle || '',
        content: thread.content || '',
        contentJson: thread.contentJson ?? null,
        created: thread.created || Date.now(),
        modified: thread.modified || Date.now(),
        resolved: thread.resolved ?? false,
        resolvedBy: thread.resolvedBy ?? null,
        resolvedAt: thread.resolvedAt ?? null,
      });
    }

    console.log(`[ActivitySync] Synced ${threads.length} comment thread(s) for ${noteId}`);
  } catch (err) {
    console.error(`[ActivitySync] Failed to sync comment threads for ${noteId}:`, err);
    // Non-fatal: don't throw, task sync should still succeed
  }
}

/**
 * Sync a chat channel's metadata, messages, replies and reactions from its
 * CRDT ChannelDoc into the SQLite chat-channel cache tables.
 *
 * Called during ActivitySync when a chat channel is loaded (or reloaded) from
 * remote CRDT files. Without this, a channel/message created via the CLI on
 * another instance never appears there, because the CLI's GET /cli/channels*
 * routes read from the DB cache, not the live CRDT doc.
 */
async function syncChatChannelToDb(
  channelDoc: import('@shared/crdt').ChannelDoc,
  database: Database
): Promise<void> {
  const metadata = channelDoc.getMetadata();
  if (!metadata) return;

  const chatChannelRepo = (database as SqliteDatabase).getChatChannelRepository();
  const chatMessageRepo = (database as SqliteDatabase).getChatMessageRepository();
  const chatReplyRepo = (database as SqliteDatabase).getChatMessageReplyRepository();
  const chatReactionRepo = (database as SqliteDatabase).getChatMessageReactionRepository();

  await chatChannelRepo.upsertChannel({
    id: metadata.id,
    sdId: metadata.sdId,
    name: metadata.name,
    participantsJson: JSON.stringify(metadata.participants),
    pinnedLinkId: metadata.pinnedLinkId,
    description: metadata.description,
    deleted: metadata.deleted,
    purged: metadata.purged,
    created: metadata.created,
    modified: metadata.modified,
  });

  // Skip re-upserting messages/replies whose cached copy is already at an
  // equal-or-newer `modified` timestamp, and reactions already cached by id
  // (a reaction's own fields are immutable once created - only its
  // existence can change, via removeReaction, which is handled below by
  // diffing cached ids against the live CRDT ids). Without the modified/id
  // skip, every single ActivitySync tick for a channel re-upserted its
  // ENTIRE message/reply/reaction history unconditionally, growing toward
  // O(n^2) cumulative cost as a channel's history grew (gh#131 code review
  // Finding - Performance). The three lookups below are each a single
  // query, not an N+1 per message, via
  // getAllRepliesForChannel/getAllReactionsForChannel.
  const [cachedMessages, cachedReplies, cachedReactions] = await Promise.all([
    chatMessageRepo.getMessagesForChannel(metadata.id),
    chatReplyRepo.getAllRepliesForChannel(metadata.id),
    chatReactionRepo.getAllReactionsForChannel(metadata.id),
  ]);
  const cachedMessageModified = new Map(cachedMessages.map((m) => [m.id, m.modified]));
  const cachedReplyModified = new Map(cachedReplies.map((r) => [r.id, r.modified]));
  const cachedReactionIds = new Set(cachedReactions.map((r) => r.id));

  const pendingMessages: Parameters<typeof chatMessageRepo.upsertMessage>[0][] = [];
  const pendingReplies: Parameters<typeof chatReplyRepo.upsertReply>[0][] = [];
  const pendingReactions: Parameters<typeof chatReactionRepo.upsertReaction>[0][] = [];
  const liveReactionIds = new Set<string>();

  for (const message of channelDoc.getMessages()) {
    if ((cachedMessageModified.get(message.id) ?? -Infinity) < message.modified) {
      pendingMessages.push({
        id: message.id,
        channelId: message.channelId,
        authorId: message.authorId,
        authorName: message.authorName,
        authorHandle: message.authorHandle,
        content: message.content,
        contentJson: message.contentJson ?? null,
        created: message.created,
        modified: message.modified,
        editedAt: message.editedAt ?? null,
        deleted: message.deleted,
        deletedAt: message.deletedAt ?? null,
        embeddedLinksJson: JSON.stringify(message.embeddedLinks),
      });
    }

    for (const reply of channelDoc.getReplies(message.id)) {
      if ((cachedReplyModified.get(reply.id) ?? -Infinity) < reply.modified) {
        pendingReplies.push({
          id: reply.id,
          messageId: reply.messageId,
          authorId: reply.authorId,
          authorName: reply.authorName,
          authorHandle: reply.authorHandle,
          content: reply.content,
          contentJson: reply.contentJson ?? null,
          created: reply.created,
          modified: reply.modified,
        });
      }
    }

    for (const reaction of channelDoc.getReactions(message.id)) {
      liveReactionIds.add(reaction.id);
      if (!cachedReactionIds.has(reaction.id)) {
        pendingReactions.push({
          id: reaction.id,
          targetType: reaction.targetType,
          targetId: reaction.targetId,
          emoji: reaction.emoji,
          authorId: reaction.authorId,
          authorName: reaction.authorName,
          created: reaction.created,
        });
      }
    }
  }

  // A reaction cached here but no longer in the live CRDT was removed via
  // removeReaction on another instance - without this, a cross-machine
  // DELETE .../reactions/:reactionId never reached this instance's SQL
  // cache, so GET /messages kept returning it forever (gh#131 ADR review -
  // sync-test-guardrails: removeReaction had no production caller when the
  // comment above was written, so this case couldn't occur; it does now).
  const staleReactionIds = cachedReactions
    .map((r) => r.id)
    .filter((id) => !liveReactionIds.has(id));

  if (
    pendingMessages.length === 0 &&
    pendingReplies.length === 0 &&
    pendingReactions.length === 0 &&
    staleReactionIds.length === 0
  ) {
    return;
  }

  // Batch everything that does need to run inside a single transaction
  // (gh#131 code review Finding - Performance), rather than one implicit
  // SQLite commit/fsync per row.
  await database.transaction(async () => {
    for (const message of pendingMessages) {
      await chatMessageRepo.upsertMessage(message);
    }
    for (const reply of pendingReplies) {
      await chatReplyRepo.upsertReply(reply);
    }
    for (const reaction of pendingReactions) {
      await chatReactionRepo.upsertReaction(reaction);
    }
    for (const reactionId of staleReactionIds) {
      await chatReactionRepo.deleteReaction(reactionId);
    }
  });
}

export interface ActivityCallbackContext {
  sdId: string;
  sdPath: string;
  crdtManager: CRDTManager;
  database: Database;
  /** Optional callback to hand off to polling group when fast path times out */
  addToPollingGroup?: (
    itemType: string,
    itemId: string,
    sdId: string,
    expectedSequences: Map<string, number>
  ) => void;
  /** Optional max delay for fast path (default 60s) */
  fastPathMaxDelayMs?: number;
  /** Optional manager to close project windows when a project is remotely deleted */
  projectWindowManager?: ProjectWindowManager;
  /** Optional EventBus for emitting source=sync events to SSE subscribers */
  eventBus?: EventBus;
  /** Optional embedding indexer for indexing note content after remote sync */
  embeddingIndexer?: EmbeddingIndexer;
  /** Debounce delay for remote-change embedding indexing (default 10s) */
  remoteEmbeddingDebounceMs?: number;
}

export interface DeletionCallbackContext {
  sdId: string;
  crdtManager: CRDTManager;
  database: Database;
  /** Optional manager to close project windows when a project is remotely deleted */
  projectWindowManager?: ProjectWindowManager;
}

/**
 * Create activity sync callbacks for a storage directory
 */
export function createActivitySyncCallbacks(
  context: ActivityCallbackContext
): ActivitySyncCallbacks {
  const {
    sdId,
    sdPath,
    crdtManager,
    database,
    addToPollingGroup,
    fastPathMaxDelayMs,
    projectWindowManager,
    eventBus,
    embeddingIndexer,
    remoteEmbeddingDebounceMs = REMOTE_EMBEDDING_DEBOUNCE_MS,
  } = context;

  // Per-note debounce timers for remote-change embedding indexing
  const remoteEmbeddingDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  /**
   * Schedule debounced embedding indexing for a note after a remote sync.
   * Resets the timer on each call, so rapid syncs coalesce into one index operation.
   */
  function scheduleRemoteEmbeddingIndex(
    noteId: string,
    noteSdId: string,
    contentText: string
  ): void {
    if (!embeddingIndexer) return;
    const existing = remoteEmbeddingDebounceTimers.get(noteId);
    if (existing) clearTimeout(existing);
    const timer = setTimeout(() => {
      remoteEmbeddingDebounceTimers.delete(noteId);
      void (async () => {
        try {
          const enabled = await database.getState('semanticSearchEnabled');
          if (enabled === 'false') return;
          await embeddingIndexer.indexNote(noteId, noteSdId, contentText);
        } catch (err) {
          console.error(`[ActivitySync] Failed to index embeddings for ${noteId}:`, err);
        }
      })();
    }, remoteEmbeddingDebounceMs);
    remoteEmbeddingDebounceTimers.set(noteId, timer);
  }

  /** Emit a source=sync event to SSE subscribers (best-effort, never throws) */
  function emitSyncEvent(
    type: string,
    item: { type: 'task' | 'note' | 'folder' | 'project' | 'smart_folder'; id: string } | null,
    payload: Record<string, unknown>
  ): void {
    if (!eventBus) return;
    try {
      eventBus.emit({
        id: randomUUID(),
        type,
        timestamp: new Date().toISOString(),
        source: 'sync',
        item: item ?? ({ type: 'task', id: '' } as never),
        payload,
      });
    } catch {
      // best-effort
    }
  }

  // Shared note reload logic used by both reloadNote and reloadItem
  const reloadNoteImpl = async (noteId: string, sdIdFromSync: string) => {
    // Debug: broadcast that we're attempting to reload
    safeBroadcast('test:activity-watcher-debug', {
      sdId,
      filename: 'reloadNote',
      reason: 'reload-attempt',
      noteId,
    });

    try {
      const existingNote = await database.getNote(noteId);

      if (!existingNote) {
        // Note created in another instance
        // Debug: broadcast that note doesn't exist
        safeBroadcast('test:activity-watcher-debug', {
          sdId,
          filename: 'reloadNote',
          reason: 'note-not-exists',
          noteId,
        });

        // Check deletion log before importing — prevents importing a tombstoned note
        // as active (e.g. cross-SD migration: X's CRDT syncs to target SD but X was
        // tombstoned in the source SD and that tombstone was also synced here).
        const deletedIds = await buildDeletedItemSet(sdPath);
        if (deletedIds.has(noteId)) {
          console.log(
            `[ActivitySync] Skipping import of ${noteId} — found in deletion log for SD ${sdId}`
          );
          return;
        }

        await crdtManager.loadNote(noteId, sdIdFromSync);

        // Extract metadata and insert into database
        const noteDoc = crdtManager.getNoteDoc(noteId);
        const doc = crdtManager.getDocument(noteId);
        if (!doc) {
          console.error(`[ActivitySync] Failed to get document for note ${noteId}`);
          // Debug: broadcast load failure
          safeBroadcast('test:activity-watcher-debug', {
            sdId,
            filename: 'reloadNote',
            reason: 'doc-load-failed',
            noteId,
          });
          return;
        }

        const crdtMetadata = noteDoc?.getMetadata();

        // Guard: skip items that are actually tasks. This can happen when
        // fullScanAllNotes calls reloadNote for all loaded documents, including
        // tasks whose CRDTs were loaded by a prior reloadItem attempt that threw
        // (e.g., because the project hadn't synced yet). Without this check,
        // we'd create an orphan note record without a matching tasks record,
        // causing the task to appear as an unclickable ghost note card.
        if (crdtMetadata?.isTask) {
          console.log(
            `[ActivitySync] Skipping ${noteId} in reloadNote — item is a task, not a note`
          );
          await crdtManager.unloadNote(noteId);
          return;
        }

        const folderId = crdtMetadata?.folderId ?? null;
        const isDeleted = crdtMetadata?.deleted ?? false;

        // Extract text content for caching
        const content = doc.getXmlFragment('content');

        // Debug: broadcast content length
        safeBroadcast('test:activity-watcher-debug', {
          sdId,
          filename: 'reloadNote',
          reason: 'content-length',
          noteId,
          contentLength: content.length,
        });

        // Guard against truly incomplete syncs: if the CRDT has no content AND no
        // metadata, the file is still being written/synced — retry later.
        // However, a note with valid metadata but empty content IS a valid note
        // (user created a note with just a title, no body). Import it as-is.
        //
        // IMPORTANT: use hasMetadata() rather than !crdtMetadata.  getMetadata()
        // always returns an object (with default values), so !crdtMetadata is always
        // false and the guard would never fire.  hasMetadata() explicitly checks that
        // the four required fields (id, sdId, created, modified) are present —
        // absent on an empty snapshot created when CRDT files don't exist.
        if (content.length === 0 && !noteDoc?.hasMetadata()) {
          console.log(
            `[ActivitySync] Note ${noteId} has no content or metadata - file may be incomplete or permanently deleted, will retry`
          );
          // Debug: broadcast empty note
          safeBroadcast('test:activity-watcher-debug', {
            sdId,
            filename: 'reloadNote',
            reason: 'empty-note-retrying',
            noteId,
          });
          // Unload the note since we're not importing it
          await crdtManager.unloadNote(noteId);
          throw new Error('Note is incomplete - content and metadata are both empty');
        }

        const { contentText, contentPreview } = extractTextAndSnippet(content, 200);

        // Extract title: prefer CRDT metadata title when explicitly set (e.g. migration,
        // tasks), fall back to content heading, then 'Untitled'.
        // Note: metadata.title is null for regular notes (title lives in content), but
        // non-null when set explicitly (cross-SD migration, task creation).
        const contentTitle = extractTitleFromDoc(doc, 'content')
          .replace(/<[^>]+>/g, '')
          .trim();
        const newNoteTitle = crdtMetadata?.title || contentTitle || 'Untitled';

        // Resolve [[uuid]] links to [[title]] in title and preview
        const linkResolver = async (linkNoteId: string) => {
          const linkedNote = await database.getNote(linkNoteId);
          return linkedNote?.title ?? null;
        };
        const resolvedTitle = await resolveLinks(newNoteTitle, linkResolver);
        const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

        // Extract headings from CRDT for DB cache (data-flow ADR compliance)
        const headings = extractHeadingsFromFragment(content);

        await database.upsertNote({
          id: noteId,
          title: resolvedTitle,
          sdId: sdIdFromSync,
          folderId,
          created: crdtMetadata?.created ?? Date.now(),
          modified: crdtMetadata?.modified ?? Date.now(),
          deleted: isDeleted,
          pinned: crdtMetadata?.pinned ?? false,
          contentPreview: resolvedPreview,
          contentText,
          headingsJson: headings.length > 0 ? JSON.stringify(headings) : null,
        });

        // Sync tags, links, and task links to DB (also fixes missing tag extraction)
        try {
          await syncNoteIndexes(database, noteId, contentText);
        } catch (err) {
          console.error(`[ActivitySync] Failed to sync indexes for new note ${noteId}:`, err);
        }

        // Schedule debounced embedding indexing for the newly synced note
        scheduleRemoteEmbeddingIndex(noteId, sdIdFromSync, contentText);

        // Broadcast to all windows
        safeBroadcast('note:created', { sdId: sdIdFromSync, noteId, folderId });

        // If note was created already deleted, also broadcast deleted event
        // so the Recently Deleted view can show it
        if (isDeleted) {
          console.log(`[ActivitySync] New note ${noteId} synced as already deleted`);
          safeBroadcast('note:deleted', noteId);
        }

        // Debug: broadcast successful import
        safeBroadcast('test:activity-watcher-debug', {
          sdId,
          filename: 'reloadNote',
          reason: 'note-imported',
          noteId,
          title: newNoteTitle,
        });
      } else {
        // Note exists, reload and update metadata
        // First check if the note is currently loaded in memory
        const wasLoaded = crdtManager.getNoteDoc(noteId) !== undefined;
        const wasDeletedBefore = existingNote.deleted;

        if (wasLoaded) {
          // Note is open - sync incrementally from other instances
          // This is much faster than reloadNote() because it doesn't destroy/recreate the doc
          await crdtManager.syncFromOtherInstances(noteId, sdIdFromSync);
        } else {
          // Note is NOT open - temporarily load it to sync metadata
          // This is critical for syncing title/folder/pin changes on unopened notes
          // Use sdIdFromSync (local SD) to resolve storage path — existingNote.sdId
          // may be from the original creating instance which isn't registered locally
          // under cross-machine sync with separate SDs.
          await crdtManager.loadNote(noteId, sdIdFromSync);

          // After a cold load, the CRDTCommentObserver is registered on the NoteDoc,
          // but the existing comment threads are already present in the loaded state —
          // they won't fire as 'thread-add' events because the observer wasn't there
          // when the state was applied. Explicitly sync threads to DB and broadcast
          // thread-added events so the renderer badge/sidebar stays up to date.
          const loadedNoteDoc = crdtManager.getNoteDoc(noteId);
          if (loadedNoteDoc) {
            await syncCommentThreadsToDb(loadedNoteDoc, noteId, database);
            const threads = loadedNoteDoc.getCommentThreads();
            if (threads.length > 0) {
              console.log(
                `[ActivitySync] Broadcasting ${threads.length} comment thread(s) for cold-loaded note ${noteId}`
              );
              for (const thread of threads) {
                safeBroadcast('comment.thread_added', noteId, thread.id);
              }
            }
          }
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
          safeBroadcast('note:updated', noteId, stateUpdate);

          const crdtMetadata = noteDoc?.getMetadata();
          // Prefer CRDT metadata title when explicitly set (migration, tasks);
          // fall back to content heading, then 'Untitled'.
          const elseContentTitle = extractTitleFromDoc(doc, 'content')
            .replace(/<[^>]+>/g, '')
            .trim();
          const newTitle = crdtMetadata?.title || elseContentTitle || 'Untitled';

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

          // Trust CRDT deleted state — it is authoritative.
          // If the remote instance restored a note (markRestored → deleted: false),
          // we must honor that. Previously this line preserved local deleted=true
          // unconditionally, which blocked restore sync across instances.
          const deletedState = crdtMetadata?.deleted ?? existingNote.deleted;

          // When a note is soft-deleted AND staying deleted, preserve its DB title
          // (processRemoteDeletion may have set a "[Moved] <title>" prefix from the
          // tombstone, which may be more accurate than an older CRDT title).
          // Exception: if the CRDT-derived title already has the "[Moved]" prefix
          // (migration service wrote it in step 2.5), use the CRDT title — it
          // contains the correct original title whereas the DB title may have been
          // built from a stale local copy (e.g. "[Moved] Untitled").
          const titleToSave =
            existingNote.deleted && deletedState && !resolvedTitle.startsWith('[Moved] ')
              ? existingNote.title
              : resolvedTitle;

          // Extract headings from CRDT for DB cache (data-flow ADR compliance)
          const headings = extractHeadingsFromFragment(content);

          await database.upsertNote({
            id: noteId,
            title: titleToSave,
            sdId: existingNote.sdId,
            folderId: newFolderId,
            created: existingNote.created,
            modified: crdtMetadata?.modified ?? Date.now(),
            deleted: deletedState,
            pinned: crdtMetadata?.pinned ?? existingNote.pinned,
            contentPreview: resolvedPreview,
            contentText,
            headingsJson: headings.length > 0 ? JSON.stringify(headings) : null,
          });

          // If title changed, re-index all backlinks to update cached link titles
          const titleChanged = existingNote.title !== titleToSave;
          if (titleChanged) {
            console.log(`[ActivitySync] Title changed for ${noteId}, re-indexing backlinks`);
            const backlinkIds = await database.getLinksToNote(noteId);
            console.log(`[ActivitySync] Found ${backlinkIds.length} backlinks to re-index`);

            // Batch fetch all backlink notes
            const backlinkNotes = await database.getNotes(backlinkIds);
            const backlinkNoteMap = new Map(backlinkNotes.map((n) => [n.id, n]));

            for (const backlinkId of backlinkIds) {
              try {
                const backlinkNote = backlinkNoteMap.get(backlinkId);
                if (!backlinkNote) {
                  console.warn(`[ActivitySync] Backlink note ${backlinkId} not found, skipping`);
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
                safeBroadcast('note:title-updated', {
                  noteId: backlinkId,
                  title: resolvedBacklinkTitle,
                  modified: backlinkNote.modified,
                  contentPreview: resolvedBacklinkPreview,
                });

                console.log(`[ActivitySync] Re-indexed backlink ${backlinkId}`);
              } catch (err) {
                console.error(`[ActivitySync] Failed to re-index backlink ${backlinkId}:`, err);
              }
            }

            console.log(`[ActivitySync] Backlink re-indexing complete for note ${noteId}`);
          }

          // Sync tags, links, and task links to DB (also fixes missing tag extraction)
          try {
            await syncNoteIndexes(database, noteId, contentText);
          } catch (err) {
            console.error(`[ActivitySync] Failed to sync indexes for note ${noteId}:`, err);
          }

          // Schedule debounced embedding indexing for the remotely updated note
          scheduleRemoteEmbeddingIndex(noteId, existingNote.sdId, contentText);

          // Sync comment threads from CRDT to SQL cache so comment:getThreads reads
          // fresh data when the renderer handles the upcoming comment:threadAdded broadcast.
          // This must run before we broadcast to avoid a race where the renderer calls
          // getThreads before the DB is updated.
          if (noteDoc) {
            await syncCommentThreadsToDb(noteDoc, noteId, database);
          }

          // Broadcast appropriate event based on deleted state change
          if (!wasDeletedBefore && deletedState) {
            // Note was just soft-deleted by another instance
            console.log(`[ActivitySync] Note ${noteId} was soft-deleted by another instance`);
            safeBroadcast('note:deleted', noteId);
            emitSyncEvent('note.deleted', { type: 'note', id: noteId }, {});
          } else if (wasDeletedBefore && !deletedState) {
            // Note was just restored by another instance
            console.log(`[ActivitySync] Note ${noteId} was restored by another instance`);
            safeBroadcast('note:restored', noteId);
          } else {
            // Broadcast title update to all windows (include modified for list reordering)
            const syncedModified = crdtMetadata?.modified ?? Date.now();
            const syncedPinned = crdtMetadata?.pinned ?? existingNote.pinned;
            safeBroadcast('note:title-updated', {
              noteId,
              title: titleToSave,
              modified: syncedModified,
              contentPreview: resolvedPreview,
            });
            safeBroadcast('note:pinned', { noteId, pinned: syncedPinned });
            emitSyncEvent(
              'note.modified',
              { type: 'note', id: noteId },
              { title: titleToSave ?? null }
            );
          }

          // Broadcast folder change if folderId changed (synced from another instance)
          if (folderChanged) {
            console.log(
              `[ActivitySync] Note ${noteId} folder changed: ${oldFolderId} -> ${newFolderId}`
            );
            // Use note:moved (not note.modified) so the renderer's onMoved handler fires
            safeBroadcast('note:moved', { noteId, oldFolderId, newFolderId });
            emitSyncEvent('note.modified', { type: 'note', id: noteId }, { folderId: newFolderId });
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
      safeBroadcast('test:activity-watcher-debug', {
        sdId,
        filename: 'reloadNote',
        reason: 'reload-error',
        noteId,
        error: String(error),
      });
      // Re-throw the error so pollAndReload can handle it
      throw error;
    }
  };

  return {
    reloadNote: reloadNoteImpl,
    reloadItem: async (
      itemType: ActivityItemType,
      itemId: string,
      sdIdFromSync: string,
      isInitialSync = false
    ) => {
      // A bulk catch-up replay (reconnect/startup) vs. a live incremental sync update —
      // threaded through to notification evaluation so notifyOnCatchup=false rules can
      // skip matches that only happened because we were offline.
      const notificationOrigin: 'sync' | 'catchup' = isInitialSync ? 'catchup' : 'sync';
      // Handle different item types
      //
      // gh#131 code review Finding - Code Smells / Change Resistance, High:
      // a Record<ActivityItemType, ReloadHandler> dispatch map was
      // considered instead of this else-if chain. Deferred: this is the
      // sync-critical reload path, each branch's body is substantial (not a
      // one-liner), and extracting ~15+ branches into named handlers here
      // and in the two other itemType chains below is a real-regression-
      // risk refactor for a readability win, not a correctness fix.
      if (itemType === 'note') {
        // Delegate to the shared reloadNote implementation
        await reloadNoteImpl(itemId, sdIdFromSync);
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
            // Note: tasks can legitimately have empty content (title is stored in metadata, not content)
            const content = doc.getXmlFragment('content');
            const { contentText, contentPreview } = extractTextAndSnippet(content, 200, false);
            // Read title from CRDT metadata (tasks store title separately from content)
            const taskTitle = crdtMetadata?.title ?? 'Untitled Task';

            // Resolve [[uuid]] links
            const linkResolver = async (linkNoteId: string) => {
              const linkedNote = await database.getNote(linkNoteId);
              return linkedNote?.title ?? null;
            };
            const resolvedTitle = await resolveLinks(taskTitle, linkResolver);
            const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

            // Upsert task to database (pass database so note_tags is populated for tag filters)
            const syncedTask = await taskRepo.upsertTaskFromSync(
              {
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
                parentTaskId: crdtMetadata.parentTaskId,
                listPosition: crdtMetadata.listPosition ?? null,
                boardPositions: crdtMetadata.boardPositions ?? null,
                assigneeId: crdtMetadata.assigneeId ?? null,
              },
              database
            );

            // Sync task relationships from CRDT to SQL
            const { blockers, discoveredFrom } = noteDoc!.getRelationships();
            await taskRepo.syncRelationshipsFromCRDT(itemId, blockers, discoveredFrom);

            // Sync comment threads from CRDT to SQL cache
            await syncCommentThreadsToDb(noteDoc!, itemId, database);

            if (syncedTask) {
              // Broadcast task.created event (include full task so UI can add it reactively)
              safeBroadcast('task.created', {
                task: syncedTask,
                sdId: sdIdFromSync,
                taskId: itemId,
                projectId: crdtMetadata.projectId,
                folderId: crdtMetadata.folderId ?? null,
              });
              emitSyncEvent(
                'task.created',
                { type: 'task', id: itemId },
                {
                  title: syncedTask.title,
                  projectId: crdtMetadata.projectId,
                  folderId: crdtMetadata.folderId ?? null,
                }
              );

              await dispatchTaskNotifications({
                ruleRepo: (database as SqliteDatabase).getNotificationRuleRepository(),
                logger: mainLogger,
                emitEvent: emitSyncEvent,
                errorContext: '[ActivitySync] Failed to evaluate notification rules',
                evaluate: {
                  taskId: itemId,
                  beforeTask: null,
                  afterTask: syncedTask,
                  origin: notificationOrigin,
                },
              });

              // If task was created already deleted, also broadcast deleted event
              // so the Recently Deleted view can show it
              if (crdtMetadata.deleted) {
                console.log(`[ActivitySync] New task ${itemId} synced as already deleted`);
                safeBroadcast('task.deleted', {
                  taskId: itemId,
                  projectId: crdtMetadata.projectId,
                  folderId: crdtMetadata.folderId,
                });
              }
            }

            // Fired last, after task.created: that broadcast's `syncedTask` snapshot
            // predates the comment-thread sync above, so the renderer's full-object
            // replace on task.created would otherwise clobber the fresh commentCount
            // this sends (gh#122 review).
            await notifyTaskCommentCountChanged(taskRepo, itemId, safeBroadcast);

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
              // Use sdIdFromSync (local SD) to resolve storage path — existingTask.sdId
              // may be from the original creating instance which isn't registered locally
              // under cross-machine sync with separate SDs.
              await crdtManager.loadNote(itemId, sdIdFromSync, true); // Pass isTask=true
            }

            const noteDoc = crdtManager.getNoteDoc(itemId);
            const doc = crdtManager.getDocument(itemId);
            if (doc) {
              // Send CRDT update for real-time sync (tasks are stored as notes)
              const stateUpdate = Y.encodeStateAsUpdate(doc);
              safeBroadcast('note:updated', itemId, stateUpdate);

              const crdtMetadata = noteDoc?.getMetadata();
              console.log(
                `[sd-watcher-callbacks] CRDT metadata for ${itemId.substring(0, 8)}...: stateId=${crdtMetadata?.stateId ?? 'undefined'}, existingTask.stateId=${existingTask.stateId}, wasLoaded=${wasLoaded}`
              );
              // Read title from CRDT metadata (tasks store title separately from content)
              const newTitle = crdtMetadata?.title ?? 'Untitled Task';

              const content = doc.getXmlFragment('content');
              const { contentText, contentPreview } = extractTextAndSnippet(content, 200, false);

              const linkResolver = async (linkNoteId: string) => {
                const linkedNote = await database.getNote(linkNoteId);
                return linkedNote?.title ?? null;
              };
              const resolvedTitle = await resolveLinks(newTitle, linkResolver);
              const resolvedPreview = await resolveLinks(contentPreview, linkResolver);

              // Determine deleted state: once deleted, stays deleted; otherwise use CRDT value
              const isDeletedNow = wasDeletedBefore ? true : (crdtMetadata?.deleted ?? false);

              // Upsert task to database (pass database so note_tags is populated for tag filters)
              const syncedTask = await taskRepo.upsertTaskFromSync(
                {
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
                  parentTaskId: crdtMetadata
                    ? crdtMetadata.parentTaskId
                    : existingTask.parentTaskId,
                  listPosition: crdtMetadata?.listPosition ?? existingTask.listPosition,
                  boardPositions: crdtMetadata?.boardPositions ?? null,
                  assigneeId: crdtMetadata
                    ? (crdtMetadata.assigneeId ?? null)
                    : existingTask.assigneeId,
                },
                database
              );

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

                // Sync comment threads from CRDT to SQL cache
                await syncCommentThreadsToDb(noteDoc, itemId, database);
              }

              // Broadcast appropriate event based on deleted state change
              if (!wasDeletedBefore && isDeletedNow) {
                // Task was just soft-deleted by another instance
                console.log(`[ActivitySync] Task ${itemId} was soft-deleted by another instance`);
                safeBroadcast('task.deleted', {
                  taskId: itemId,
                  projectId: existingTask.projectId,
                  folderId: existingTask.folderId,
                });
              } else if (syncedTask) {
                // Normal update - send full task object
                const BrowserWindow = getBrowserWindowClass();
                if (BrowserWindow) {
                  console.log(
                    `[sd-watcher-callbacks] Broadcasting task.modified for ${syncedTask.id.substring(0, 8)}... to ${BrowserWindow.getAllWindows().length} window(s)`
                  );
                }
                safeBroadcast('task.modified', { task: syncedTask });
                emitSyncEvent(
                  'task.modified',
                  { type: 'task', id: syncedTask.id },
                  {
                    title: syncedTask.title,
                    projectId: syncedTask.projectId,
                    folderId: syncedTask.folderId ?? null,
                  }
                );

                await dispatchTaskNotifications({
                  ruleRepo: (database as SqliteDatabase).getNotificationRuleRepository(),
                  logger: mainLogger,
                  emitEvent: emitSyncEvent,
                  errorContext: '[ActivitySync] Failed to evaluate notification rules',
                  evaluate: {
                    taskId: itemId,
                    beforeTask: existingTask,
                    afterTask: syncedTask,
                    origin: notificationOrigin,
                  },
                });
              }

              // Fired last, after task.modified: that broadcast's `syncedTask` snapshot
              // predates the comment-thread sync above, so the renderer's full-object
              // replace on task.modified would otherwise clobber the fresh commentCount
              // this sends (gh#122 review).
              if (noteDoc) {
                await notifyTaskCommentCountChanged(taskRepo, itemId, safeBroadcast);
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

          // Rebuild SQL cache from CRDT to keep Tenet 8 (read from DB) in sync
          // Use sdIdFromSync for the SQL sdId column — the CRDT's embedded sdId may be
          // from the original creating instance, which doesn't match this machine's SD.
          const folderTree = crdtManager.getFolderTree(sdIdFromSync);
          if (folderTree) {
            const crdtFolders = folderTree.getAllFolders();
            for (const folder of crdtFolders) {
              await database.upsertFolder({ ...folder, sdId: sdIdFromSync });
            }
          }

          // Broadcast folder tree updated event
          safeBroadcast('folder.updated', {
            sdId: sdIdFromSync,
            operation: 'sync',
            folderId: '0',
          });
          emitSyncEvent(
            'folder.modified',
            { type: 'folder', id: '0' },
            { sdId: sdIdFromSync, operation: 'sync' }
          );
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

          // Close any open windows for projects now marked as deleted
          if (projectWindowManager) {
            const projectsDoc = crdtManager.getProjectsDoc(sdIdFromSync);
            if (projectsDoc) {
              for (const project of projectsDoc.extractAllProjects()) {
                if (project.deleted && projectWindowManager.hasProjectWindow(project.id)) {
                  const win = projectWindowManager.getProjectWindow(project.id);
                  if (win && !win.isDestroyed()) {
                    win.close();
                  }
                  projectWindowManager.closeProjectWindow(project.id);
                }
              }
            }
          }

          // Broadcast project updated event
          safeBroadcast('project.modified', { sdId: sdIdFromSync });
          emitSyncEvent(
            'project.modified',
            { type: 'project', id: '0' },
            { sdId: sdIdFromSync, operation: 'sync' }
          );
        } catch (error) {
          console.error(`[ActivitySync] Error reloading projects:`, error);
          // Rethrow so pollAndReload can detect the failure and retry.
          // Previously this was swallowed, which caused pollAndReload to mark the project
          // reload as "succeeded" even when syncProjectsToDb failed — leaving project_states
          // stale and blocking task-state validation retries indefinitely.
          throw error;
        }
      } else if (itemType === 'virtual-folder') {
        // Smart folder reload - reload the singleton smart folder CRDT
        console.log(`[ActivitySync] Reloading smart folders from SD ${sdIdFromSync}`);
        try {
          await crdtManager.reloadSmartFolders(sdIdFromSync);
          safeBroadcast('smart_folder.updated', {
            sdId: sdIdFromSync,
            operation: 'sync',
            smartFolderId: '0',
          });
          emitSyncEvent(
            'smart_folder.modified',
            { type: 'smart_folder', id: '0' },
            { sdId: sdIdFromSync, operation: 'sync' }
          );
        } catch (error) {
          console.error(`[ActivitySync] Error reloading smart folders:`, error);
          // Don't rethrow - log and continue
        }
      } else if (itemType === 'reference') {
        // Reference reload - reload the per-item reference CRDT
        console.log(`[ActivitySync] Reloading reference ${itemId} from SD ${sdIdFromSync}`);
        try {
          await crdtManager.reloadReference(itemId, sdIdFromSync);
          safeBroadcast('reference.updated', { sdId: sdIdFromSync, referenceId: itemId });
        } catch (error) {
          console.error(`[ActivitySync] Error reloading reference ${itemId}:`, error);
          // Don't rethrow - log and continue
        }
      } else if (itemType === 'chat-channel') {
        // Chat channel reload - load the per-channel chat CRDT and sync its
        // metadata/messages/replies/reactions into the SQLite cache so the
        // CLI's GET /cli/channels* routes (which read from the cache, not
        // the live CRDT doc) see channels/messages created on other instances.
        console.log(`[ActivitySync] Reloading chat channel ${itemId} from SD ${sdIdFromSync}`);
        try {
          // If the channel is already loaded (e.g. open in another window), merge
          // incrementally via reloadChannel() instead of an unconditional load/unload
          // cycle, mirroring the already-loaded branch used by task/note/reference
          // reload callbacks - an unconditional cycle here would silently miss this
          // update if it raced with that doc's own load/unload pairing (gh#131 review).
          const wasLoaded = crdtManager.getChannelDoc(itemId) !== undefined;
          if (wasLoaded) {
            await crdtManager.reloadChannel(itemId, sdIdFromSync);
            const channelDoc = crdtManager.getChannelDoc(itemId);
            if (channelDoc) {
              await syncChatChannelToDb(channelDoc, database);
            }
          } else {
            await crdtManager.loadChannel(itemId, sdIdFromSync);
            try {
              const channelDoc = crdtManager.getChannelDoc(itemId);
              if (channelDoc) {
                await syncChatChannelToDb(channelDoc, database);
              }
            } finally {
              await crdtManager.unloadChannel(itemId);
            }
          }
          safeBroadcast('chatChannel:syncUpdated', { sdId: sdIdFromSync, channelId: itemId });
        } catch (error) {
          console.error(`[ActivitySync] Error reloading chat channel ${itemId}:`, error);
          // Don't rethrow - log and continue
        }
      } else if (
        itemType === 'media-note' ||
        itemType === 'media-task' ||
        itemType === 'media-channel'
      ) {
        // Media files - signal that media may have been updated
        console.log(`[ActivitySync] Media update signaled for ${itemType} ${itemId}`);
        // Broadcast media updated event so UI can refresh if needed
        safeBroadcast('media:updated', { itemType, itemId, sdId: sdIdFromSync });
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
    checkItemExists: (itemType: string, itemId: string) => {
      // Folders and projects are singletons stored under folders/logs and projects/logs
      // — they don't have sharded item directories, so always return true
      if (itemType === 'folder' || itemType === 'project' || itemType === 'virtual-folder') {
        return Promise.resolve(true);
      }
      // Check if the item directory exists on disk using sharded paths
      // If it doesn't exist, the item was permanently deleted and we should skip syncing
      const baseDir =
        itemType === 'task' || itemType === 'media-task'
          ? 'tasks'
          : itemType === 'reference'
            ? 'references'
            : itemType === 'chat-channel' || itemType === 'media-channel'
              ? 'channels'
              : 'notes';
      const shardedPath = getShardedPath(baseDir, itemId);
      // getShardedPath returns trailing slash, e.g. "tasks/2/1/taskId/" — join handles it
      const itemDirPath = join(sdPath, shardedPath);
      return Promise.resolve(existsSync(itemDirPath));
    },
    // Hand off to polling group when fast path exponential backoff times out
    ...(addToPollingGroup && {
      onHandoffToPollingGroup: (
        itemType: string,
        itemId: string,
        _callbackSdId: string,
        expectedSequences: Map<string, number>
      ) => {
        console.log(
          `[ActivitySync] Fast path timeout for ${itemType} ${itemId}, handing off to polling group`
        );
        addToPollingGroup(itemType, itemId, sdId, expectedSequences);
      },
    }),
    // Max delay for fast path before handing off (default 60s)
    ...(fastPathMaxDelayMs !== undefined && { fastPathMaxDelayMs }),
    logger: mainLogger,
  };
}

/**
 * After a cross-SD move arrives via sync, tell renderers that `oldNoteId` became a new note.
 * The new ID comes from the mapping file written by CrdtMigrationService
 * (`{sd}/moved/notes/{oldId}` containing "{targetSdId}:{newId}"). Skipped (the renderer falls back
 * to its normal deletion behavior) if the mapping is unreadable or the new note hasn't synced yet.
 */
async function broadcastNoteMigrated(
  database: Pick<SqliteDatabase, 'getNote'>,
  oldNoteId: string,
  mappingPath: string
): Promise<void> {
  try {
    const mapping = new TextDecoder().decode(await getSdFileSystem().readFile(mappingPath)).trim();
    const separator = mapping.indexOf(':');
    if (separator <= 0) return;
    const newNoteId = mapping.slice(separator + 1);
    const newNote = await database.getNote(newNoteId);
    if (!newNote) return;
    safeBroadcast('note:migrated', {
      oldNoteId,
      newNoteId,
      sdId: newNote.sdId,
      folderId: newNote.folderId,
    });
  } catch (error) {
    console.warn(`[DeletionSync] Could not resolve cross-SD mapping for note ${oldNoteId}:`, error);
  }
}

/**
 * Create deletion sync callbacks for a storage directory
 */
export function createDeletionSyncCallbacks(
  context: DeletionCallbackContext
): DeletionSyncCallbacks {
  const { sdId, crdtManager, database, projectWindowManager } = context;

  return {
    processRemoteDeletion: async (itemType: string, itemId: string) => {
      console.log(`[DeletionSync] Processing remote deletion for ${itemType} ${itemId}`);

      // Dispatch-map refactor considered and deferred here too (same
      // rationale as the reload-dispatch chain above: gh#131 code review
      // Finding - Code Smells / Change Resistance, High).
      if (itemType === 'note') {
        // Check if note exists in database
        const existingNote = await database.getNote(itemId);
        if (!existingNote) {
          console.log(`[DeletionSync] Note ${itemId} already not in database`);
          return false;
        }

        // Guard: if the note is already soft-deleted, check if CRDT files still exist
        // to distinguish two scenarios:
        //   1. Tombstone re-processed on restart (files exist) → skip to avoid double "[Moved]"
        //   2. Another node emptied trash, deleting CRDT files → permanently delete here too
        if (existingNote.deleted) {
          const sdRecord = await database.getStorageDir(sdId);
          if (sdRecord) {
            const crdtDir = join(sdRecord.path, getShardedPath('notes', itemId));
            if (!existsSync(crdtDir)) {
              // CRDT files gone — another node permanently deleted this note (empty trash)
              await database.deleteNote(itemId);
              if (crdtManager.getNoteDoc(itemId)) {
                await crdtManager.unloadNote(itemId);
              }
              safeBroadcast('note:permanentDeleted', itemId);
              console.log(`[DeletionSync] Note ${itemId} permanently deleted (CRDT files absent)`);
            } else {
              console.log(
                `[DeletionSync] Note ${itemId} already soft-deleted and CRDT files exist — skipping re-processed tombstone`
              );
            }
          } else {
            console.log(`[DeletionSync] Note ${itemId} already deleted locally, skipping`);
          }
          return false;
        }

        // Check for cross-SD mapping file — if it exists, this deletion is because
        // the note was moved to another SD (not permanently deleted by the user).
        // In that case, soft-delete (show in Recently Deleted) with "[Moved]" title
        // so users understand why the note appears there.
        const sd = await database.getStorageDir(sdId);
        const mappingPath = sd ? join(sd.path, 'moved', 'notes', itemId) : null;
        const isCrossSDMove = mappingPath ? existsSync(mappingPath) : false;

        if (isCrossSDMove) {
          // Soft-delete: keep in DB as deleted with informative title.
          // Guard against double-prefix: CRDT-based activity log may have already
          // written "[Moved] {title}" to the DB before the tombstone arrives,
          // so only prepend if not already present.
          const movedTitle = existingNote.title.startsWith('[Moved] ')
            ? existingNote.title
            : `[Moved] ${existingNote.title}`;
          const now = Date.now();
          await database.upsertNote({
            ...existingNote,
            deleted: true,
            title: movedTitle,
            modified: now,
          });

          // Unload from CRDT manager if loaded
          if (crdtManager.getNoteDoc(itemId)) {
            await crdtManager.unloadNote(itemId);
          }

          // Broadcast title update first so the renderer's cached state is updated
          // before the deletion event moves the note to Recently Deleted. Without
          // this, the UI shows the old title (without the [Moved] prefix).
          safeBroadcast('note:title-updated', { noteId: itemId, title: movedTitle, modified: now });
          // Let tabs showing the old note follow it to its new ID. Must precede note:deleted,
          // otherwise the renderer auto-selects an unrelated note when the old one disappears.
          if (mappingPath) {
            await broadcastNoteMigrated(database, itemId, mappingPath);
          }
          // Broadcast soft-deletion so Recently Deleted view shows this note
          safeBroadcast('note:deleted', itemId);

          console.log(
            `[DeletionSync] Note ${itemId} was moved cross-SD; soft-deleted as "${movedTitle}"`
          );
          return true;
        }

        // Normal deletion: hard-delete from database
        await database.deleteNote(itemId);

        // Unload from CRDT manager if loaded
        if (crdtManager.getNoteDoc(itemId)) {
          await crdtManager.unloadNote(itemId);
        }

        // Broadcast to all windows
        safeBroadcast('note:permanentDeleted', itemId);

        console.log(`[DeletionSync] Successfully processed remote deletion for note ${itemId}`);
        return true;
      } else if (itemType === 'task') {
        // Task permanent deletion - remove SD files and hard-delete from DB
        const existingNote = await database.getNote(itemId);
        if (!existingNote) {
          console.log(`[DeletionSync] Task ${itemId} already not in database`);
          return false;
        }

        // Cross-SD move: the source tombstone is not a user deletion. Keep the row
        // soft-deleted with a "[Moved]" title (mirrors the note branch above).
        const movedSd = await database.getStorageDir(sdId);
        if (movedSd && existsSync(join(movedSd.path, 'moved', 'tasks', itemId))) {
          const movedTitle = existingNote.title.startsWith('[Moved] ')
            ? existingNote.title
            : `[Moved] ${existingNote.title}`;
          await database.upsertNote({
            ...existingNote,
            deleted: true,
            title: movedTitle,
            modified: Date.now(),
          });
          if (crdtManager.getNoteDoc(itemId)) {
            await crdtManager.unloadNote(itemId);
          }
          console.log(
            `[DeletionSync] Task ${itemId} was moved cross-SD; soft-deleted as "${movedTitle}"`
          );
          return true;
        }

        // Remove SD files using sharded path
        const sd = movedSd;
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
        safeBroadcast('task:permanentDeleted', itemId);

        console.log(
          `[DeletionSync] Successfully processed remote permanent deletion for task ${itemId}`
        );
        return true;
      } else if (itemType === 'folder') {
        // Folder deletion is handled via the folder tree CRDT
        // The deletion is already reflected in the CRDT document
        console.log(`[DeletionSync] Folder deletion for ${itemId} - reload folder tree`);
        try {
          const folderTree = await crdtManager.loadFolderTree(sdId);
          // Sync all CRDT folders to DB cache (including deleted state)
          const allFolders = folderTree.getAllFolders();
          for (const folder of allFolders) {
            await database.upsertFolder(folder);
          }
          // Broadcast folder tree updated event
          safeBroadcast('folder:tree-updated', { sdId });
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

          // Close any open project window for this project (silently, no prompt)
          if (projectWindowManager) {
            const win = projectWindowManager.getProjectWindow(itemId);
            if (win && !win.isDestroyed()) {
              win.close();
            }
            if (win) {
              projectWindowManager.closeProjectWindow(itemId);
            }
          }

          // Broadcast project deleted event
          safeBroadcast('project.deleted', { projectId: itemId, sdId });
          return true;
        } catch (error) {
          console.error(`[DeletionSync] Error reloading projects:`, error);
          return false;
        }
      } else if (itemType === 'chat-channel') {
        // Channel permanent deletion - remove SD files and hard-delete from DB.
        // No cross-SD move support for channels (unlike notes/tasks), so there's
        // no "moved" mapping-file check here.
        const chatChannelRepo = (database as SqliteDatabase).getChatChannelRepository();
        const chatReactionRepo = (database as SqliteDatabase).getChatMessageReactionRepository();
        const existingChannel = await chatChannelRepo.getChannel(itemId);
        if (!existingChannel) {
          console.log(`[DeletionSync] Channel ${itemId} already not in database`);
          return false;
        }

        // Remove SD files using sharded path
        const sd = await database.getStorageDir(sdId);
        if (sd) {
          const shardedRelPath = getShardedPath('channels', itemId);
          const channelDir = join(sd.path, shardedRelPath.slice(0, -1));
          try {
            await rm(channelDir, { recursive: true, force: true });
            console.log(`[DeletionSync] Removed channel directory: ${channelDir}`);
          } catch (err) {
            console.error(`[DeletionSync] Failed to remove channel directory ${channelDir}:`, err);
          }
        }

        // chat_message_reactions has no FK, must be cleaned up explicitly before
        // deleteChannel() removes the messages/replies the subqueries depend on.
        await chatReactionRepo.deleteReactionsForChannel(itemId);

        // Hard-delete from database (cascades to chat_messages, chat_message_replies)
        await chatChannelRepo.deleteChannel(itemId);

        // Clean up sync state (no FK cascade)
        const chatChannelSyncStateRepo = (
          database as SqliteDatabase
        ).getChatChannelSyncStateRepository();
        await chatChannelSyncStateRepo.deleteChatChannelSyncState(itemId, sdId);

        // Unload from memory if loaded
        if (crdtManager.getChannelDoc(itemId)) {
          await crdtManager.unloadChannel(itemId);
        }

        safeBroadcast('chatChannel:permanentDeleted', itemId);

        console.log(
          `[DeletionSync] Successfully processed remote permanent deletion for channel ${itemId}`
        );
        return true;
      } else {
        console.warn(`[DeletionSync] Unknown item type: ${itemType}`);
        return false;
      }
    },
    checkItemExists: async (itemType: string, itemId: string) => {
      // Same dispatch-map-considered-and-deferred rationale as above.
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
      } else if (itemType === 'chat-channel') {
        const chatChannelRepo = (database as SqliteDatabase).getChatChannelRepository();
        const channel = await chatChannelRepo.getChannel(itemId);
        return channel !== null;
      }
      return false;
    },
  };
}
