import * as Y from 'yjs';
import type { EntityId, NoteMetadata, TaskBoardPosition } from '../types.js';
import {
  type CommentThread,
  type CommentReply,
  type CommentReaction,
  generateCommentId,
} from '../comments/types.js';
import { extractHeadingsFromFragment, type HeadingInfo } from '../utils/heading-extractor.js';
import { getMetadataFromMap, setMetadataToMap, updateMetadataInMap } from './field-registry.js';
import type { UpdateOrigin } from './update-origin.js';

/**
 * Event types for comment changes detected by CRDT observers
 */
type CommentChangeEventType =
  | 'thread-add'
  | 'thread-update'
  | 'thread-delete'
  | 'reply-add'
  | 'reply-update'
  | 'reply-delete'
  | 'reaction-add'
  | 'reaction-delete';

/**
 * Event fired when comments change in the CRDT document
 */
export interface CommentChangeEvent {
  type: CommentChangeEventType;
  threadId: string;
  replyId?: string;
  reactionId?: string;
  isRemote: boolean;
}

/**
 * CRDT document for a single note
 * Uses Y.XmlFragment for rich text content (compatible with TipTap/ProseMirror)
 */
export class NoteDoc {
  readonly doc: Y.Doc;
  readonly metadata: Y.Map<unknown>;
  readonly content: Y.XmlFragment;

  constructor(noteId: EntityId, existingDoc?: Y.Doc) {
    this.doc = existingDoc ?? new Y.Doc({ guid: noteId });
    this.metadata = this.doc.getMap('metadata');
    this.content = this.doc.getXmlFragment('content');
  }

  /**
   * Initialize a new note with metadata and empty content structure
   */
  initializeNote(meta: NoteMetadata): void {
    this.doc.transact(() => {
      // Set all metadata fields from registry
      setMetadataToMap(this.metadata, meta);

      // Initialize task relationships (if this is a task)
      if (meta.isTask) {
        const relationships = this.doc.getMap('relationships');
        if (!relationships.has('blockers')) {
          relationships.set('blockers', new Y.Array<string>());
        }
        if (!relationships.has('discoveredFrom')) {
          relationships.set('discoveredFrom', new Y.Array<string>());
        }
      }

      // Initialize empty ProseMirror structure
      // This ensures iOS can extract a title (even if empty) instead of "Untitled"
      if (this.content.length === 0) {
        const paragraph = new Y.XmlElement('paragraph');
        this.content.insert(0, [paragraph]);
      }
    }, 'user');
  }

  /**
   * Get current note metadata
   *
   * Provides defensive fallbacks for fields that may be undefined when loading
   * notes from another instance's CRDT (cross-machine sync scenario).
   * This prevents NOT NULL constraint failures in SQLite.
   *
   * Note: id and sdId do not have fallbacks as they are critical identifiers
   * that must be set during note initialization.
   */
  getMetadata(): NoteMetadata {
    return getMetadataFromMap(this.metadata);
  }

  /**
   * Check if this note has been initialized with metadata.
   * Returns false if any required metadata fields are missing.
   */
  hasMetadata(): boolean {
    return (
      this.metadata.has('id') &&
      this.metadata.has('sdId') &&
      this.metadata.has('created') &&
      this.metadata.has('modified')
    );
  }

  /**
   * Update note metadata (e.g., move to different folder)
   * @param updates The metadata fields to update
   * @param origin Optional origin to pass to the transaction (for preventing double writes)
   */
  updateMetadata(
    updates: Partial<Omit<NoteMetadata, 'id' | 'created'>>,
    origin?: UpdateOrigin
  ): void {
    this.doc.transact(() => {
      updateMetadataInMap(this.metadata, updates);
    }, origin);
  }

  /**
   * Update a single board position for this task
   * @param boardId The board ID
   * @param position The column and position, or null to remove
   */
  updateBoardPosition(boardId: string, position: TaskBoardPosition | null): void {
    const currentPositions =
      (this.metadata.get('boardPositions') as Record<string, TaskBoardPosition>) ?? {};
    const newPositions = { ...currentPositions };

    if (position === null) {
      delete newPositions[boardId];
    } else {
      newPositions[boardId] = position;
    }

    this.updateMetadata({
      boardPositions: Object.keys(newPositions).length > 0 ? newPositions : null,
      modified: Date.now(),
    });
  }

