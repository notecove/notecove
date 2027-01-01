/**
 * Chat Channel IPC Handlers Tests
 *
 * Tests for the chatChannel:list/get/getMessages/postMessage/addReply/addReaction
 * IPC handlers, modeled on comment-handlers.test.ts.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockEvent,
  createMockChannelDoc,
  type AllMocks,
  type MockChannelDoc,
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

describe('Chat Channel IPC Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let mockChannelDoc: MockChannelDoc;
  let broadcastCalls: [string, ...unknown[]][];
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();

    mocks = createAllMocks();
    mockChannelDoc = createMockChannelDoc();

    mocks.crdtManager.getChannelDoc.mockReturnValue(mockChannelDoc);

    broadcastCalls = [];

    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));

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

  describe('chatChannel:list', () => {
    it('reads channels for an SD from the database cache', async () => {
      mocks.database.getChatChannelRepository().getChannelsForSD.mockResolvedValue([
        {
          id: 'channel-1',
          sdId: 'sd-1',
          name: 'General',
          participantsJson: '["user-1","user-2"]',
          pinnedLinkId: null,
          deleted: false,
          purged: false,
          created: 1000,
          modified: 1000,
        },
      ]);

      const result = await invokeHandler<any[]>('chatChannel:list', mockEvent, 'sd-1');

      expect(mocks.database.getChatChannelRepository().getChannelsForSD).toHaveBeenCalledWith(
        'sd-1'
      );
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participants: ['user-1', 'user-2'],
      });
    });
  });

  describe('chatChannel:create', () => {
    it('creates a channel, caches it, and broadcasts chatChannel:created', async () => {
      const repo = mocks.database.getChatChannelRepository();
      mockChannelDoc.getMetadata!.mockReturnValue({
        id: 'mock-uuid-1',
        sdId: 'sd-1',
        name: 'project-updates',
        participants: ['user-1'],
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });

      const result = await invokeHandler<{
        success: boolean;
        channelId?: string;
        channel?: any;
        error?: string;
      }>('chatChannel:create', mockEvent, 'sd-1', 'project-updates', ['user-1']);

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith(expect.any(String), 'sd-1');
      expect(mockChannelDoc.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          sdId: 'sd-1',
          name: 'project-updates',
          participants: ['user-1'],
          deleted: false,
        })
      );
      expect(repo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({ sdId: 'sd-1', name: 'project-updates' })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith(expect.any(String));
      expect(result.success).toBe(true);
      expect(result.channel).toMatchObject({ sdId: 'sd-1', name: 'project-updates' });
      expect(broadcastCalls).toContainEqual([
        'chatChannel:created',
        { channelId: result.channelId, sdId: 'sd-1' },
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md "CLI Mutation Tenet:
      // CRDT Before SQL"): the CRDT doc must be unloaded (which flushes its
      // disk write and awaits it) before the SQL cache is written, so a crash
      // between the two never leaves SQL ahead of the CRDT source of truth.
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result for an empty name, without touching the CRDT', async () => {
      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:create',
        mockEvent,
        'sd-1',
        '   '
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/required/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:get', () => {
    it('returns null for a missing channel', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<unknown>('chatChannel:get', mockEvent, 'missing');

      expect(result).toBeNull();
    });

    it('returns the channel response for an existing channel', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });

      const result = await invokeHandler<any>('chatChannel:get', mockEvent, 'channel-1');

      expect(result).toMatchObject({ id: 'channel-1', name: 'General' });
    });
  });

  describe('chatChannel:getReadState / markChannelRead / getUnreadChannelIds (gh#131 unread indicators)', () => {
    it('getReadState returns the fully-unread default for a channel never marked read', async () => {
      const result = await invokeHandler<{
        lastReadCreated: number;
        lastReadMessageId: string | null;
      }>('chatChannel:getReadState', mockEvent, 'channel-1');

      expect(result).toEqual({ lastReadCreated: 0, lastReadMessageId: null });
    });

    it('markChannelRead marks the channel read up to its current latest message, via the single-row lookup (gh#131 code review Finding #8)', async () => {
      mocks.database.getChatChannelRepository().getLatestMessageForChannel.mockResolvedValue({
        id: 'message-2',
        created: 3000,
      });
      mocks.database
        .getChatChannelRepository()
        .getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });

      await invokeHandler<void>('chatChannel:markChannelRead', mockEvent, 'channel-1');

      expect(
        mocks.database.getChatChannelRepository().getLatestMessageForChannel
      ).toHaveBeenCalledWith('channel-1');
      expect(
        mocks.database.getChatChannelRepository().getMessagesForChannel
      ).not.toHaveBeenCalled();
      expect(mocks.database.getChatChannelReadStateRepository().markRead).toHaveBeenCalledWith(
        'channel-1',
        3000,
        'message-2'
      );

      const result = await invokeHandler<{ lastReadCreated: number }>(
        'chatChannel:getReadState',
        mockEvent,
        'channel-1'
      );
      expect(result).toEqual({ lastReadCreated: 3000, lastReadMessageId: 'message-2' });

      expect(broadcastCalls).toContainEqual(['chatChannel:readStateChanged', 'channel-1', 'sd-1']);
    });

    it('markChannelRead is a no-op for a channel with no messages', async () => {
      mocks.database.getChatChannelRepository().getLatestMessageForChannel.mockResolvedValue(null);

      await invokeHandler<void>('chatChannel:markChannelRead', mockEvent, 'channel-1');

      expect(mocks.database.getChatChannelReadStateRepository().markRead).not.toHaveBeenCalled();
    });

    it('getUnreadChannelIds reports only channels whose latest message is newer than the read state', async () => {
      mocks.database
        .getChatChannelRepository()
        .getChannelsForSD.mockResolvedValue([
          { id: 'channel-1' },
          { id: 'channel-2' },
          { id: 'channel-3' },
        ]);
      mocks.database.getChatChannelRepository().getLatestMessageTimestamps.mockResolvedValue(
        new Map([
          ['channel-1', 5000],
          ['channel-2', 1000],
          // channel-3 has no messages at all
        ])
      );
      mocks.database.getChatChannelReadStateRepository().markRead('channel-2', 1000, 'message-x');
      // channel-1 left at the fully-unread default (0) -> unread

      const result = await invokeHandler<string[]>(
        'chatChannel:getUnreadChannelIds',
        mockEvent,
        'sd-1'
      );

      expect(result).toEqual(['channel-1']);
    });
  });

  describe('chatChannel:getThreads / markThreadRead (gh#131 Threads nav item)', () => {
    it('getThreads returns unread-first threads this profile started or replied to', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannelsForSD.mockResolvedValue([
        { id: 'channel-1', sdId: 'sd-1', name: 'general' },
        { id: 'channel-2', sdId: 'sd-1', name: 'random' },
      ]);
      repo.getThreadRootMessagesForProfile.mockResolvedValue([
        {
          id: 'message-1',
          channelId: 'channel-1',
          authorId: 'user-1',
          authorName: 'Alice',
          authorHandle: '@alice',
          content: 'already read thread',
          contentJson: null,
          created: 1000,
          modified: 1000,
          editedAt: null,
          deleted: false,
          deletedAt: null,
          embeddedLinksJson: null,
        },
        {
          id: 'message-2',
          channelId: 'channel-2',
          authorId: 'user-1',
          authorName: 'Alice',
          authorHandle: '@alice',
          content: 'unread thread',
          contentJson: null,
          created: 500,
          modified: 500,
          editedAt: null,
          deleted: false,
          deletedAt: null,
          embeddedLinksJson: null,
        },
      ]);
      repo.getRepliesForMessage.mockImplementation((messageId: string) =>
        Promise.resolve(
          messageId === 'message-1'
            ? [{ id: 'reply-1', messageId: 'message-1', authorId: 'user-2', created: 2000 }]
            : [{ id: 'reply-2', messageId: 'message-2', authorId: 'user-2', created: 3000 }]
        )
      );
      mocks.database.getChatThreadReadStateRepository().markRead('message-1', 2000, 'reply-1');
      // message-2 left at the fully-unread default -> unread

      const result = await invokeHandler<any[]>(
        'chatChannel:getThreads',
        mockEvent,
        'sd-1',
        'user-1'
      );

      expect(result).toHaveLength(2);
      expect(result[0].message.id).toBe('message-2');
      expect(result[0].unread).toBe(true);
      expect(result[0].channelName).toBe('random');
      expect(result[1].message.id).toBe('message-1');
      expect(result[1].unread).toBe(false);
    });

    it("does not mark a thread unread when the latest activity is this profile's own reply", async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannelsForSD.mockResolvedValue([{ id: 'channel-1', sdId: 'sd-1', name: 'general' }]);
      repo.getThreadRootMessagesForProfile.mockResolvedValue([
        {
          id: 'message-1',
          channelId: 'channel-1',
          authorId: 'user-2',
          authorName: 'Bob',
          authorHandle: '@bob',
          content: 'root message',
          contentJson: null,
          created: 1000,
          modified: 1000,
          editedAt: null,
          deleted: false,
          deletedAt: null,
          embeddedLinksJson: null,
        },
      ]);
      // The read state reflects having read up through Bob's root message
      // only; this profile (user-1) then posted a reply after that, so the
      // reply's timestamp is newer than lastReadCreated - but since this
      // profile authored it, it must not count as "unread" for them.
      mocks.database.getChatThreadReadStateRepository().markRead('message-1', 1000, null);
      repo.getRepliesForMessage.mockResolvedValue([
        { id: 'reply-1', messageId: 'message-1', authorId: 'user-1', created: 2000 },
      ]);

      const result = await invokeHandler<any[]>(
        'chatChannel:getThreads',
        mockEvent,
        'sd-1',
        'user-1'
      );

      expect(result).toHaveLength(1);
      expect(result[0].unread).toBe(false);
    });

    it("markThreadRead marks the thread read up to its current latest reply, and broadcasts the root message channel's sdId so renderer listeners can scope to it (gh#131 code review Finding - Performance: unscoped live-update listeners)", async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getRepliesForMessage.mockResolvedValue([
        { id: 'reply-1', messageId: 'message-1', created: 1000 },
        { id: 'reply-2', messageId: 'message-1', created: 3000 },
        { id: 'reply-3', messageId: 'message-1', created: 2000 },
      ]);
      repo.getMessage.mockResolvedValue({ id: 'message-1', channelId: 'channel-1' });
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });

      await invokeHandler<void>('chatChannel:markThreadRead', mockEvent, 'message-1');

      expect(mocks.database.getChatThreadReadStateRepository().markRead).toHaveBeenCalledWith(
        'message-1',
        3000,
        'reply-2'
      );
      expect(broadcastCalls).toContainEqual([
        'chatChannel:threadReadStateChanged',
        'message-1',
        'sd-1',
      ]);
    });

    it('markThreadRead broadcasts a null sdId when the root message/channel can no longer be resolved', async () => {
      mocks.database
        .getChatChannelRepository()
        .getRepliesForMessage.mockResolvedValue([
          { id: 'reply-1', messageId: 'message-1', created: 1000 },
        ]);

      await invokeHandler<void>('chatChannel:markThreadRead', mockEvent, 'message-1');

      expect(broadcastCalls).toContainEqual([
        'chatChannel:threadReadStateChanged',
        'message-1',
        null,
      ]);
    });

    it('markThreadRead is a no-op for a message with no replies', async () => {
      mocks.database.getChatChannelRepository().getRepliesForMessage.mockResolvedValue([]);

      await invokeHandler<void>('chatChannel:markThreadRead', mockEvent, 'message-1');

      expect(mocks.database.getChatThreadReadStateRepository().markRead).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:getMessages', () => {
    it('returns messages with replies/reactions and delivered:true for link-free messages', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessagesForChannel.mockResolvedValue([
        {
          id: 'message-1',
          channelId: 'channel-1',
          authorId: 'user-1',
          authorName: 'Alice',
          authorHandle: '@alice',
          content: 'hello',
          contentJson: null,
          created: 1000,
          modified: 1000,
          editedAt: null,
          deleted: false,
          deletedAt: null,
          embeddedLinksJson: null,
        },
      ]);
      repo.getRepliesForMessage.mockResolvedValue([]);
      repo.getReactionsForTarget.mockResolvedValue([]);

      const result = await invokeHandler<{ messages: any[]; nextCursor: string | null }>(
        'chatChannel:getMessages',
        mockEvent,
        'channel-1'
      );

      expect(result.messages).toHaveLength(1);
      expect(result.messages[0]).toMatchObject({
        id: 'message-1',
        content: 'hello',
        delivered: true,
      });
      expect(result.nextCursor).toBeNull();
    });

    it('throws when the channel does not exist', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      await expect(invokeHandler('chatChannel:getMessages', mockEvent, 'missing')).rejects.toThrow(
        'not found'
      );
    });

    it('pushes the cursor and limit into getMessagesForChannel instead of fetching every message (gh#131 code review Finding #8)', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessagesForChannel.mockResolvedValue([]);
      repo.getRepliesForMessage.mockResolvedValue([]);
      repo.getReactionsForTarget.mockResolvedValue([]);

      await invokeHandler('chatChannel:getMessages', mockEvent, 'channel-1', {
        since: '1000:last-msg',
        limit: 10,
      });

      expect(repo.getMessagesForChannel).toHaveBeenCalledWith(
        'channel-1',
        expect.objectContaining({ limit: 11 })
      );
      const [, callOptions] = repo.getMessagesForChannel.mock.calls[0] as [
        string,
        { after?: unknown },
      ];
      expect(callOptions.after).toBeDefined();
    });

    it('reports hasMore/nextCursor from a page-sized-plus-one SQL result, without an unbounded fetch', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      const makeMsg = (id: string, created: number): any => ({
        id,
        channelId: 'channel-1',
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: 'hi',
        contentJson: null,
        created,
        modified: created,
        editedAt: null,
        deleted: false,
        deletedAt: null,
        embeddedLinksJson: null,
      });
      // One more row than the requested limit, simulating SQL LIMIT (limit+1).
      repo.getMessagesForChannel.mockResolvedValue([makeMsg('m1', 1000), makeMsg('m2', 2000)]);
      repo.getRepliesForMessage.mockResolvedValue([]);
      repo.getReactionsForTarget.mockResolvedValue([]);

      const result = await invokeHandler<{ messages: any[]; nextCursor: string | null }>(
        'chatChannel:getMessages',
        mockEvent,
        'channel-1',
        { limit: 1 }
      );

      expect(result.messages).toHaveLength(1);
      expect(result.messages[0].id).toBe('m1');
      expect(result.nextCursor).not.toBeNull();
    });
  });

  describe('chatChannel:postMessage', () => {
    it('loads the channel doc, adds the message, caches it, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      mockChannelDoc.addMessage!.mockReturnValue('message-1');
      mockChannelDoc.getMessage!.mockReturnValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"text":"hello"}',
        created: 1000,
        modified: 1000,
        editedAt: null,
        deleted: false,
        deletedAt: null,
        embeddedLinks: [],
      });

      const result = await invokeHandler<{
        success: boolean;
        messageId?: string;
        message?: any;
      }>('chatChannel:postMessage', mockEvent, 'channel-1', {
        content: 'hello',
        format: 'markdown',
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
      });

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.addMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          authorId: 'test-profile-id',
          authorName: 'Alice',
          authorHandle: '@alice',
        })
      );
      expect(repo.upsertMessage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'message-1', channelId: 'channel-1' })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(result.messageId).toBe('message-1');
      expect(broadcastCalls).toContainEqual([
        'chatChannel:messageAdded',
        'channel-1',
        'message-1',
        'sd-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('uses ctx.profileId as the author id, ignoring a forged input.authorId (gh#131 code review Finding #6)', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      mockChannelDoc.addMessage!.mockReturnValue('message-1');
      mockChannelDoc.getMessage!.mockReturnValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'test-profile-id',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"text":"hello"}',
        created: 1000,
        modified: 1000,
        editedAt: null,
        deleted: false,
        deletedAt: null,
        embeddedLinks: [],
      });

      await invokeHandler<{ success: boolean; messageId?: string }>(
        'chatChannel:postMessage',
        mockEvent,
        'channel-1',
        {
          content: 'hello',
          format: 'markdown',
          authorId: 'someone-elses-profile-id',
          authorName: 'Alice',
          authorHandle: '@alice',
        }
      );

      expect(mockChannelDoc.addMessage).toHaveBeenCalledWith(
        expect.objectContaining({ authorId: 'test-profile-id' })
      );
    });

    it('marks a message with embedded links delivered immediately for the sender, without gating on receiver sync state (gh#131)', async () => {
      // The sender's own instance already has full local data for anything it
      // linked when composing the message - it should never show "Catching
      // up" on its own just-sent message, even though no note/task sync-state
      // cache row exists yet (that cache is populated by the sync pipeline,
      // not by local authoring).
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      mockChannelDoc.addMessage!.mockReturnValue('message-1');
      mockChannelDoc.getMessage!.mockReturnValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"text":"[[T:task-1|My Task]]"}',
        created: 1000,
        modified: 1000,
        editedAt: null,
        deleted: false,
        deletedAt: null,
        embeddedLinks: [
          { itemType: 'task', itemId: 'task-1', vectorClock: { 'user-1': 1 }, label: 'My Task' },
        ],
      });
      // No cached sync state for the linked task - simulates a brand-new,
      // never-synced item on the sender's own instance.
      mocks.database.getTaskSyncStateRepository().getTaskSyncState = jest
        .fn()
        .mockResolvedValue(null);

      const result = await invokeHandler<{
        success: boolean;
        messageId?: string;
        message?: { delivered?: boolean; pending?: unknown[] };
      }>('chatChannel:postMessage', mockEvent, 'channel-1', {
        content: '[[T:task-1|My Task]]',
        format: 'markdown',
        authorId: 'user-1',
        authorName: 'Alice',
        authorHandle: '@alice',
      });

      expect(result.success).toBe(true);
      expect(result.message?.delivered).toBe(true);
      expect(result.message?.pending).toEqual([]);
      expect(
        mocks.database.getChatMessageDeliveryCacheRepository().markDelivered
      ).toHaveBeenCalledWith('message-1', expect.any(Number));
    });

    it('returns a failure result when the channel does not exist, without touching the CRDT', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:postMessage',
        mockEvent,
        'missing',
        { content: 'hello', authorId: 'user-1', authorName: 'Alice', authorHandle: '@alice' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });

    it('returns a failure result for empty content', async () => {
      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:postMessage',
        mockEvent,
        'channel-1',
        { content: '   ', authorId: 'user-1', authorName: 'Alice', authorHandle: '@alice' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/required/i);
    });
  });

  describe('chatChannel:addReply', () => {
    it('loads the channel doc, adds the reply, caches it, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({ id: 'message-1', channelId: 'channel-1' });
      mockChannelDoc.addReply!.mockReturnValue('reply-1');
      const createdReply = {
        id: 'reply-1',
        messageId: 'message-1',
        authorId: 'test-profile-id',
        authorName: 'Bob',
        authorHandle: '@bob',
        content: '',
        contentJson: '{"text":"hi"}',
        created: 2000,
        modified: 2000,
      };
      mockChannelDoc.getReplies!.mockReturnValue([createdReply]);

      const result = await invokeHandler<{ success: boolean; replyId?: string }>(
        'chatChannel:addReply',
        mockEvent,
        'channel-1',
        'message-1',
        { content: 'hi', authorId: 'user-2', authorName: 'Bob', authorHandle: '@bob' }
      );

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.addReply).toHaveBeenCalledWith(
        'message-1',
        expect.objectContaining({ authorId: 'test-profile-id', authorHandle: '@bob' })
      );
      expect(repo.upsertReply).toHaveBeenCalledWith(expect.objectContaining({ id: 'reply-1' }));
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(result.replyId).toBe('reply-1');
      expect(broadcastCalls).toContainEqual([
        'chatChannel:replyAdded',
        'channel-1',
        'message-1',
        'reply-1',
        'sd-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertReply.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the message does not exist', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });
      repo.getMessage.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:addReply',
        mockEvent,
        'channel-1',
        'missing-message',
        { content: 'hi', authorId: 'user-2', authorName: 'Bob', authorHandle: '@bob' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });
  });

  describe('chatChannel:addReaction', () => {
    it('loads the channel doc, adds the reaction, caches it, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({ id: 'message-1', channelId: 'channel-1' });
      mockChannelDoc.addReaction!.mockReturnValue('reaction-1');
      const createdReaction = {
        id: 'reaction-1',
        targetType: 'message',
        targetId: 'message-1',
        emoji: '👍',
        authorId: 'test-profile-id',
        authorName: 'Bob',
        created: 3000,
      };
      mockChannelDoc.getReactions!.mockReturnValue([createdReaction]);

      const result = await invokeHandler<{ success: boolean; reactionId?: string }>(
        'chatChannel:addReaction',
        mockEvent,
        'channel-1',
        'message-1',
        { emoji: '👍', authorId: 'user-2', authorName: 'Bob' }
      );

      expect(mockChannelDoc.addReaction).toHaveBeenCalledWith(
        'message-1',
        expect.objectContaining({ emoji: '👍', authorId: 'test-profile-id' })
      );
      expect(repo.upsertReaction).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'reaction-1' })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(result.reactionId).toBe('reaction-1');
      expect(broadcastCalls).toContainEqual([
        'chatChannel:reactionAdded',
        'channel-1',
        'message-1',
        'reaction-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertReaction.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result for empty emoji', async () => {
      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:addReaction',
        mockEvent,
        'channel-1',
        'message-1',
        { emoji: '', authorId: 'user-2', authorName: 'Bob' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/required/i);
    });

    it('adds a reply-targeted reaction when targetType/targetId name a reply', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({ id: 'message-1', channelId: 'channel-1' });
      repo.getRepliesForMessage.mockResolvedValue([{ id: 'reply-1', messageId: 'message-1' }]);
      mockChannelDoc.addReaction!.mockReturnValue('reaction-2');
      const createdReaction = {
        id: 'reaction-2',
        targetType: 'reply',
        targetId: 'reply-1',
        emoji: '🎉',
        authorId: 'test-profile-id',
        authorName: 'Bob',
        created: 3000,
      };
      mockChannelDoc.getReactions!.mockReturnValue([createdReaction]);

      const result = await invokeHandler<{ success: boolean; reactionId?: string }>(
        'chatChannel:addReaction',
        mockEvent,
        'channel-1',
        'message-1',
        {
          emoji: '🎉',
          authorId: 'user-2',
          authorName: 'Bob',
          targetType: 'reply',
          targetId: 'reply-1',
        }
      );

      expect(mockChannelDoc.addReaction).toHaveBeenCalledWith(
        'message-1',
        expect.objectContaining({ targetType: 'reply', targetId: 'reply-1', emoji: '🎉' })
      );
      expect(result.success).toBe(true);
      expect(result.reactionId).toBe('reaction-2');
    });
  });

  describe('chatChannel:removeReaction', () => {
    it('loads the channel doc, removes the reaction, deletes it from cache, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({ id: 'message-1', channelId: 'channel-1' });

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:removeReaction',
        mockEvent,
        'channel-1',
        'message-1',
        'reaction-1'
      );

      expect(mockChannelDoc.removeReaction).toHaveBeenCalledWith('message-1', 'reaction-1');
      expect(repo.deleteReaction).toHaveBeenCalledWith('reaction-1');
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(broadcastCalls).toContainEqual([
        'chatChannel:reactionRemoved',
        'channel-1',
        'message-1',
        'reaction-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const deleteOrder = repo.deleteReaction.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(deleteOrder);
    });

    it('returns a failure result when the channel is not found', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:removeReaction',
        mockEvent,
        'channel-1',
        'message-1',
        'reaction-1'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });

    it('returns a failure result when the message is not found', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:removeReaction',
        mockEvent,
        'channel-1',
        'missing-message',
        'reaction-1'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });
  });

  describe('chatChannel:refreshPendingLink', () => {
    it('forces a fresh delivery check and returns the updated message', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        embeddedLinksJson: null,
      });
      repo.getRepliesForMessage.mockResolvedValue([]);
      repo.getReactionsForTarget.mockResolvedValue([]);

      const result = await invokeHandler<{ success: boolean; message?: unknown }>(
        'chatChannel:refreshPendingLink',
        mockEvent,
        'channel-1',
        'message-1',
        { itemType: 'note', itemId: 'note-1' }
      );

      expect(mocks.crdtManager.syncFromOtherInstances).toHaveBeenCalledWith('note-1', 'sd-1');
      expect(result.success).toBe(true);
      expect(result.message).toBeDefined();
    });

    it('returns a failure result instead of throwing when the sync primitive rejects', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        embeddedLinksJson: null,
      });
      mocks.crdtManager.syncFromOtherInstances.mockRejectedValue(new Error('disk unavailable'));

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:refreshPendingLink',
        mockEvent,
        'channel-1',
        'message-1',
        { itemType: 'note', itemId: 'note-1' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/disk unavailable/);
    });
  });

  describe('chatChannel:editMessage', () => {
    it('loads the channel doc, edits the message, caches it, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'test-profile-id',
      });
      mockChannelDoc.getMessage!.mockReturnValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'test-profile-id',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: '{"text":"edited"}',
        created: 1000,
        modified: 2000,
        editedAt: 2000,
        deleted: false,
        deletedAt: null,
        embeddedLinks: [],
      });

      const result = await invokeHandler<{ success: boolean; message?: any }>(
        'chatChannel:editMessage',
        mockEvent,
        'channel-1',
        'message-1',
        { content: 'edited', format: 'markdown' }
      );

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.editMessage).toHaveBeenCalledWith(
        'message-1',
        expect.objectContaining({ contentJson: expect.any(String) })
      );
      expect(repo.upsertMessage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'message-1', editedAt: 2000 })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(broadcastCalls).toContainEqual([
        'chatChannel:messageEdited',
        'channel-1',
        'message-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the message does not exist', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });
      repo.getMessage.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:editMessage',
        mockEvent,
        'channel-1',
        'missing-message',
        { content: 'edited' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });

    it('returns a failure result for empty content', async () => {
      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:editMessage',
        mockEvent,
        'channel-1',
        'message-1',
        { content: '   ' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/required/i);
    });

    it('refuses to edit a message authored by a different profile (gh#131 code review Finding #7)', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'someone-elses-profile-id',
      });

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:editMessage',
        mockEvent,
        'channel-1',
        'message-1',
        { content: 'edited', format: 'markdown' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not authorized/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:deleteMessage', () => {
    it('loads the channel doc, soft-deletes the message, caches it, and broadcasts', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '[]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'test-profile-id',
      });
      mockChannelDoc.getMessage!.mockReturnValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'test-profile-id',
        authorName: 'Alice',
        authorHandle: '@alice',
        content: '',
        contentJson: null,
        created: 1000,
        modified: 2000,
        editedAt: null,
        deleted: true,
        deletedAt: 2000,
        embeddedLinks: [],
      });

      const result = await invokeHandler<{ success: boolean; message?: any }>(
        'chatChannel:deleteMessage',
        mockEvent,
        'channel-1',
        'message-1'
      );

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.deleteMessage).toHaveBeenCalledWith('message-1');
      expect(repo.upsertMessage).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'message-1', deleted: true, deletedAt: 2000 })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(broadcastCalls).toContainEqual([
        'chatChannel:messageDeleted',
        'channel-1',
        'message-1',
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the message does not exist', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });
      repo.getMessage.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:deleteMessage',
        mockEvent,
        'channel-1',
        'missing-message'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });

    it('refuses to delete a message authored by a different profile (gh#131 code review Finding #7)', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({ id: 'channel-1', sdId: 'sd-1' });
      repo.getMessage.mockResolvedValue({
        id: 'message-1',
        channelId: 'channel-1',
        authorId: 'someone-elses-profile-id',
      });

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:deleteMessage',
        mockEvent,
        'channel-1',
        'message-1'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not authorized/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:delete', () => {
    it('soft-deletes the channel, upserts the cache, and broadcasts chatChannel:deleted', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '["user-1"]',
        pinnedLinkId: null,
        deleted: true,
        purged: false,
        created: 1000,
        modified: 2000,
      });
      mockChannelDoc.getMetadata!.mockReturnValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participants: ['user-1'],
        pinnedLinkId: null,
        deleted: true,
        purged: false,
        created: 1000,
        modified: 2000,
      });

      const result = await invokeHandler<{ success: boolean; channel?: any }>(
        'chatChannel:delete',
        mockEvent,
        'channel-1'
      );

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.deleteChannel).toHaveBeenCalled();
      expect(repo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'channel-1', deleted: true })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(broadcastCalls).toContainEqual([
        'chatChannel:deleted',
        { channelId: 'channel-1', sdId: 'sd-1' },
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the channel does not exist', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:delete',
        mockEvent,
        'missing'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:update', () => {
    it('updates the channel name/description, upserts the cache, and broadcasts chatChannel:updated', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '["user-1"]',
        pinnedLinkId: null,
        description: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 1000,
      });
      mockChannelDoc.getMetadata!.mockReturnValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'Renamed',
        participants: ['user-1'],
        pinnedLinkId: null,
        description: 'Where we talk',
        deleted: false,
        purged: false,
        created: 1000,
        modified: 2000,
      });

      const result = await invokeHandler<{ success: boolean; channel?: any }>(
        'chatChannel:update',
        mockEvent,
        'channel-1',
        { name: 'Renamed', description: 'Where we talk' }
      );

      expect(mocks.crdtManager.loadChannel).toHaveBeenCalledWith('channel-1', 'sd-1');
      expect(mockChannelDoc.updateMetadata).toHaveBeenCalledWith({
        name: 'Renamed',
        description: 'Where we talk',
      });
      expect(repo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'channel-1',
          name: 'Renamed',
          description: 'Where we talk',
        })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(result.channel).toMatchObject({ name: 'Renamed', description: 'Where we talk' });
      expect(broadcastCalls).toContainEqual([
        'chatChannel:updated',
        { channelId: 'channel-1', sdId: 'sd-1' },
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the channel does not exist', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:update',
        mockEvent,
        'missing',
        { name: 'Renamed' }
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
      expect(mocks.crdtManager.loadChannel).not.toHaveBeenCalled();
    });
  });

  describe('chatChannel:restore', () => {
    it('restores the channel, upserts the cache, and broadcasts chatChannel:restored', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participantsJson: '["user-1"]',
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 2000,
      });
      mockChannelDoc.getMetadata!.mockReturnValue({
        id: 'channel-1',
        sdId: 'sd-1',
        name: 'General',
        participants: ['user-1'],
        pinnedLinkId: null,
        deleted: false,
        purged: false,
        created: 1000,
        modified: 2000,
      });

      const result = await invokeHandler<{ success: boolean; channel?: any }>(
        'chatChannel:restore',
        mockEvent,
        'channel-1'
      );

      expect(mockChannelDoc.restoreChannel).toHaveBeenCalled();
      expect(repo.upsertChannel).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'channel-1', deleted: false })
      );
      expect(mocks.crdtManager.unloadChannel).toHaveBeenCalledWith('channel-1');
      expect(result.success).toBe(true);
      expect(broadcastCalls).toContainEqual([
        'chatChannel:restored',
        { channelId: 'channel-1', sdId: 'sd-1' },
      ]);
      // CRDT-before-SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = mocks.crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = repo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns a failure result when the channel does not exist', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:restore',
        mockEvent,
        'missing'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });
  });

  describe('chatChannel:purge', () => {
    it('permanently deletes the channel', async () => {
      const repo = mocks.database.getChatChannelRepository();
      repo.getChannel.mockResolvedValue({
        id: 'channel-1',
        sdId: 'sd-1',
        deleted: true,
        purged: false,
      });

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:purge',
        mockEvent,
        'channel-1'
      );

      expect(result.success).toBe(true);
      expect(repo.deleteChannel).toHaveBeenCalledWith('channel-1');
      expect(broadcastCalls).toContainEqual(['chatChannel:permanentDeleted', 'channel-1']);
    });

    it('returns a failure result when the channel does not exist', async () => {
      mocks.database.getChatChannelRepository().getChannel.mockResolvedValue(null);

      const result = await invokeHandler<{ success: boolean; error?: string }>(
        'chatChannel:purge',
        mockEvent,
        'missing'
      );

      expect(result.success).toBe(false);
      expect(result.error).toMatch(/not found/i);
    });
  });

  describe('chatChannel:listDeleted', () => {
    it('returns the deleted channels for an SD', async () => {
      mocks.database.getChatChannelRepository().getDeletedChannels.mockResolvedValue([
        {
          id: 'channel-1',
          sdId: 'sd-1',
          name: 'General',
          participantsJson: '[]',
          pinnedLinkId: null,
          deleted: true,
          purged: false,
          created: 1000,
          modified: 1000,
        },
      ]);

      const result = await invokeHandler<any[]>('chatChannel:listDeleted', mockEvent, 'sd-1');

      expect(mocks.database.getChatChannelRepository().getDeletedChannels).toHaveBeenCalledWith(
        'sd-1'
      );
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ id: 'channel-1', name: 'General' });
    });
  });
});
