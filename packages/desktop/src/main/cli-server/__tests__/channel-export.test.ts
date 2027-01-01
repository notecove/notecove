/**
 * @jest-environment node
 *
 * Integration tests for GET /cli/channels/:channelId/export/:format
 * (gh#131 Phase 2) — read-only transcript export, not in
 * cli-endpoint-registry (same as channel list/show).
 *
 * Reads from the SQL cache (chat_channels / chat_message_* tables) rather
 * than the live CRDT doc, mirroring GET /cli/channels/:channelId/messages.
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
const SD_ID = 'sd-channel-export-1';
const CHANNEL_ID = 'channel-export-001';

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
    modified: 2000,
    ...overrides,
  };
}

function makeMessageCache(overrides: Record<string, unknown> = {}) {
  return {
    id: 'msg-1',
    channelId: CHANNEL_ID,
    authorId: 'profile-1',
    authorName: 'Alice',
    authorHandle: 'alice',
    content: 'hello world',
    contentJson: null,
    created: 1000,
    modified: 1000,
    editedAt: null,
    deleted: false,
    deletedAt: null,
    ...overrides,
  };
}

function buildMockContext() {
  const chatChannelRepo = {
    getChannel: jest.fn().mockResolvedValue(makeChannelCache()),
    getMessagesForChannel: jest.fn().mockResolvedValue([makeMessageCache()]),
    getRepliesForMessage: jest.fn().mockResolvedValue([]),
    getReactionsForTarget: jest.fn().mockResolvedValue([]),
    getReactionsForMessageAndReplies: jest.fn().mockResolvedValue([]),
  };

  const database = {
    getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageReplyRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageReactionRepository: jest.fn().mockReturnValue(chatChannelRepo),
  };

  const ctx = {
    database,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
  } as unknown as HandlerContext;

  return { ctx, chatChannelRepo };
}

const get = (server: FastifyInstance, url: string) =>
  server.inject({ method: 'GET', url, headers: { authorization: AUTH_HEADER } });

describe('GET /cli/channels/:channelId/export/:format', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    server = await createCLIServer({ socketPath: testSocketPath(`channel-export-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 200 with a markdown transcript', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/markdown`);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/markdown');
    expect(res.body).toContain('general');
    expect(res.body).toContain('Alice');
    expect(res.body).toContain('hello world');
  });

  it('shows a deleted placeholder instead of content for a soft-deleted message', async () => {
    const { ctx, chatChannelRepo } = buildMockContext();
    chatChannelRepo.getMessagesForChannel.mockResolvedValue([
      makeMessageCache({ content: 'secret', deleted: true, deletedAt: 1500 }),
    ]);
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/markdown`);

    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain('secret');
    expect(res.body).toContain('deleted');
  });

  it('returns 200 with a JSON transcript', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/json`);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    const parsed = JSON.parse(res.body) as {
      channel: { id: string; name: string };
      messages: Array<{ id: string; authorName: string; text: string }>;
    };
    expect(parsed.channel.id).toBe(CHANNEL_ID);
    expect(parsed.channel.name).toBe('general');
    expect(parsed.messages).toHaveLength(1);
    expect(parsed.messages[0]!.authorName).toBe('Alice');
    expect(parsed.messages[0]!.text).toBe('hello world');
  });

  it('orders messages chronologically', async () => {
    const { ctx, chatChannelRepo } = buildMockContext();
    chatChannelRepo.getMessagesForChannel.mockResolvedValue([
      makeMessageCache({ id: 'msg-2', created: 2000, content: 'second' }),
      makeMessageCache({ id: 'msg-1', created: 1000, content: 'first' }),
    ]);
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/json`);

    const parsed = JSON.parse(res.body) as { messages: Array<{ text: string }> };
    expect(parsed.messages.map((m) => m.text)).toEqual(['first', 'second']);
  });

  it('includes replies nested under their message', async () => {
    const { ctx, chatChannelRepo } = buildMockContext();
    chatChannelRepo.getRepliesForMessage.mockResolvedValue([
      {
        id: 'reply-1',
        messageId: 'msg-1',
        authorId: 'profile-2',
        authorName: 'Bob',
        authorHandle: 'bob',
        content: 'a reply',
        contentJson: null,
        created: 1200,
        modified: 1200,
      },
    ]);
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/json`);

    const parsed = JSON.parse(res.body) as {
      messages: Array<{ replies: Array<{ authorName: string; text: string }> }>;
    };
    expect(parsed.messages[0]!.replies).toHaveLength(1);
    expect(parsed.messages[0]!.replies[0]!.authorName).toBe('Bob');
    expect(parsed.messages[0]!.replies[0]!.text).toBe('a reply');
  });

  it('returns 400 for an unsupported format', async () => {
    const { ctx } = buildMockContext();
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/pdf`);

    expect(res.statusCode).toBe(400);
  });

  it('returns 404 when the channel does not exist', async () => {
    const { ctx, chatChannelRepo } = buildMockContext();
    chatChannelRepo.getChannel.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await get(server, `/cli/channels/missing-channel/export/markdown`);

    expect(res.statusCode).toBe(404);
  });

  it('returns 503 when server context not set', async () => {
    setCLIServerContext(null as unknown as HandlerContext);

    const res = await get(server, `/cli/channels/${CHANNEL_ID}/export/markdown`);

    expect(res.statusCode).toBe(503);
  });
});
