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

// permanentlyDeleteChannel is already exhaustively unit-tested in
// chat-channel-handlers.test.ts; the purge route test below only needs to
// verify the route calls it and maps its errors to the right HTTP status.
// persistChannelMetadata/persistMessageToCache are kept as their real
// implementation (via requireActual) since every other route in this file
// depends on them actually forwarding to chatChannelRepo.upsertChannel/
// upsertMessage - only permanentlyDeleteChannel needs stubbing out here.
jest.mock('../../ipc/handlers/chat-channel-handlers.js', () => ({
  ...jest.requireActual('../../ipc/handlers/chat-channel-handlers.js'),
  permanentlyDeleteChannel: jest.fn().mockResolvedValue(undefined),
}));

import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import { permanentlyDeleteChannel } from '../../ipc/handlers/chat-channel-handlers.js';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';
import * as Y from 'yjs';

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
    // Used both as a ChannelMessage (live-doc shape, read by channelDoc.getMessage)
    // and a ChatMessageCache (SQL-cache shape, read by chatChannelRepo.getMessage);
    // default both delivery-gating fields so neither shape crashes (gh#131 Phase 3).
    embeddedLinks: [],
    embeddedLinksJson: null,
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
  // Seeded so delete/restore/purge/edit-message routes (which read metadata
  // without calling initialize() first, mirroring production where the
  // channel already exists) have something sensible to mutate.
  let capturedMetadata: Record<string, unknown> | null = {
    id: CHANNEL_ID,
    sdId: SD_ID,
    name: 'general',
    participants: ['alice', 'bob'],
    pinnedLinkId: null,
    deleted: false,
    purged: false,
    created: 1000,
    modified: 1000,
  };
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
    removeReaction: jest.fn().mockImplementation((messageId: string, reactionId: string) => {
      const list = reactionsByMessage.get(messageId) ?? [];
      reactionsByMessage.set(
        messageId,
        list.filter((r) => r['id'] !== reactionId)
      );
    }),
    deleteChannel: jest.fn().mockImplementation(() => {
      capturedMetadata = { ...capturedMetadata, deleted: true, modified: Date.now() };
    }),
    restoreChannel: jest.fn().mockImplementation(() => {
      if (capturedMetadata?.['purged'] === true) {
        throw new Error('Cannot restore a purged channel');
      }
      capturedMetadata = { ...capturedMetadata, deleted: false, modified: Date.now() };
    }),
    purgeChannel: jest.fn().mockImplementation(() => {
      capturedMetadata = {
        ...capturedMetadata,
        purged: true,
        deleted: true,
        modified: Date.now(),
      };
    }),
    editMessage: jest
      .fn()
      .mockImplementation((messageId: string, edit: Record<string, unknown>) => {
        const existing = messages.get(messageId);
        if (!existing) {
          throw new Error(`Message ${messageId} not found`);
        }
        messages.set(messageId, {
          ...existing,
          ...edit,
          editedAt: Date.now(),
          modified: Date.now(),
        });
      }),
    deleteMessage: jest.fn().mockImplementation((messageId: string) => {
      const existing = messages.get(messageId);
      if (!existing) {
        throw new Error(`Message ${messageId} not found`);
      }
      messages.set(messageId, {
        ...existing,
        deleted: true,
        deletedAt: Date.now(),
        modified: Date.now(),
      });
    }),
    doc: new Y.Doc(),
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
    getReactionsForMessageAndReplies: jest.fn().mockResolvedValue([]),
    deleteReaction: jest.fn().mockResolvedValue(undefined),
  };

  // Delivery-gating dependencies (gh#131 Phase 3): resolveEmbeddedLinks resolves a
  // scanned link's sdId/kind via getTaskRepository/getNoteRepository, then stamps its
  // vector clock via crdtManager.loadNote/getVectorClock/unloadNote (or, for folders,
  // getFolderSyncState); resolveMessageDelivered re-reads the receiver's cached vector
  // clock from the same sync-state tables and the local delivery cache. None of the
  // baseline tests below send a message containing a link, so these defaults (no task/
  // note found, no cached sync state) are never exercised there; the "delivery gating"
  // describe block below overrides them per-test.
  // Stateful (not a dumb stub): resolveMessageDeliveryStatus marks a message
  // delivered and then, in the same request, immediately re-checks
  // isDelivered - a mock that doesn't remember the mark would make that
  // gating path (and the sender-side immediate-delivered fix, gh#131)
  // untestable. Mirrors ipc/__tests__/handlers/test-utils.ts's equivalent mock.
  const deliveredMessageIds = new Set<string>();
  const chatMessageDeliveryCacheRepo = {
    isDelivered: jest.fn((messageId: string) =>
      Promise.resolve(deliveredMessageIds.has(messageId))
    ),
    markDelivered: jest.fn((messageId: string) => {
      deliveredMessageIds.add(messageId);
      return Promise.resolve(undefined);
    }),
  };
  const taskSyncStateRepo = { getTaskSyncState: jest.fn().mockResolvedValue(null) };

  const database = {
    getChatChannelRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageReplyRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getChatMessageReactionRepository: jest.fn().mockReturnValue(chatChannelRepo),
    getState: jest.fn().mockImplementation((key: string) => {
      if (key === 'username') return Promise.resolve('DB User');
      if (key === 'user_handle') return Promise.resolve('dbuser');
      return Promise.resolve(null);
    }),
    getTaskRepository: jest.fn().mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
    getNoteRepository: jest.fn().mockReturnValue({ getNote: jest.fn().mockResolvedValue(null) }),
    getFolderSyncState: jest.fn().mockResolvedValue(null),
    getNoteSyncState: jest.fn().mockResolvedValue(null),
    getTaskSyncStateRepository: jest.fn().mockReturnValue(taskSyncStateRepo),
    getChatMessageDeliveryCacheRepository: jest.fn().mockReturnValue(chatMessageDeliveryCacheRepo),
  };

  const crdtManager = {
    loadChannel: jest.fn().mockResolvedValue(undefined),
    getChannelDoc: jest.fn().mockReturnValue(channelDoc),
    unloadChannel: jest.fn().mockResolvedValue(undefined),
    reloadChannel: jest.fn().mockResolvedValue(undefined),
    loadNote: jest.fn().mockResolvedValue(undefined),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    getVectorClock: jest.fn().mockReturnValue(undefined),
  };

  // Not stale by default: an empty disk doc merges into any live doc without
  // changing it, so isLiveDocStale's liveDocMissesDiskState comparison is false.
  const storageManager = {
    readDiskState: jest.fn().mockImplementation(() => Promise.resolve(new Y.Doc())),
  };

  const ctx = {
    database,
    crdtManager,
    storageManager,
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

const del = (server: FastifyInstance, url: string) =>
  server.inject({ method: 'DELETE', url, headers: { authorization: AUTH_HEADER } });

const patch = (server: FastifyInstance, url: string, payload: unknown) =>
  server.inject({
    method: 'PATCH',
    url,
    headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
    payload: payload as object,
  });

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
      // CRDT before SQL (ADR/integration/ipc-protocol.md): unload (which awaits
      // the CRDT's disk-flush) must complete before the SQL cache write.
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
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
      const { ctx, chatChannelRepo, crdtManager } = buildMockContext();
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
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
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

  describe('chat delivery gating (gh#131 Phase 3)', () => {
    const TASK_LINK_ID = '7zjn42r72k7cgzy589m7jy7f7f';
    const FOLDER_LINK_ID = 'abcdefghjkmnpqrstvwxyz012a';

    it('stamps a sent message with the current vector clock of a linked task', async () => {
      const { ctx, database, crdtManager, channelDoc } = buildMockContext();
      database.getTaskRepository().getTask.mockResolvedValue({ id: TASK_LINK_ID, sdId: SD_ID });
      crdtManager.getVectorClock.mockReturnValue({
        'desktop-1': { sequence: 7, offset: 0, file: 'f' },
      });
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: `see [[T:${TASK_LINK_ID}|My Task]]`,
      });

      expect(res.statusCode).toBe(200);
      expect(crdtManager.loadNote).toHaveBeenCalledWith(TASK_LINK_ID, SD_ID, true);
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(TASK_LINK_ID);
      const addMessageCall = channelDoc.addMessage.mock.calls.at(-1)?.[0];
      expect(addMessageCall.embeddedLinks).toEqual([
        {
          itemType: 'task',
          itemId: TASK_LINK_ID,
          vectorClock: { 'desktop-1': 7 },
          label: 'My Task',
        },
      ]);
    });

    it('stamps a folder link from cached folder_sync_state instead of a live doc load', async () => {
      const { ctx, database, crdtManager, channelDoc } = buildMockContext();
      database.getFolderSyncState.mockResolvedValue({
        sdId: SD_ID,
        vectorClock: JSON.stringify({ 'desktop-1': { sequence: 3, offset: 0, file: 'f' } }),
      });
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: `see [[F:${FOLDER_LINK_ID}|Invoices]]`,
      });

      expect(res.statusCode).toBe(200);
      expect(database.getFolderSyncState).toHaveBeenCalledWith(SD_ID);
      expect(crdtManager.loadNote).not.toHaveBeenCalled();
      const addMessageCall = channelDoc.addMessage.mock.calls.at(-1)?.[0];
      expect(addMessageCall.embeddedLinks).toEqual([
        {
          itemType: 'folder',
          itemId: FOLDER_LINK_ID,
          vectorClock: { 'desktop-1': 3 },
          label: 'Invoices',
        },
      ]);
    });

    it('does not stamp a link whose target cannot be resolved', async () => {
      const { ctx, database } = buildMockContext();
      // getTaskRepository/getNoteRepository both resolve null by default (link target gone).
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: `see [[T:${TASK_LINK_ID}|Deleted Task]]`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.message.delivered).toBe(true);
      expect(database.getTaskRepository().getTask).toHaveBeenCalledWith(TASK_LINK_ID);
    });

    it('marks a message with embedded links delivered immediately for the sender via the CLI route too, without gating on receiver sync state (gh#131)', async () => {
      // Mirrors chat-channel-ipc-handlers.test.ts's coverage of the same fix
      // for the desktop IPC surface - the CLI route must behave identically:
      // the composing instance already has full local data for anything it
      // just linked, so it should never show "Catching up" on its own
      // just-sent message, even with no sync-state cache row for the link yet.
      const { ctx, database, crdtManager } = buildMockContext();
      database.getTaskRepository().getTask.mockResolvedValue({ id: TASK_LINK_ID, sdId: SD_ID });
      database.getTaskSyncStateRepository().getTaskSyncState.mockResolvedValue(null);
      crdtManager.getVectorClock.mockReturnValue({
        'desktop-1': { sequence: 7, offset: 0, file: 'f' },
      });
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/messages`, {
        content: `see [[T:${TASK_LINK_ID}|My Task]]`,
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.message.delivered).toBe(true);
      expect(body.message.pending).toEqual([]);
      expect(database.getChatMessageDeliveryCacheRepository().markDelivered).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(Number)
      );
    });

    it('reports delivered:false (catching up) when the receiver is behind an embedded link', async () => {
      const { ctx, chatChannelRepo, database } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([
        makeMessageCache({
          id: 'm1',
          embeddedLinksJson: JSON.stringify([
            { itemType: 'task', itemId: TASK_LINK_ID, vectorClock: { 'desktop-1': 5 } },
          ]),
        }),
      ]);
      database.getTaskSyncStateRepository().getTaskSyncState.mockResolvedValue({
        vectorClock: JSON.stringify({ 'desktop-1': { sequence: 1, offset: 0, file: 'f' } }),
      });
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}/messages`);

      expect(res.statusCode).toBe(200);
      expect(res.json().messages[0].delivered).toBe(false);
    });

    it('reports delivered:true once the receiver has caught up, and caches that outcome', async () => {
      const { ctx, chatChannelRepo, database } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([
        makeMessageCache({
          id: 'm1',
          embeddedLinksJson: JSON.stringify([
            { itemType: 'task', itemId: TASK_LINK_ID, vectorClock: { 'desktop-1': 5 } },
          ]),
        }),
      ]);
      database.getTaskSyncStateRepository().getTaskSyncState.mockResolvedValue({
        vectorClock: JSON.stringify({ 'desktop-1': { sequence: 10, offset: 0, file: 'f' } }),
      });
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}/messages`);

      expect(res.statusCode).toBe(200);
      expect(res.json().messages[0].delivered).toBe(true);
      expect(database.getChatMessageDeliveryCacheRepository().markDelivered).toHaveBeenCalledWith(
        'm1',
        expect.any(Number)
      );
    });

    it('never re-evaluates a message already cached as delivered', async () => {
      const { ctx, chatChannelRepo, database } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([
        makeMessageCache({
          id: 'm1',
          embeddedLinksJson: JSON.stringify([
            { itemType: 'task', itemId: TASK_LINK_ID, vectorClock: { 'desktop-1': 5 } },
          ]),
        }),
      ]);
      database.getChatMessageDeliveryCacheRepository().isDelivered.mockResolvedValue(true);
      setCLIServerContext(ctx);

      const res = await get(server, `/cli/channels/${CHANNEL_ID}/messages`);

      expect(res.statusCode).toBe(200);
      expect(res.json().messages[0].delivered).toBe(true);
      expect(database.getTaskSyncStateRepository().getTaskSyncState).not.toHaveBeenCalled();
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
      const allMessages = [
        makeMessageCache({ id: 'm1', created: 100 }),
        makeMessageCache({ id: 'm2', created: 200 }),
        makeMessageCache({ id: 'm3', created: 300 }),
      ];
      // Simulates the real SQL keyset-pagination query (gh#131 code review
      // Finding #8): applies the cursor filter and LIMIT the route is
      // expected to push down, rather than returning every row unfiltered.
      chatChannelRepo.getMessagesForChannel.mockImplementation(
        async (
          _channelId: string,
          options?: { after?: { created: number; id: string }; limit?: number }
        ) => {
          let rows = [...allMessages].sort(
            (a, b) => a.created - b.created || a.id.localeCompare(b.id)
          );
          if (options?.after) {
            const after = options.after;
            rows = rows.filter(
              (m) => m.created > after.created || (m.created === after.created && m.id > after.id)
            );
          }
          if (options?.limit != null) {
            rows = rows.slice(0, options.limit);
          }
          return rows;
        }
      );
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

    it('pushes the cursor and limit into getMessagesForChannel instead of fetching every message (gh#131 code review Finding #8)', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessagesForChannel.mockResolvedValue([]);
      setCLIServerContext(ctx);

      await get(server, `/cli/channels/${CHANNEL_ID}/messages?limit=10&since=500:last-msg`);

      expect(chatChannelRepo.getMessagesForChannel).toHaveBeenCalledWith(
        CHANNEL_ID,
        expect.objectContaining({ limit: 11, after: { created: 500, id: 'last-msg' } })
      );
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
      const { ctx, chatChannelRepo, crdtManager } = buildMockContext();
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
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertReply.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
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
      const { ctx, chatChannelRepo, crdtManager } = buildMockContext();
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
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertReaction.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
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

    it('adds a reply-targeted reaction when targetType/targetId name a reply', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getRepliesForMessage.mockResolvedValue([{ id: 'reply-1' }]);
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions`,
        { emoji: '🎉', targetType: 'reply', targetId: 'reply-1' }
      );

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.reaction).toMatchObject({
        targetType: 'reply',
        targetId: 'reply-1',
        emoji: '🎉',
      });
    });

    it('returns 404 when targetType is reply but the reply does not exist', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getRepliesForMessage.mockResolvedValue([]);
      setCLIServerContext(ctx);

      const res = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions`,
        { emoji: '🎉', targetType: 'reply', targetId: 'does-not-exist' }
      );
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /cli/channels/:channelId/messages/:messageId/reactions/:reactionId', () => {
    it('removes a reaction from an existing message', async () => {
      const { ctx, channelDoc, chatChannelRepo, crdtManager } = buildMockContext();
      setCLIServerContext(ctx);

      const addRes = await post(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions`,
        { emoji: '👍' }
      );
      const reactionId = addRes.json().reactionId as string;

      const res = await del(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}/reactions/${reactionId}`
      );

      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ success: true });
      expect(channelDoc.removeReaction).toHaveBeenCalledWith(MESSAGE_ID, reactionId);
      expect(chatChannelRepo.deleteReaction).toHaveBeenCalledWith(reactionId);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder.at(-1)!;
      const deleteOrder = chatChannelRepo.deleteReaction.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(deleteOrder);
    });

    it('returns 404 for an unknown message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await del(
        server,
        `/cli/channels/${CHANNEL_ID}/messages/does-not-exist/reactions/reaction-1`
      );
      expect(res.statusCode).toBe(404);
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await del(
        server,
        `/cli/channels/does-not-exist/messages/${MESSAGE_ID}/reactions/reaction-1`
      );
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /cli/channels/:channelId', () => {
    it('soft-deletes a channel', async () => {
      const { ctx, chatChannelRepo, channelDoc, crdtManager } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await del(server, `/cli/channels/${CHANNEL_ID}`);

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(body.channel).toMatchObject({ deleted: true });
      expect(channelDoc.deleteChannel).toHaveBeenCalled();
      expect(chatChannelRepo.upsertChannel).toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await del(server, `/cli/channels/does-not-exist`);
      expect(res.statusCode).toBe(404);
    });
  });

  describe('POST /cli/channels/:channelId/restore', () => {
    it('restores a soft-deleted channel', async () => {
      const { ctx, chatChannelRepo, channelDoc, crdtManager } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/restore`, {});

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(body.channel).toMatchObject({ deleted: false });
      expect(channelDoc.restoreChannel).toHaveBeenCalled();
      expect(chatChannelRepo.upsertChannel).toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertChannel.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns 422 when restoring a purged channel', async () => {
      const { ctx, channelDoc } = buildMockContext();
      channelDoc.restoreChannel.mockImplementation(() => {
        throw new Error('Cannot restore a purged channel');
      });
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/restore`, {});
      expect(res.statusCode).toBe(422);
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/does-not-exist/restore`, {});
      expect(res.statusCode).toBe(404);
    });
  });

  describe('POST /cli/channels/:channelId/purge', () => {
    it('permanently deletes a channel', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/purge`, {});

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(permanentlyDeleteChannel).toHaveBeenCalledWith(expect.anything(), CHANNEL_ID);
    });

    it('returns 422 when the channel is not soft-deleted', async () => {
      const { ctx } = buildMockContext();
      (permanentlyDeleteChannel as jest.Mock).mockRejectedValueOnce(
        new Error(`Channel ${CHANNEL_ID} must be soft-deleted before permanent delete`)
      );
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/${CHANNEL_ID}/purge`, {});
      expect(res.statusCode).toBe(422);
    });

    it('returns 404 for an unknown channel', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getChannel.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await post(server, `/cli/channels/does-not-exist/purge`, {});
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PATCH /cli/channels/:channelId/messages/:messageId', () => {
    it('edits a message', async () => {
      const { ctx, chatChannelRepo, channelDoc, crdtManager } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await patch(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`, {
        content: 'edited content',
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(channelDoc.editMessage).toHaveBeenCalledWith(
        MESSAGE_ID,
        expect.objectContaining({ contentJson: expect.any(String) })
      );
      expect(chatChannelRepo.upsertMessage).toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('reloads from disk when the live doc is stale', async () => {
      const { ctx, channelDoc, crdtManager } = buildMockContext();
      // A disk doc with real content forces liveDocMissesDiskState to see a
      // difference, taking the generalized Stale-State Guard's 'channel'
      // branch: reloadChannel() instead of reloadNote(), and re-fetching the
      // merged doc via getChannelDoc(...)?.doc instead of getDocument(...).
      const diskDoc = new Y.Doc();
      diskDoc.getMap('metadata').set('marker', 'disk-only-change');
      (
        ctx.storageManager as unknown as { readDiskState: jest.Mock }
      ).readDiskState.mockImplementation(() => Promise.resolve(diskDoc));
      setCLIServerContext(ctx);

      const res = await patch(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`, {
        content: 'edited content',
      });

      expect(res.statusCode).toBe(200);
      expect(crdtManager.reloadChannel).toHaveBeenCalledWith(CHANNEL_ID, SD_ID);
      expect(channelDoc.editMessage).toHaveBeenCalled();
    });

    it('returns 404 for an unknown message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await patch(server, `/cli/channels/${CHANNEL_ID}/messages/does-not-exist`, {
        content: 'edited content',
      });
      expect(res.statusCode).toBe(404);
    });

    it('rejects empty content with 400', async () => {
      const { ctx } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await patch(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`, {
        content: '',
      });
      expect(res.statusCode).toBe(400);
    });

    it('refuses to edit a message authored by a different profile (gh#131 code review Finding #7)', async () => {
      const { ctx, chatChannelRepo, channelDoc } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(
        makeMessageCache({ authorId: 'someone-elses-profile-id' })
      );
      setCLIServerContext(ctx);

      const res = await patch(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`, {
        content: 'edited content',
      });

      expect(res.statusCode).toBe(403);
      expect(channelDoc.editMessage).not.toHaveBeenCalled();
    });
  });

  describe('DELETE /cli/channels/:channelId/messages/:messageId', () => {
    it('soft-deletes a message', async () => {
      const { ctx, chatChannelRepo, channelDoc, crdtManager } = buildMockContext();
      setCLIServerContext(ctx);

      const res = await del(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`);

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.success).toBe(true);
      expect(channelDoc.deleteMessage).toHaveBeenCalledWith(MESSAGE_ID);
      expect(chatChannelRepo.upsertMessage).toHaveBeenCalled();
      expect(crdtManager.unloadChannel).toHaveBeenCalledWith(CHANNEL_ID);
      // CRDT before SQL (ADR/integration/ipc-protocol.md).
      const unloadOrder = crdtManager.unloadChannel.mock.invocationCallOrder[0]!;
      const upsertOrder = chatChannelRepo.upsertMessage.mock.invocationCallOrder[0]!;
      expect(unloadOrder).toBeLessThan(upsertOrder);
    });

    it('returns 404 for an unknown message', async () => {
      const { ctx, chatChannelRepo } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(null);
      setCLIServerContext(ctx);

      const res = await del(server, `/cli/channels/${CHANNEL_ID}/messages/does-not-exist`);
      expect(res.statusCode).toBe(404);
    });

    it('refuses to delete a message authored by a different profile (gh#131 code review Finding #7)', async () => {
      const { ctx, chatChannelRepo, channelDoc } = buildMockContext();
      chatChannelRepo.getMessage.mockResolvedValue(
        makeMessageCache({ authorId: 'someone-elses-profile-id' })
      );
      setCLIServerContext(ctx);

      const res = await del(server, `/cli/channels/${CHANNEL_ID}/messages/${MESSAGE_ID}`);

      expect(res.statusCode).toBe(403);
      expect(channelDoc.deleteMessage).not.toHaveBeenCalled();
    });
  });
});