  /**
   * Mark note as deleted (soft delete).
   *
   * Also clears folderId so that a concurrent move-vs-delete conflict converges
   * correctly: both CRDT documents end up with deleted=true and folderId=null,
   * rather than diverging because one has a non-null folderId from the move op.
   */
  markDeleted(): void {
    this.updateMetadata({
      deleted: true,
      folderId: null,
      modified: Date.now(),
    });
  }

  /**
   * Mark note as restored (undelete)
   */
  markRestored(): void {
    this.updateMetadata({
      deleted: false,
      modified: Date.now(),
    });
  }

  /**
   * Get the current state as an update
   */
  encodeStateAsUpdate(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  /**
   * Apply an update from another instance
   * @param update - The Yjs update bytes
   * @param origin - Optional origin for the transaction (defaults to 'remote')
   */
  applyUpdate(update: Uint8Array, origin: UpdateOrigin = 'remote'): void {
    Y.applyUpdate(this.doc, update, origin);
  }

  /**
   * Load from existing state
   */
  static fromUpdate(noteId: EntityId, update: Uint8Array): NoteDoc {
    const noteDoc = new NoteDoc(noteId);
    noteDoc.applyUpdate(update);
    return noteDoc;
  }

  /**
   * Destroy the document and free resources
   */
  destroy(): void {
    this.doc.destroy();
  }

  /**
   * Get the content as plain text (useful for comparison)
   * Uses Y.XmlFragment's toJSON() which extracts the structure
   */
  getContentText(): string {
    return JSON.stringify(this.content.toJSON());
  }

  /**
   * Get all headings from the note content.
   * Returns headings with their text, level, and ID for autocomplete and link navigation.
   */
  getHeadings(): HeadingInfo[] {
    return extractHeadingsFromFragment(this.content);
  }

  // ============================================================================
  // COMMENTS
  // ============================================================================

  /**
   * Get the comments Y.Map (lazily initialized).
   * Structure: Map<threadId, Y.Map with thread data + replies + reactions>
   */
  get comments(): Y.Map<Y.Map<unknown>> {
    return this.doc.getMap('comments');
  }

  /**
   * Get all comment threads for this note.
   */
  getCommentThreads(): CommentThread[] {
    const threads: CommentThread[] = [];
    this.comments.forEach((threadMap, id) => {
      threads.push(this.mapToThread(id, threadMap));
    });
    return threads;
  }

  /**
   * Get a single comment thread by ID.
   */
  getCommentThread(threadId: string): CommentThread | null {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return null;
    return this.mapToThread(threadId, threadMap);
  }

  /**
   * Add a new comment thread.
   * @returns The new thread ID
   */
  addCommentThread(thread: Omit<CommentThread, 'id'>): string {
    const id = generateCommentId();

    this.doc.transact(() => {
      const threadMap = new Y.Map<unknown>();

      threadMap.set('noteId', thread.noteId);
      threadMap.set('anchorStart', thread.anchorStart);
      threadMap.set('anchorEnd', thread.anchorEnd);
      threadMap.set('originalText', thread.originalText);
      threadMap.set('authorId', thread.authorId);
      threadMap.set('authorName', thread.authorName);
      threadMap.set('authorHandle', thread.authorHandle);
      threadMap.set('content', thread.content);
      if (thread.contentJson !== undefined) {
        threadMap.set('contentJson', thread.contentJson);
      }
      threadMap.set('created', thread.created);
      threadMap.set('modified', thread.modified);
      threadMap.set('resolved', thread.resolved);
      if (thread.resolvedBy !== undefined) {
        threadMap.set('resolvedBy', thread.resolvedBy);
      }
      if (thread.resolvedAt !== undefined) {
        threadMap.set('resolvedAt', thread.resolvedAt);
      }

      // Initialize empty arrays for replies and reactions
      threadMap.set('replies', new Y.Array<Y.Map<unknown>>());
      threadMap.set('reactions', new Y.Array<Y.Map<unknown>>());

      this.comments.set(id, threadMap);
    }, 'user');

    return id;
  }

  /**
   * Update a comment thread.
   */
  updateCommentThread(
    threadId: string,
    updates: Partial<
      Pick<CommentThread, 'content' | 'contentJson' | 'resolved' | 'resolvedBy' | 'resolvedAt'>
    >
  ): void {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) {
      throw new Error(`Thread ${threadId} not found`);
    }

    this.doc.transact(() => {
      if (updates.content !== undefined) {
        threadMap.set('content', updates.content);
      }
      if (updates.contentJson !== undefined) {
        threadMap.set('contentJson', updates.contentJson);
      }
      if (updates.resolved !== undefined) {
        threadMap.set('resolved', updates.resolved);
      }
      if (updates.resolvedBy !== undefined) {
        threadMap.set('resolvedBy', updates.resolvedBy);
      }
      if (updates.resolvedAt !== undefined) {
        threadMap.set('resolvedAt', updates.resolvedAt);
      }
      threadMap.set('modified', Date.now());
    }, 'user');
  }

