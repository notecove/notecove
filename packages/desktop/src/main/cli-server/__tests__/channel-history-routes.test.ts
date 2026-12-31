/**
 * @jest-environment node
 *
 * Integration tests for chat channel history CLI server routes.
 *
 * Routes under test:
 *   GET    /cli/channels/:channelId/history/sessions
 *   GET    /cli/channels/:channelId/history/diff?from=T1&to=T2
 *   GET    /cli/channels/:channelId/history/tags
 *   POST   /cli/channels/:channelId/history/tags          (add tag)
 *   DELETE /cli/channels/:channelId/history/tags/:tagId    (remove by ID)
 *
 * No restore/duplicate routes exist for channels (see
 * packages/cli/src/commands/channel/history.ts for why those are dropped).
 *
 * Uses real CRDTManagerImpl, SqliteDatabase, and AppendLogManager to
 * exercise the full disk round-trip, modeled on note-history-routes.test.ts.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import { join } from 'path';
import { tmpdir } from 'os';
import { mkdir, rm } from 'fs/promises';
import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { CRDTManagerImpl } from '../../crdt/crdt-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import { AppendLogManager, ChannelDoc, type AppendLogManagerDb } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

const mockSyncDb: AppendLogManagerDb = {
  getNoteSyncState: async () => null,
  upsertNoteSyncState: async () => {},
  getTaskSyncState: async () => null,
  upsertTaskSyncState: async () => {},
  getFolderSyncState: async () => null,
  upsertFolderSyncState: async () => {},
  getProjectsSyncState: async () => null,
  upsertProjectsSyncState: async () => {},
  getSmartFolderSyncState: async () => null,
  upsertSmartFolderSyncState: async () => {},
  getReferenceSyncState: async () => null,
  upsertReferenceSyncState: async () => {},
  getChatChannelSyncState: async () => null,
  upsertChatChannelSyncState: async () => {},
};

describe('Channel history CLI server routes', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  let server: FastifyInstance;
  let channelId: string;
  let timestampBeforeModify: number;
  let timestampAfterModify: number;

  const sdId = 'test-sd-channel-history';
  const profileId = 'test-profile-channel-history';
  const instanceId = 'test-instance-channel-history';

  beforeEach(async () => {
    testDir = join(tmpdir(), `channel-history-test-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    const userDataPath = join(testDir, 'user-data');
    sdPath = join(testDir, 'sd');
    await mkdir(userDataPath, { recursive: true });
    await mkdir(sdPath, { recursive: true });

    const dbPath = join(userDataPath, 'notecove.db');
    const adapter = new BetterSqliteAdapter(dbPath);
    database = new SqliteDatabase(adapter);
    await database.initialize();

    await database.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath, 'test-uuid-channel-history', Date.now(), 1]
    );

    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockSyncDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);

    // Create a channel in the DB
    const chatChannelRepo = database.getChatChannelRepository();
    const now = Date.now();
    channelId = `channel-history-${Date.now()}`;
    await chatChannelRepo.upsertChannel({
      id: channelId,
      sdId,
      name: 'Test Channel',
      participantsJson: '[]',
      pinnedLinkId: null,
      description: null,
      deleted: false,
      purged: false,
      created: now,
      modified: now,
    });

    // Seed initial CRDT content: one message, "v1 message"
    await crdtManager.loadChannel(channelId, sdId);
    const channelDoc = crdtManager.getChannelDoc(channelId);
    let messageId = '';
    if (channelDoc) {
      channelDoc.initialize({
        id: channelId,
        sdId,
        name: 'Test Channel',
        participants: [],
        deleted: false,
      });
      messageId = channelDoc.addMessage({
        channelId,
        authorId: 'author-1',
        authorName: 'Author One',
        authorHandle: '@author1',
        content: 'v1 message',
        created: now,
        modified: now,
      });
    }
    await crdtManager.unloadChannel(channelId);

    // Record timestamp boundary, then write a second update
    timestampBeforeModify = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 10)); // ensure ts difference

    await crdtManager.loadChannel(channelId, sdId);
    const channelDoc2 = crdtManager.getChannelDoc(channelId);
    if (channelDoc2 && messageId) {
      channelDoc2.editMessage(messageId, { content: 'v2 message' });
    }
    await crdtManager.unloadChannel(channelId);

    timestampAfterModify = Date.now();

    // Build HandlerContext with real everything
    const ctx = {
      database,
      crdtManager,
      storageManager,
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId,
    } as unknown as HandlerContext;

    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`channel-history-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
    setCLIServerContext(ctx);
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
    try {
      await database.close();
      await rm(testDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  });

  // ---------------------------------------------------------------------------
  // Sessions
  // ---------------------------------------------------------------------------

  describe('GET /history/sessions', () => {
    it('returns 200 with an array of sessions', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/sessions`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as unknown[];
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    });

    it('returns 404 for a non-existent channel', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/cli/channels/nonexistent-channel/history/sessions',
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Tags
  // ---------------------------------------------------------------------------

  describe('GET /history/tags', () => {
    it('returns 200 with empty array when no tags', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const tags = JSON.parse(res.body) as unknown[];
      expect(Array.isArray(tags)).toBe(true);
      expect(tags).toHaveLength(0);
    });
  });

  describe('POST /history/tags (add)', () => {
    it('adds a tag at current state and returns tag object', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'v1.0' }),
      });

      expect(res.statusCode).toBe(201);
      const tag = JSON.parse(res.body) as { id: string; name: string; createdAt: number };
      expect(tag.id).toBeDefined();
      expect(tag.name).toBe('v1.0');
      expect(tag.createdAt).toBeGreaterThan(0);
    });

    it('adds a tag at a historical point (with at)', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'before-v2', at: timestampBeforeModify }),
      });

      expect(res.statusCode).toBe(201);
      const tag = JSON.parse(res.body) as {
        id: string;
        name: string;
        historyTimestamp: number;
      };
      expect(tag.name).toBe('before-v2');
      expect(tag.historyTimestamp).toBe(timestampBeforeModify);
    });

    it('returns 404 when channel does not exist', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/cli/channels/nonexistent/history/tags',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'v1.0' }),
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /history/tags/:tagId', () => {
    it('removes a tag by ID', async () => {
      // First create a tag
      const addRes = await server.inject({
        method: 'POST',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'to-delete' }),
      });
      expect(addRes.statusCode).toBe(201);
      const { id: tagId } = JSON.parse(addRes.body) as { id: string };

      // Verify it exists
      const listBefore = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });
      expect((JSON.parse(listBefore.body) as unknown[]).length).toBe(1);

      // Delete it
      const delRes = await server.inject({
        method: 'DELETE',
        url: `/cli/channels/${channelId}/history/tags/${tagId}`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(delRes.statusCode).toBe(200);

      // Verify gone
      const listAfter = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });
      expect((JSON.parse(listAfter.body) as unknown[]).length).toBe(0);
    });

    it('returns 404 for non-existent tag ID', async () => {
      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/channels/${channelId}/history/tags/nonexistent-tag-id`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Diff
  // ---------------------------------------------------------------------------

  describe('GET /history/diff', () => {
    it('returns 200 with diff hunks reflecting the message edit', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/diff?from=${timestampBeforeModify}&to=${timestampAfterModify}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as {
        hunks: { type: string; text: string }[];
        textA: string;
        textB: string;
      };
      expect(Array.isArray(body.hunks)).toBe(true);
      expect(body.textA).toContain('v1 message');
      expect(body.textB).toContain('v2 message');
    });

    it('returns 400 when from/to are missing', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/diff`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 404 for a non-existent channel', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/nonexistent-channel/history/diff?from=${timestampBeforeModify}&to=${timestampAfterModify}`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Pending peer updates merge (gh#131 fix-now item)
  // ---------------------------------------------------------------------------

  describe('pending peer updates merge (gh#131 fix-now item)', () => {
    it('merges a pending peer update into the diff result', async () => {
      // Simulate an update that arrived via peer sync and landed in
      // peer_pending_updates but hasn't yet been folded into the channel's
      // own append-log files — the same situation note/task history already
      // handles via getPendingHistoryUpdates.
      const pendingDoc = new Y.Doc();
      const pendingChannelDoc = new ChannelDoc(channelId, pendingDoc);
      pendingChannelDoc.initialize({
        id: channelId,
        sdId,
        name: 'Test Channel',
        participants: [],
        deleted: false,
      });
      pendingChannelDoc.addMessage({
        channelId,
        authorId: 'author-2',
        authorName: 'Author Two',
        authorHandle: '@author2',
        content: 'pending message',
        created: timestampBeforeModify + 1,
        modified: timestampBeforeModify + 1,
      });
      const pendingUpdateBytes = Y.encodeStateAsUpdate(pendingDoc);

      const repo = database.getPeerPendingUpdatesRepository();
      await repo.insert({
        id: 'pending-row-1',
        itemId: channelId,
        itemType: 'chat_channel',
        senderInstanceId: 'peer-instance-1',
        senderSequence: 1,
        updateData: pendingUpdateBytes,
        receivedAt: timestampBeforeModify + 1,
      });

      const res = await server.inject({
        method: 'GET',
        url: `/cli/channels/${channelId}/history/diff?from=${timestampBeforeModify}&to=${timestampAfterModify}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { textB: string };
      expect(body.textB).toContain('pending message');
    });
  });
});
