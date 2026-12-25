/**
 * @jest-environment node
 *
 * CLI-server REST routes for chat channels (gh#131 Phase 2): create/list/show
 * channels, send/list messages (keyset-paginated via an opaque {created,id}
 * cursor — no coordinator-assigned sequence), reply, react.
 *
 * Mutating-endpoint registry coverage (assertMutatingEndpointInRegistry) is
 * enforced generically by cli-endpoint-registration.test.ts and
 * cli-endpoint-registry.test.ts once cli-endpoint-registry.json gains entries
 * for these routes — no per-route duplication needed here.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-channel-1';
const CHANNEL_ID = 'channel-test-001';
const MESSAGE_ID = 'message-test-001';

function makeChannelCache(overrides: Record<string, unknown> = {}) {
  return {
    id: CHANNEL_ID,
    sdId: SD_ID,
    name: 'general',
    participantsJson: JSON.stringify(['alice', 'bob']),
    pinnedLinkId: null,
    deleted: false,
    purged: false,
    created: 1000,
    modified: 1000,
    ...overrides,
  };
}

function makeMessageCache(overrides: Record<string, unknown> = {}) {
  return {
    id: MESSAGE_ID,
    channelId: CHANNEL_ID,
    authorId: 'profile-1',
    authorName: 'existing-author',
    authorHandle: 'existing-author',
    content: '',
    contentJson: JSON.stringify({ type: 'doc', content: [] }),
    created: 1000,
    modified: 1000,
    editedAt: null,
    deleted: false,
    deletedAt: null,
    ...overrides,
  };
}

/**
 * Builds a mocked HandlerContext whose crdtManager/channelDoc simulate
 * pass-through CRDT behavior (mirrors comment-rich-content.test.ts's
 * buildMockContext for NoteDoc), and whose database.getChatChannelRepository()
 * simulates the SQL cache that list/show routes read from.
 */
function buildMockContext() {
  let capturedMetadata: Record<string, unknown> | null = null;
  // Seeded with MESSAGE_ID so addReply/addReaction against it succeed by
  // default, mirroring production: a message the SQL cache already knows
  // about was necessarily added to the live doc first.
  const messages = new Map<string, Record<string, unknown>>([[MESSAGE_ID, makeMessageCache()]]);
  const repliesByMessage = new Map<string, Record<string, unknown>[]>();
  const reactionsByMessage = new Map<string, Record<string, unknown>[]>();
  let nextId = 1;
  const genId = (prefix: string) => `${prefix}-${nextId++}`;

  const channelDoc = {
    initialize: jest.fn().mockImplementation((input: Record<string, unknown>) => {
      capturedMetadata = {
        ...input,
        pinnedLinkId: input['pinnedLinkId'] ?? null,
        deleted: false,
        purged: false,
        created: 1700000000000,
        modified: 1700000000000,
      };
    }),
    getMetadata: jest.fn().mockImplementation(() => capturedMetadata),
    addMessage: jest.fn().mockImplementation((data: Record<string, unknown>) => {
      const id = genId('msg');
      messages.set(id, { ...data, id, deleted: false });
      return id;
    }),
    getMessage: jest.fn().mockImplementation((id: string) => messages.get(id) ?? null),
    addReply: jest.fn().mockImplementation((messageId: string, data: Record<string, unknown>) => {
      if (!messages.has(messageId)) {
        throw new Error(`Message ${messageId} not found`);
      }
      const id = genId('reply');
      const list = repliesByMessage.get(messageId) ?? [];
      list.push({ ...data, id });
      repliesByMessage.set(messageId, list);
      return id;
    }),
    getReplies: jest
      .fn()
      .mockImplementation((messageId: string) => repliesByMessage.get(messageId) ?? []),
    addReaction: jest
      .fn()
      .mockImplementation((messageId: string, data: Record<string, unknown>) => {
        if (!messages.has(messageId)) {
          throw new Error(`Message ${messageId} not found`);
        }
        const id = genId('reaction');
        const list = reactionsByMessage.get(messageId) ?? [];
        list.push({ ...data, id });
        reactionsByMessage.set(messageId, list);
        return id;
      }),
    getReactions: jest
      .fn()
      .mockImplementation((messageId: string) => reactionsByMessage.get(messageId) ?? []),
  };

  const chatChannelRepo = {
    upsertChannel: jest.fn().mockResolvedValue(undefined),
    getChannel: jest.fn().mockResolvedValue(makeChannelCache()),
    getChannelsForSD: jest.fn().mockResolvedValue([makeChannelCache()]),
    upsertMessage: jest.fn().mockResolvedValue(undefined),
    getMessage: jest.fn().mockResolvedValue(makeMessageCache()),
    getMessagesForChannel: jest.fn().mockResolvedValue([makeMessageCache()]),
    upsertReply: jest.fn().mockResolvedValue(undefined),
    getRepliesForMessage: jest.fn().mockResolvedValue([]),
    upsertReaction: jest.fn().mockResolvedValue(undefined),
    getReactionsForTarget: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getState: jest.fn().mockImplementation((key: string) => {
      if (key === 'username') return Promise.resolve('DB User');
      if (key === 'user_handle') return Promise.resolve('dbuser');
      return Promise.resolve(null);
    }),
  };

  const crdtManager = {
    loadChannel: jest.fn().mockResolvedValue(undefined),
    getChannelDoc: jest.fn().mockReturnValue(channelDoc),
    unloadChannel: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database, chatChannelRepo, crdtManager, channelDoc };
}

