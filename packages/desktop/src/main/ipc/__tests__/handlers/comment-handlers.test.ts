/**
 * Comment Handlers Tests
 *
 * Tests for comment thread, reply, and reaction IPC handlers.
 * Complex: CRDT + DB sync, dual-path loading, broadcasting.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockEvent,
  createMockNoteDoc,
  type AllMocks,
  type MockNoteDoc,
} from './test-utils';

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => `/mock/${name}`),
  },
}));

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

jest.mock('fs/promises', () => ({
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
}));

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
    exists: jest.fn().mockResolvedValue(false),
    mkdir: jest.fn().mockResolvedValue(undefined),
    readFile: jest.fn().mockRejectedValue(new Error('ENOENT')),
    writeFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
  })),
}));

jest.mock('../../../oembed', () => ({
  OEmbedService: jest.fn().mockImplementation(() => ({})),
}));

jest.mock('../../../database/oembed-repository', () => ({
  OEmbedRepository: jest.fn().mockImplementation(() => ({})),
}));

import { IPCHandlers } from '../../handlers';

describe('Comment Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let mockNoteDoc: MockNoteDoc;
  let broadcastCalls: [string, ...unknown[]][];
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();

    mocks = createAllMocks();
    mockNoteDoc = createMockNoteDoc();

    // Set up crdtManager.getNoteDoc to return our mock
    mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

    // Track broadcast calls
    broadcastCalls = [];

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));

    // Intercept broadcastToAll on the ctx object (the bound version used by handlers)
    const ctx = (handlers as any).ctx;
    const origBroadcast = ctx.broadcastToAll;
    ctx.broadcastToAll = (channel: string, ...rest: unknown[]) => {
      broadcastCalls.push([channel, ...rest]);
      origBroadcast(channel, ...rest);
    };
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  // =========================================================================
  // Thread handlers
  // =========================================================================

  describe('comment:getThreads', () => {
    it('returns threads from loaded noteDoc', async () => {
      const threads = [
        { id: 'thread-1', noteId: 'note-1', content: 'Hello' },
        { id: 'thread-2', noteId: 'note-1', content: 'World' },
      ];
      mockNoteDoc.getCommentThreads!.mockReturnValue(threads);

      const result = await invokeHandler('comment:getThreads', mockEvent, 'note-1');

      expect(result).toEqual(threads);
      expect(mocks.crdtManager.getNoteDoc).toHaveBeenCalledWith('note-1');
    });

    it('lazy-loads note when noteDoc is not loaded', async () => {
      // First call returns null (not loaded), then returns the doc after loading
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(mockNoteDoc);

      mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1' });
      mockNoteDoc.getCommentThreads!.mockReturnValue([{ id: 'thread-1' }]);

      const result = await invokeHandler<any[]>('comment:getThreads', mockEvent, 'note-1');

      expect(mocks.database.getNote).toHaveBeenCalledWith('note-1');
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('note-1', 'sd-1');
      expect(result).toHaveLength(1);
    });

    it('returns empty array when note does not exist in database', async () => {
      mocks.crdtManager.getNoteDoc.mockReturnValue(null);
      mocks.database.getNote.mockResolvedValue(null);

      const result = await invokeHandler('comment:getThreads', mockEvent, 'nonexistent');

      expect(result).toEqual([]);
    });

    it('returns empty array when note fails to load', async () => {
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(null); // Still null after load attempt

      mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1' });

      const result = await invokeHandler('comment:getThreads', mockEvent, 'note-1');

      expect(result).toEqual([]);
    });
  });

  describe('comment:addThread', () => {
    it('adds thread, syncs to DB, and broadcasts', async () => {
      mockNoteDoc.addCommentThread!.mockReturnValue('new-thread-id');
      const threadData = {
        id: 'new-thread-id',
        noteId: 'note-1',
        anchorStart: 0,
        anchorEnd: 10,
        originalText: 'hello',
        authorId: 'user-1',
        authorName: 'User',
        authorHandle: '@user',
        content: 'A comment',
        created: 1000,
        modified: 1000,
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
      };
      mockNoteDoc.getCommentThread!.mockReturnValue(threadData);

      const thread = {
        noteId: 'note-1',
        anchorStart: 0,
        anchorEnd: 10,
        originalText: 'hello',
        authorId: 'user-1',
        authorName: 'User',
        authorHandle: '@user',
        content: 'A comment',
        created: 1000,
        modified: 1000,
        resolved: false,
      };

      const result = await invokeHandler<any>('comment:addThread', mockEvent, 'note-1', thread);

      expect(result.success).toBe(true);
      expect(result.threadId).toBe('new-thread-id');
      expect(mockNoteDoc.addCommentThread).toHaveBeenCalledWith(thread);
      expect(mocks.database.upsertCommentThread).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'new-thread-id' })
      );
      expect(broadcastCalls).toContainEqual(['comment:threadAdded', 'note-1', 'new-thread-id']);
    });

    it('returns error when note is not loaded', async () => {
      mocks.crdtManager.getNoteDoc.mockReturnValue(null);

      const result = await invokeHandler<any>('comment:addThread', mockEvent, 'note-1', {});

      expect(result).toEqual({ success: false, error: 'Note not loaded' });
    });

    it('returns structured error when CRDT operation throws', async () => {
      mockNoteDoc.addCommentThread!.mockImplementation(() => {
        throw new Error('CRDT operation failed');
      });

      const result = await invokeHandler<any>('comment:addThread', mockEvent, 'note-1', {});

      expect(result.success).toBe(false);
      expect(result.error).toBe('CRDT operation failed');
    });
  });

  describe('comment:updateThread', () => {
    it('updates thread, syncs to DB, and broadcasts', async () => {
      const updatedData = {
        id: 'thread-1',
        noteId: 'note-1',
        anchorStart: 0,
        anchorEnd: 10,
        originalText: 'hello',
        authorId: 'user-1',
        authorName: 'User',
        authorHandle: '@user',
        content: 'Updated',
        created: 1000,
        modified: 2000,
        resolved: true,
        resolvedBy: 'user-1',
        resolvedAt: 2000,
      };
      mockNoteDoc.getCommentThread!.mockReturnValue(updatedData);

      const updates = {
        content: 'Updated',
        resolved: true,
        resolvedBy: 'user-1',
        resolvedAt: 2000,
      };

      const result = await invokeHandler<any>(
        'comment:updateThread',
        mockEvent,
        'note-1',
        'thread-1',
        updates
      );

      expect(result.success).toBe(true);
      expect(mockNoteDoc.updateCommentThread).toHaveBeenCalledWith('thread-1', updates);
      expect(mocks.database.upsertCommentThread).toHaveBeenCalled();
      expect(broadcastCalls).toContainEqual(['comment:threadUpdated', 'note-1', 'thread-1']);
    });
  });

  describe('comment:deleteThread', () => {
    it('deletes thread, cleans up DB (replies + reactions), and broadcasts', async () => {
      const result = await invokeHandler<any>(
        'comment:deleteThread',
        mockEvent,
        'note-1',
        'thread-1'
      );

      expect(result.success).toBe(true);
      expect(mockNoteDoc.deleteCommentThread).toHaveBeenCalledWith('thread-1');
      expect(mocks.database.deleteCommentThread).toHaveBeenCalledWith('thread-1');
      expect(mocks.database.deleteRepliesForThread).toHaveBeenCalledWith('thread-1');
      expect(mocks.database.deleteReactionsForTarget).toHaveBeenCalledWith('thread', 'thread-1');
      expect(broadcastCalls).toContainEqual(['comment:threadDeleted', 'note-1', 'thread-1']);
    });
  });

  // =========================================================================
  // Reply handlers
  // =========================================================================

  describe('comment:addReply', () => {
    it('adds reply, syncs to DB, and broadcasts', async () => {
      mockNoteDoc.addReply!.mockReturnValue('new-reply-id');
      mockNoteDoc.getReplies!.mockReturnValue([
        {
          id: 'new-reply-id',
          threadId: 'thread-1',
          authorId: 'user-1',
          authorName: 'User',
          authorHandle: '@user',
          content: 'A reply',
          created: 1000,
          modified: 1000,
        },
      ]);

      const reply = {
        threadId: 'thread-1',
        authorId: 'user-1',
        authorName: 'User',
        authorHandle: '@user',
        content: 'A reply',
        created: 1000,
        modified: 1000,
      };

      const result = await invokeHandler<any>(
        'comment:addReply',
        mockEvent,
        'note-1',
        'thread-1',
        reply
      );

      expect(result.success).toBe(true);
      expect(result.replyId).toBe('new-reply-id');
      expect(mocks.database.upsertCommentReply).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'new-reply-id' })
      );
      expect(broadcastCalls).toContainEqual([
        'comment:replyAdded',
        'note-1',
        'thread-1',
        'new-reply-id',
      ]);
    });
  });

  describe('comment:updateReply', () => {
    it('updates reply, syncs to DB, and broadcasts', async () => {
      mockNoteDoc.getReplies!.mockReturnValue([
        {
          id: 'reply-1',
          threadId: 'thread-1',
          authorId: 'user-1',
          authorName: 'User',
          authorHandle: '@user',
          content: 'Updated reply',
          created: 1000,
          modified: 2000,
        },
      ]);

      const result = await invokeHandler<any>(
        'comment:updateReply',
        mockEvent,
        'note-1',
        'thread-1',
        'reply-1',
        { content: 'Updated reply' }
      );

      expect(result.success).toBe(true);
      expect(mockNoteDoc.updateReply).toHaveBeenCalledWith('thread-1', 'reply-1', {
        content: 'Updated reply',
      });
      expect(mocks.database.upsertCommentReply).toHaveBeenCalled();
    });
  });

  describe('comment:deleteReply', () => {
    it('deletes reply from CRDT and DB, broadcasts', async () => {
      const result = await invokeHandler<any>(
        'comment:deleteReply',
        mockEvent,
        'note-1',
        'thread-1',
        'reply-1'
      );

      expect(result.success).toBe(true);
      expect(mockNoteDoc.deleteReply).toHaveBeenCalledWith('thread-1', 'reply-1');
      expect(mocks.database.deleteCommentReply).toHaveBeenCalledWith('reply-1');
      expect(broadcastCalls).toContainEqual([
        'comment:replyDeleted',
        'note-1',
        'thread-1',
        'reply-1',
      ]);
    });
  });

  describe('comment:getReplies', () => {
    it('returns replies from loaded noteDoc', async () => {
      const replies = [{ id: 'reply-1', content: 'Hello' }];
      mockNoteDoc.getReplies!.mockReturnValue(replies);

      const result = await invokeHandler('comment:getReplies', mockEvent, 'note-1', 'thread-1');

      expect(result).toEqual(replies);
      expect(mockNoteDoc.getReplies).toHaveBeenCalledWith('thread-1');
    });

    it('lazy-loads note when noteDoc is not loaded', async () => {
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(mockNoteDoc);
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1' });
      mockNoteDoc.getReplies!.mockReturnValue([]);

      await invokeHandler('comment:getReplies', mockEvent, 'note-1', 'thread-1');

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('note-1', 'sd-1');
    });
  });

  // =========================================================================
  // Reaction handlers
  // =========================================================================

  describe('comment:getReactions', () => {
    it('returns reactions from loaded noteDoc', async () => {
      const reactions = [{ id: 'reaction-1', emoji: '👍' }];
      mockNoteDoc.getReactions!.mockReturnValue(reactions);

      const result = await invokeHandler('comment:getReactions', mockEvent, 'note-1', 'thread-1');

      expect(result).toEqual(reactions);
    });

    it('lazy-loads note when noteDoc is not loaded', async () => {
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(mockNoteDoc);
      mocks.database.getNote.mockResolvedValue({ id: 'note-1', sdId: 'sd-1' });
      mockNoteDoc.getReactions!.mockReturnValue([]);

      await invokeHandler('comment:getReactions', mockEvent, 'note-1', 'thread-1');

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('note-1', 'sd-1');
    });
  });

  describe('comment:addReaction', () => {
    it('adds reaction, syncs to DB, and broadcasts', async () => {
      mockNoteDoc.addReaction!.mockReturnValue('new-reaction-id');
      mockNoteDoc.getReactions!.mockReturnValue([
        {
          id: 'new-reaction-id',
          targetType: 'thread',
          targetId: 'thread-1',
          emoji: '👍',
          authorId: 'user-1',
          authorName: 'User',
          created: 1000,
        },
      ]);

      const reaction = {
        targetType: 'thread' as const,
        targetId: 'thread-1',
        emoji: '👍',
        authorId: 'user-1',
        authorName: 'User',
        created: 1000,
      };

      const result = await invokeHandler<any>(
        'comment:addReaction',
        mockEvent,
        'note-1',
        'thread-1',
        reaction
      );

      expect(result.success).toBe(true);
      expect(result.reactionId).toBe('new-reaction-id');
      expect(mocks.database.upsertCommentReaction).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'new-reaction-id', emoji: '👍' })
      );
    });
  });

  describe('comment:removeReaction', () => {
    it('removes reaction from CRDT and DB, broadcasts', async () => {
      const result = await invokeHandler<any>(
        'comment:removeReaction',
        mockEvent,
        'note-1',
        'thread-1',
        'reaction-1'
      );

      expect(result.success).toBe(true);
      expect(mockNoteDoc.removeReaction).toHaveBeenCalledWith('thread-1', 'reaction-1');
      expect(mocks.database.deleteCommentReaction).toHaveBeenCalledWith('reaction-1');
      expect(broadcastCalls).toContainEqual([
        'comment:reactionRemoved',
        'note-1',
        'thread-1',
        'reaction-1',
      ]);
    });
  });
});