  /**
   * Delete a comment thread.
   */
  deleteCommentThread(threadId: string): void {
    this.comments.delete(threadId);
  }

  /**
   * Get all replies for a thread.
   */
  getReplies(threadId: string): CommentReply[] {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return [];

    const repliesArray = threadMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
    if (!repliesArray) return [];

    return repliesArray.toArray().map((replyMap) => this.mapToReply(replyMap));
  }

  /**
   * Add a reply to a thread.
   * @returns The new reply ID
   */
  addReply(threadId: string, reply: Omit<CommentReply, 'id'>): string {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) {
      throw new Error(`Thread ${threadId} not found`);
    }

    const id = generateCommentId();

    this.doc.transact(() => {
      let repliesArray = threadMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
      if (!repliesArray) {
        repliesArray = new Y.Array<Y.Map<unknown>>();
        threadMap.set('replies', repliesArray);
      }

      const replyMap = new Y.Map<unknown>();
      replyMap.set('id', id);
      replyMap.set('threadId', reply.threadId);
      replyMap.set('authorId', reply.authorId);
      replyMap.set('authorName', reply.authorName);
      replyMap.set('authorHandle', reply.authorHandle);
      replyMap.set('content', reply.content);
      if (reply.contentJson !== undefined) {
        replyMap.set('contentJson', reply.contentJson);
      }
      replyMap.set('created', reply.created);
      replyMap.set('modified', reply.modified);

      repliesArray.push([replyMap]);
    }, 'user');

