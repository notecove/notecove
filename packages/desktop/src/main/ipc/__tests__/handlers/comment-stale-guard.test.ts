/**
 * Stale-doc guard for comment:updateThread and comment:updateReply (gh#92;
 * gh#131 code review Finding - Concurrency, applied project-wide). Both
 * overwrite existing content (a thread's content/contentJson/resolved fields,
 * or a reply's content/contentJson) rather than adding/removing by ID, so a
 * stale live note doc (missing updates already on disk) must be merged via
 * resolveLiveDocForEdit before the mutation proceeds - the same protection
 * chat-channel-handlers.ts's editMessage/updateChannel already have. Thread
 * add/delete and reply add/delete are additive/delete-by-ID and are
 * deliberately NOT guarded (no content can be silently lost that way), so
 * this suite only covers the two overwrite-style handlers.
 */

import * as Y from 'yjs';
import type { IpcMainInvokeEvent } from 'electron';
import { NoteDoc } from '@shared/crdt';
import {
  handleUpdateCommentThread,
  handleUpdateCommentReply,
} from '../../handlers/comment-handlers';
import type { HandlerContext } from '../../handlers/types';

const NOTE_ID = 'note-1';
const AUTHOR_ID = 'profile-1';
const mockEvent = {} as IpcMainInvokeEvent;

function makeLiveAndDisk() {
  const disk = new NoteDoc(NOTE_ID);
  const updates: Uint8Array[] = [];
  disk.doc.on('update', (u: Uint8Array) => updates.push(u));
  disk.initializeNote({
    id: NOTE_ID,
    created: 1,
    modified: 1,
    sdId: 'sd-1',
    folderId: null,
    deleted: false,
    pinned: false,
    isTask: false,
    title: 'Original title',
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
  const threadId = disk.addCommentThread({
    noteId: NOTE_ID,
    anchorStart: new Uint8Array(),
    anchorEnd: new Uint8Array(),
    originalText: 'selected text',
    authorId: AUTHOR_ID,
    authorName: 'Author',
    authorHandle: '@author',
    content: 'original comment',
    created: 1,
    modified: 1,
    resolved: false,
  });
  const replyId = disk.addReply(threadId, {
    threadId,
    authorId: AUTHOR_ID,
    authorName: 'Author',
    authorHandle: '@author',
    content: 'original reply',
    created: 1,
    modified: 1,
  });
  // The disk-only edit: live below will be missing this.
  disk.updateCommentThread(threadId, { resolved: true });

  const liveDoc = new Y.Doc({ guid: NOTE_ID });
  // live has init + addCommentThread + addReply but is missing the resolved update.
  updates.slice(0, -1).forEach((u) => Y.applyUpdate(liveDoc, u));
  const live = new NoteDoc(NOTE_ID, liveDoc);
  return { disk, live, threadId, replyId };
}

function buildCtx(opts: {
  live: NoteDoc;
  readDiskState: jest.Mock;
  reloadNote: jest.Mock;
}): HandlerContext {
  return {
    database: {
      getNote: jest.fn().mockResolvedValue({ id: NOTE_ID, sdId: 'sd-1' }),
      getTaskRepository: jest.fn().mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null),
      }),
      upsertCommentThread: jest.fn().mockResolvedValue(undefined),
      upsertCommentReply: jest.fn().mockResolvedValue(undefined),
    },
    storageManager: {
      readDiskState: opts.readDiskState,
    },
    crdtManager: {
      getNoteDoc: jest.fn(() => opts.live),
      getDocument: jest.fn(() => opts.live.doc),
      reloadNote: opts.reloadNote,
    },
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;
}

describe('comment stale live doc guard (gh#92)', () => {
  describe('comment:updateThread', () => {
    it('merges disk state into the live note doc before updating when stale', async () => {
      const { disk, live, threadId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadNote = jest.fn(async () => {
        Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      });
      const ctx = buildCtx({ live, readDiskState, reloadNote });

      const result = await handleUpdateCommentThread(ctx)(mockEvent, NOTE_ID, threadId, {
        content: 'edited comment',
      });

      expect(result.success).toBe(true);
      expect(reloadNote).toHaveBeenCalledWith(NOTE_ID);
      // The disk-only `resolved: true` update must have been merged in, not discarded.
      expect(live.getCommentThread(threadId)?.resolved).toBe(true);
      expect(live.getCommentThread(threadId)?.content).toBe('edited comment');
    });

    it('updates normally without reloading when the live doc is already fresh', async () => {
      const { disk, live, threadId } = makeLiveAndDisk();
      Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadNote = jest.fn();
      const ctx = buildCtx({ live, readDiskState, reloadNote });

      const result = await handleUpdateCommentThread(ctx)(mockEvent, NOTE_ID, threadId, {
        content: 'edited comment',
      });

      expect(result.success).toBe(true);
      expect(reloadNote).not.toHaveBeenCalled();
    });

    it('refuses the update instead of mutating the doc when the merge fails', async () => {
      const { disk, live, threadId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadNote = jest.fn().mockRejectedValue(new Error('disk read failed'));
      const ctx = buildCtx({ live, readDiskState, reloadNote });
      const originalContent = live.getCommentThread(threadId)?.content;

      const result = await handleUpdateCommentThread(ctx)(mockEvent, NOTE_ID, threadId, {
        content: 'edited comment',
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/Refusing to edit/);
      expect(live.getCommentThread(threadId)?.content).toEqual(originalContent);
    });
  });

  describe('comment:updateReply', () => {
    it('merges disk state into the live note doc before updating when stale', async () => {
      const { disk, live, threadId, replyId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadNote = jest.fn(async () => {
        Y.applyUpdate(live.doc, Y.encodeStateAsUpdate(disk.doc));
      });
      const ctx = buildCtx({ live, readDiskState, reloadNote });

      const result = await handleUpdateCommentReply(ctx)(mockEvent, NOTE_ID, threadId, replyId, {
        content: 'edited reply',
      });

      expect(result.success).toBe(true);
      expect(reloadNote).toHaveBeenCalledWith(NOTE_ID);
      expect(live.getCommentThread(threadId)?.resolved).toBe(true);
      const reply = live.getReplies(threadId).find((r) => r.id === replyId);
      expect(reply?.content).toBe('edited reply');
    });

    it('refuses the update instead of mutating the doc when the merge fails', async () => {
      const { disk, live, threadId, replyId } = makeLiveAndDisk();
      const readDiskState = jest.fn().mockImplementation(async () => {
        const clone = new Y.Doc();
        Y.applyUpdate(clone, Y.encodeStateAsUpdate(disk.doc));
        return clone;
      });
      const reloadNote = jest.fn().mockRejectedValue(new Error('disk read failed'));
      const ctx = buildCtx({ live, readDiskState, reloadNote });
      const originalReply = live.getReplies(threadId).find((r) => r.id === replyId);
      const originalContent = originalReply?.content;

      const result = await handleUpdateCommentReply(ctx)(mockEvent, NOTE_ID, threadId, replyId, {
        content: 'edited reply',
      });

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/Refusing to edit/);
      const replyAfter = live.getReplies(threadId).find((r) => r.id === replyId);
      expect(replyAfter?.content).toEqual(originalContent);
    });
  });
});