const post = (server: FastifyInstance, url: string, payload: unknown) =>
  server.inject({
    method: 'POST',
    url,
    headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
    payload: payload as object,
  });

const get = (server: FastifyInstance, url: string) =>
  server.inject({ method: 'GET', url, headers: { authorization: AUTH_HEADER } });

describe('chat channel CLI routes', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({ socketPath: testSocketPath(`channel-ep-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('POST /cli/channels', () => {
    it('creates a channel and returns it', async () => {
      const { ctx, chatChannelRepo, crdtManager, channelDoc } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, '/cli/channels', {
        sdId: SD_ID,
        name: 'general',
        participants: ['alice', 'bob'],
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(typeof body.channelId).toBe('string');
      expect(body.channel).toMatchObject({
        sdId: SD_ID,
        name: 'general',
        participants: ['alice', 'bob'],
        pinnedLinkId: null,
        deleted: false,
      });
      expect(body.channel).not.toHaveProperty('purged');

      expect(crdtManager.loadChannel).toHaveBeenCalledWith(body.channelId, SD_ID);
      expect(channelDoc.initialize).toHaveBeenCalledWith(
        expect.objectContaining({ sdId: SD_ID, name: 'general', participants: ['alice', 'bob'] })
      );
      expect(chatChannelRepo.upsertChannel).toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(body.channelId);
    });

    it('rejects a missing sdId with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, '/cli/channels', { name: 'general' });
      expect(res.statusCode).toBe(400);
    });

    it('rejects empty name with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, '/cli/channels', { sdId: SD_ID, name: '   ' });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /cli/channels', () => {
    it('requires an sdId query param', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await get(server, '/cli/channels');
      expect(res.statusCode).toBe(400);
    });

    it('lists channels for the given sdId', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels?sdId=${SD_ID}`);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(Array.isArray(body)).toBe(true);
      expect(body[0]).toMatchObject({ id: CHANNEL_ID, sdId: SD_ID, name: 'general' });
      expect(chatChannelRepo.getChannelsForSD).toHaveBeenCalledWith(SD_ID);
    });
  });

  describe('GET /cli/channels/:channelId', () => {
    it('returns the channel', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}`);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: CHANNEL_ID, sdId: SD_ID, name: 'general' });
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await get(server, '/cli/channels/does-not-exist');
      expect(res.statusCode).toBe(404);
    });
  });

  describe('POST /cli/channels/:channelId/messages', () => {
    it('sends a markdown message and returns it with replies/reactions/delivered', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: '**hello** channel',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(typeof body.messageId).toBe('string');
      expect(body.message).toMatchObject({
        channelId: CHANNEL_ID,
        content: '',
        deleted: false,
        delivered: true,
        replies: [],
        reactions: [],
      });
      expect(body.message.contentJson).toContain('"bold"');
      expect(chatChannelRepo.upsertMessage).toHaveBeenCalled();
    });

    it('accepts ProseMirror JSON with format=prosemirror and sanitizes it', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);
      const pm = {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'hi',
                marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
              },
            ],
          },
        ],
      };

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: JSON.stringify(pm),
        format: 'prosemirror',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.message.contentJson).toContain('"hi"');
      expect(body.message.contentJson).not.toContain('javascript');
    });

    it('rejects invalid ProseMirror JSON with 400', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: 'not json',
        format: 'prosemirror',
      });

      expect(res.statusCode).toBe(400);
      expect(chatChannelRepo.upsertMessage).not.toHaveBeenCalled();
    });

    it('rejects empty content with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, { content: '   ' });
      expect(res.statusCode).toBe(400);
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await post(server, '/cli/channels/does-not-exist/messages', {
        content: 'hi',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /cli/channels/:channelId/messages', () => {
    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await get(server, '/cli/channels/does-not-exist/messages');
      expect(res.statusCode).toBe(404);
    });

    it('returns messages with nextCursor null when there is no more data', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([
        makeMessageCache({ id: 'm1', created: 100 }),
        makeMessageCache({ id: 'm2', created: 200 }),
      ]);
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}/messages`);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.messages).toHaveLength(2);
      expect(body.messages[0].id).toBe('m1');
      expect(body.messages[1].id).toBe('m2');
      expect(body.nextCursor).toBeNull();
    });

    it('paginates with an opaque {created,id} cursor via limit + since', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([
        makeMessageCache({ id: 'm1', created: 100 }),
        makeMessageCache({ id: 'm2', created: 200 }),
        makeMessageCache({ id: 'm3', created: 300 }),
      ]);
      setCLIServerContext(ctx);

      const page1 = await get(server, `/cli/channels/${CHANNEL_ID}/messages?limit=2`);
      expect(page1.statusCode).toBe(200);
      const page1Body = page1.json();
      expect(page1Body.messages.map((m: { id: string }) => m.id)).toEqual(['m1', 'm2']);
      expect(typeof page1Body.nextCursor).toBe('string');

      const page2 = await get(
        server,
        `/cli/channels/${CHANNEL_ID}/messages?limit=2&since=${encodeURIComponent(page1Body.nextCursor)}`
      );
      expect(page2.statusCode).toBe(200);
      const page2Body = page2.json();
      expect(page2Body.messages.map((m: { id: string }) => m.id)).toEqual(['m3']);
      expect(page2Body.nextCursor).toBeNull();
    });

    it('rejects a malformed since cursor with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}/messages?since=not-a-cursor`);
      expect(res.statusCode).toBe(400);
    });
  });

  describe('POST /cli/channels/:channelId/messages/:messageId/replies', () => {
    it('adds a reply to an existing message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/replies`, {
        content: 'a reply',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(typeof body.replyId).toBe('string');
      expect(body.reply).toMatchObject({ messageId: MESSAGE_ID, content: '' });
      expect(chatChannelRepo.upsertReply).toHaveBeenCalled();
    });

    it('returns 404 for an unknown message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/does-not-exist/replies`,
        { content: 'a reply' }
      );
      expect(res.statusCode).toBe(404);
    });

    it('rejects empty content with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/replies`, {
        content: '',
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('POST /cli/channels/:channelId/messages/:messageId/reactions', () => {
    it('adds a reaction to an existing message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions`,
        { emoji: '👍' }
      );

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(typeof body.reactionId).toBe('string');
      expect(body.reaction).toMatchObject({
        targetType: 'message',
        targetId: MESSAGE_ID,
        emoji: '👍',
      });
      expect(chatChannelRepo.upsertReaction).toHaveBeenCalled();
    });

    it('returns 404 for an unknown message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/does-not-exist/reactions`,
        { emoji: '👍' }
      );
      expect(res.statusCode).toBe(404);
    });

    it('rejects a missing emoji with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions`,
        {}
      );
      expect(res.statusCode).toBe(400);
    });
  });
});