    return id;
  }

  /**
   * Update a reply.
   */
  updateReply(
    threadId: string,
    replyId: string,
    updates: Partial<Pick<CommentReply, 'content' | 'contentJson'>>
  ): void {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return;

    const repliesArray = threadMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
    if (!repliesArray) return;

    this.doc.transact(() => {
      for (let i = 0; i < repliesArray.length; i++) {
        const replyMap = repliesArray.get(i);
        if (replyMap.get('id') === replyId) {
          if (updates.content !== undefined) {
            replyMap.set('content', updates.content);
          }
          if (updates.contentJson !== undefined) {
            replyMap.set('contentJson', updates.contentJson);
          }
          replyMap.set('modified', Date.now());
          break;
        }
      }
    }, 'user');
  }

  /**
   * Delete a reply, along with any reactions targeting it (which would
   * otherwise be orphaned — permanently referencing a reply that no longer
   * exists).
   * @returns The IDs of any reactions removed along with the reply, so
   * callers can clean up their own caches (e.g. a SQLite mirror).
   */
  deleteReply(threadId: string, replyId: string): string[] {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return [];

    const repliesArray = threadMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
    if (!repliesArray) return [];

    const removedReactionIds: string[] = [];

    this.doc.transact(() => {
      for (let i = 0; i < repliesArray.length; i++) {
        const replyMap = repliesArray.get(i);
        if (replyMap.get('id') === replyId) {
          repliesArray.delete(i, 1);
          break;
        }
      }

      const reactionsArray = threadMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
      if (reactionsArray) {
        for (let i = reactionsArray.length - 1; i >= 0; i--) {
          const reactionMap = reactionsArray.get(i);
          if (
            reactionMap.get('targetType') === 'reply' &&
            reactionMap.get('targetId') === replyId
          ) {
            removedReactionIds.push(reactionMap.get('id') as string);
            reactionsArray.delete(i, 1);
          }
        }
      }
    }, 'user');

    return removedReactionIds.reverse();
  }

  /**
   * Get all reactions for a thread (includes reactions on thread and its replies).
   */
  getReactions(threadId: string): CommentReaction[] {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return [];

    const reactionsArray = threadMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
    if (!reactionsArray) return [];

    return reactionsArray.toArray().map((reactionMap) => this.mapToReaction(reactionMap));
  }

  /**
   * Add a reaction.
   * @returns The new reaction ID
   */
  addReaction(threadId: string, reaction: Omit<CommentReaction, 'id'>): string {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) {
      throw new Error(`Thread ${threadId} not found`);
    }

    const id = generateCommentId();

    this.doc.transact(() => {
      let reactionsArray = threadMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
      if (!reactionsArray) {
        reactionsArray = new Y.Array<Y.Map<unknown>>();
        threadMap.set('reactions', reactionsArray);
      }

      const reactionMap = new Y.Map<unknown>();
      reactionMap.set('id', id);
      reactionMap.set('targetType', reaction.targetType);
      reactionMap.set('targetId', reaction.targetId);
      reactionMap.set('emoji', reaction.emoji);
      reactionMap.set('authorId', reaction.authorId);
      reactionMap.set('authorName', reaction.authorName);
      reactionMap.set('created', reaction.created);

      reactionsArray.push([reactionMap]);
    }, 'user');

    return id;
  }

  /**
   * Remove a reaction.
   */
  removeReaction(threadId: string, reactionId: string): void {
    const threadMap = this.comments.get(threadId);
    if (!threadMap) return;

    const reactionsArray = threadMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
    if (!reactionsArray) return;

    for (let i = 0; i < reactionsArray.length; i++) {
      const reactionMap = reactionsArray.get(i);
      if (reactionMap.get('id') === reactionId) {
        reactionsArray.delete(i, 1);
        break;
      }
    }
  }

  // ============================================================================
  // PRIVATE HELPERS
  // ============================================================================

  private mapToThread(id: string, map: Y.Map<unknown>): CommentThread {
    const thread: CommentThread = {
      id,
      noteId: map.get('noteId') as EntityId,
      anchorStart: map.get('anchorStart') as Uint8Array,
      anchorEnd: map.get('anchorEnd') as Uint8Array,
      originalText: map.get('originalText') as string,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      authorHandle: map.get('authorHandle') as string,
      content: map.get('content') as string,
      created: map.get('created') as number,
      modified: map.get('modified') as number,
      resolved: map.get('resolved') as boolean,
    };
    // Only set optional properties if they have values (exactOptionalPropertyTypes)
    const resolvedBy = map.get('resolvedBy') as string | undefined;
    const resolvedAt = map.get('resolvedAt') as number | undefined;
    const contentJson = map.get('contentJson') as string | undefined;
    if (contentJson !== undefined) {
      thread.contentJson = contentJson;
    }
    if (resolvedBy !== undefined) {
      thread.resolvedBy = resolvedBy;
    }
    if (resolvedAt !== undefined) {
      thread.resolvedAt = resolvedAt;
    }
    return thread;
  }

  private mapToReply(map: Y.Map<unknown>): CommentReply {
    const reply: CommentReply = {
      id: map.get('id') as EntityId,
      threadId: map.get('threadId') as EntityId,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      authorHandle: map.get('authorHandle') as string,
      content: map.get('content') as string,
      created: map.get('created') as number,
      modified: map.get('modified') as number,
    };
    // Only set optional properties if they have values (exactOptionalPropertyTypes)
    const contentJson = map.get('contentJson') as string | undefined;
    if (contentJson !== undefined) {
      reply.contentJson = contentJson;
    }
    return reply;
  }

  private mapToReaction(map: Y.Map<unknown>): CommentReaction {
    return {
      id: map.get('id') as EntityId,
      targetType: map.get('targetType') as 'thread' | 'reply',
      targetId: map.get('targetId') as EntityId,
      emoji: map.get('emoji') as string,
      authorId: map.get('authorId') as string,
      authorName: map.get('authorName') as string,
      created: map.get('created') as number,
    };
  }

  // ============================================================================
  // COMMENT OBSERVERS
  // ============================================================================

  /**
   * Observe changes to comments (threads, replies, reactions).
   *
   * The callback is invoked for remote changes to the CRDT document.
   * This enables live sync of comment updates without requiring a note switch.
   *
   * @param callback - Called when comments change
   * @returns Unsubscribe function to remove all observers
   */
  observeComments(callback: (event: CommentChangeEvent) => void): () => void {
    const cleanupFns: (() => void)[] = [];

    // Helper: check if a Y.js transaction origin represents a remote change.
    // 'remote' = standard Y.js remote origin; 'sync' = from syncFromOtherInstances().
    // Accept unknown because Yjs transaction.origin is typed as any
    const isRemoteOrigin = (origin: unknown): boolean => origin === 'remote' || origin === 'sync';

    // Track thread-level observers so we can clean them up
    const threadObservers = new Map<string, (() => void)[]>();

    /**
     * Set up observers for a single thread's nested structures (replies, reactions)
     */
    const observeThread = (threadId: string, threadMap: Y.Map<unknown>) => {
      const threadCleanups: (() => void)[] = [];

      // Observe thread content changes
      const threadObserver = (events: Y.YMapEvent<unknown>) => {
        // Skip the initial replies/reactions array setup
        const changedKeys = Array.from(events.keysChanged);
        const isContentChange = changedKeys.some(
          (key) =>
            key === 'content' ||
            key === 'contentJson' ||
            key === 'resolved' ||
            key === 'resolvedBy' ||
            key === 'resolvedAt'
        );

        if (isContentChange) {
          const isRemote = isRemoteOrigin(events.transaction.origin);
          callback({ type: 'thread-update', threadId, isRemote });
        }
      };
      threadMap.observe(threadObserver);
      threadCleanups.push(() => threadMap.unobserve(threadObserver));

      // Observe replies array
      const repliesArray = threadMap.get('replies') as Y.Array<Y.Map<unknown>> | undefined;
      if (repliesArray) {
        const repliesObserver = (events: Y.YArrayEvent<Y.Map<unknown>>) => {
          const isRemote = isRemoteOrigin(events.transaction.origin);

          // Process deletions (items removed from array)
          for (const delta of events.changes.delta) {
            if ('delete' in delta && delta.delete) {
              // We don't know which reply was deleted, but the UI will refresh
              callback({ type: 'reply-delete', threadId, isRemote });
            }
            if ('insert' in delta && Array.isArray(delta.insert)) {
              for (const item of delta.insert) {
                const replyMap = item as Y.Map<unknown>;
                const replyId = replyMap.get('id') as string;
                callback({ type: 'reply-add', threadId, replyId, isRemote });
              }
            }
          }
        };
        repliesArray.observe(repliesObserver);
        threadCleanups.push(() => repliesArray.unobserve(repliesObserver));
      }

      // Observe reactions array
      const reactionsArray = threadMap.get('reactions') as Y.Array<Y.Map<unknown>> | undefined;
      if (reactionsArray) {
        const reactionsObserver = (events: Y.YArrayEvent<Y.Map<unknown>>) => {
          const isRemote = isRemoteOrigin(events.transaction.origin);

          for (const delta of events.changes.delta) {
            if ('delete' in delta && delta.delete) {
              callback({ type: 'reaction-delete', threadId, isRemote });
            }
            if ('insert' in delta && Array.isArray(delta.insert)) {
              for (const item of delta.insert) {
                const reactionMap = item as Y.Map<unknown>;
                const reactionId = reactionMap.get('id') as string;
                callback({ type: 'reaction-add', threadId, reactionId, isRemote });
              }
            }
          }
        };
        reactionsArray.observe(reactionsObserver);
        threadCleanups.push(() => reactionsArray.unobserve(reactionsObserver));
      }

      threadObservers.set(threadId, threadCleanups);
    };

    // Observe the main comments map for thread additions/deletions
    const commentsObserver = (events: Y.YMapEvent<Y.Map<unknown>>) => {
      const isRemote = isRemoteOrigin(events.transaction.origin);

      events.changes.keys.forEach((change, key) => {
        if (change.action === 'add') {
          // New thread added
          callback({ type: 'thread-add', threadId: key, isRemote });

          // Set up observers for the new thread
          const threadMap = this.comments.get(key);
          if (threadMap) {
            observeThread(key, threadMap);
          }
        } else if (change.action === 'delete') {
          // Thread deleted
          callback({ type: 'thread-delete', threadId: key, isRemote });

          // Clean up thread observers
          const threadCleanups = threadObservers.get(key);
          if (threadCleanups) {
            threadCleanups.forEach((cleanup) => cleanup());
            threadObservers.delete(key);
          }
        }
      });
    };
    this.comments.observe(commentsObserver);
    cleanupFns.push(() => this.comments.unobserve(commentsObserver));

    // Set up observers for existing threads
    this.comments.forEach((threadMap, threadId) => {
      observeThread(threadId, threadMap);
    });

    // Return cleanup function
    return () => {
      cleanupFns.forEach((cleanup) => cleanup());
      threadObservers.forEach((cleanups) => {
        cleanups.forEach((cleanup) => cleanup());
      });
      threadObservers.clear();
    };
  }

  // ============================================================================
  // TASK RELATIONSHIPS
  // ============================================================================

  /**
   * Get the relationships Y.Map (lazily initialized).
   * Structure: Map with 'blockers' and 'discoveredFrom' Y.Arrays
   */
  get relationships(): Y.Map<Y.Array<string>> {
    return this.doc.getMap('relationships');
  }

  /**
   * Get task relationships (blockers and discoveredFrom).
   * Returns empty arrays if not a task or relationships not initialized.
   */
  getRelationships(): { blockers: string[]; discoveredFrom: string[] } {
    const blockersArray = this.relationships.get('blockers');
    const discoveredFromArray = this.relationships.get('discoveredFrom');

    return {
      blockers: blockersArray ? blockersArray.toArray() : [],
      discoveredFrom: discoveredFromArray ? discoveredFromArray.toArray() : [],
    };
  }

  /**
   * Add a blocker task ID to this task's blockers list.
   * @param blockerId The task ID that blocks this task
   */
  addBlocker(blockerId: EntityId): void {
    this.doc.transact(() => {
      let blockersArray = this.relationships.get('blockers');
      if (!blockersArray) {
        blockersArray = new Y.Array<string>();
        this.relationships.set('blockers', blockersArray);
      }

      // Only add if not already present
      const blockers = blockersArray.toArray();
      if (!blockers.includes(blockerId)) {
        blockersArray.push([blockerId]);
      }
    }, 'user');
  }

  /**
   * Remove a blocker task ID from this task's blockers list.
   * @param blockerId The task ID to remove
   */
  removeBlocker(blockerId: EntityId): void {
    const blockersArray = this.relationships.get('blockers');
    if (!blockersArray) return;

    const blockers = blockersArray.toArray();
    const index = blockers.indexOf(blockerId);
    if (index !== -1) {
      blockersArray.delete(index, 1);
    }
  }

  /**
   * Add a discoveredFrom task ID to this task's discoveredFrom list.
   * @param sourceTaskId The task ID where this task was discovered from
   */
  addDiscoveredFrom(sourceTaskId: EntityId): void {
    this.doc.transact(() => {
      let discoveredFromArray = this.relationships.get('discoveredFrom');
      if (!discoveredFromArray) {
        discoveredFromArray = new Y.Array<string>();
        this.relationships.set('discoveredFrom', discoveredFromArray);
      }

      // Only add if not already present
      const discoveredFrom = discoveredFromArray.toArray();
      if (!discoveredFrom.includes(sourceTaskId)) {
        discoveredFromArray.push([sourceTaskId]);
      }
    }, 'user');
  }

  /**
   * Remove a discoveredFrom task ID from this task's discoveredFrom list.
   * @param sourceTaskId The task ID to remove
   */
  removeDiscoveredFrom(sourceTaskId: EntityId): void {
    const discoveredFromArray = this.relationships.get('discoveredFrom');
    if (!discoveredFromArray) return;

    const discoveredFrom = discoveredFromArray.toArray();
    const index = discoveredFrom.indexOf(sourceTaskId);
    if (index !== -1) {
      discoveredFromArray.delete(index, 1);
    }
  }
}
