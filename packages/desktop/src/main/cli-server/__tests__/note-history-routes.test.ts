/**
 * @jest-environment node
 *
 * Integration tests for note history CLI server routes.
 *
 * Routes under test:
 *   GET  /cli/notes/:noteId/history/sessions
 *   GET  /cli/notes/:noteId/history/diff?from=T1&to=T2
 *   GET  /cli/notes/:noteId/history/tags
 *   POST /cli/notes/:noteId/history/tags          (add tag)
 *   DELETE /cli/notes/:noteId/history/tags/:tagId  (remove by ID)
 *   POST /cli/notes/:noteId/history/restore
 *   POST /cli/notes/:noteId/history/duplicate
 *
 * And the extended note show:
 *   GET  /cli/notes/:noteId?timestamp=T            (historical content by ms epoch)
 *   GET  /cli/notes/:noteId?timestamp=ISO          (historical content by ISO string)
 *
 * Uses real CRDTManagerImpl, SqliteDatabase, and AppendLogManager to
 * exercise the full disk round-trip.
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
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { BetterSqliteAdapter } from '../../database/adapter';
import { SqliteDatabase } from '../../database/database';
import { CRDTManagerImpl } from '../../crdt/crdt-manager';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import {
  AppendLogManager,
  type AppendLogManagerDb,
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
} from '@notecove/shared';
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

describe('Note history CLI server routes', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  let server: FastifyInstance;
  let noteId: string;
  let timestampBeforeModify: number;
  let timestampAfterModify: number;

  const sdId = 'test-sd-history';
  const folderId = 'test-folder-history';
  const profileId = 'test-profile-history';
  const instanceId = 'test-instance-history';

  beforeEach(async () => {
    testDir = join(tmpdir(), `note-history-test-${Date.now()}-${Math.random()}`);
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
      [sdId, 'Test SD', sdPath, 'test-uuid-history', Date.now(), 1]
    );

    await database.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockSyncDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);

    // Create a note in the DB
    const noteRepo = database.getNoteRepository();
    const now = Date.now();
    noteId = `note-history-${Date.now()}`;
    await noteRepo.upsertNote({
      id: noteId,
      title: 'History Test Note',
      sdId,
      folderId,
      created: now,
      modified: now,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
    });

    // Seed initial CRDT content: "Version 1"
    await crdtManager.loadNote(noteId, sdId, false);
    const noteDoc = crdtManager.getNoteDoc(noteId);
    if (noteDoc) {
      noteDoc.initializeNote({
        id: noteId,
        created: now,
        modified: now,
        sdId,
        folderId,
        deleted: false,
        pinned: false,
        isTask: false,
        title: 'History Test Note',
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
      const fragment = noteDoc.content;
      const pm = markdownToProsemirror('Version 1 content');
      prosemirrorJsonToYXmlFragment(pm, fragment);
    }
    await crdtManager.unloadNote(noteId);

    // Record timestamp boundary, then write a second update
    timestampBeforeModify = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 10)); // ensure ts difference

    await crdtManager.loadNote(noteId, sdId, false);
    const noteDoc2 = crdtManager.getNoteDoc(noteId);
    if (noteDoc2) {
      const fragment = noteDoc2.content;
      // Replace with "Version 2" content
      if (fragment.length > 0) fragment.delete(0, fragment.length);
      const pm2 = markdownToProsemirror('Version 2 content');
      prosemirrorJsonToYXmlFragment(pm2, fragment);
    }
    await crdtManager.unloadNote(noteId);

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
    const socketPath = testSocketPath(`note-history-${Date.now()}`);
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
        url: `/cli/notes/${noteId}/history/sessions`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as unknown[];
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    });

    it('returns 404 for a non-existent note', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/cli/notes/nonexistent-note/history/sessions',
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
        url: `/cli/notes/${noteId}/history/tags`,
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
        url: `/cli/notes/${noteId}/history/tags`,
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
        url: `/cli/notes/${noteId}/history/tags`,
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

    it('returns 404 when note does not exist', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes/nonexistent/history/tags',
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
        url: `/cli/notes/${noteId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'to-delete' }),
      });
      expect(addRes.statusCode).toBe(201);
      const { id: tagId } = JSON.parse(addRes.body) as { id: string };

      // Verify it exists
      const listBefore = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });
      expect((JSON.parse(listBefore.body) as unknown[]).length).toBe(1);

      // Delete it
      const delRes = await server.inject({
        method: 'DELETE',
        url: `/cli/notes/${noteId}/history/tags/${tagId}`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(delRes.statusCode).toBe(200);

      // Verify gone
      const listAfter = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });
      expect((JSON.parse(listAfter.body) as unknown[]).length).toBe(0);
    });

    it('returns 404 for non-existent tag ID', async () => {
      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/notes/${noteId}/history/tags/nonexistent-tag-id`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Diff
  // ---------------------------------------------------------------------------

  describe('GET /history/diff', () => {
    it('returns 200 with diff hunks', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}/history/diff?from=${timestampBeforeModify}&to=${timestampAfterModify}`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { hunks: unknown[] };
      expect(Array.isArray(body.hunks)).toBe(true);
    });

    it('returns 400 when from/to are missing', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}/history/diff`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  // ---------------------------------------------------------------------------
  // Restore
  // ---------------------------------------------------------------------------

  describe('POST /history/restore', () => {
    it('returns 200 and restores note content', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${noteId}/history/restore`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ at: timestampBeforeModify }),
      });
      expect(res.statusCode).toBe(200);
    });

    it('returns 400 when at is missing', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${noteId}/history/restore`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(res.statusCode).toBe(400);
    });
  });

  // ---------------------------------------------------------------------------
  // Duplicate
  // ---------------------------------------------------------------------------

  describe('POST /history/duplicate', () => {
    it('returns 200 with a new note ID', async () => {
      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${noteId}/history/duplicate`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ at: timestampBeforeModify, suffix: '(copy)' }),
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { id: string };
      expect(typeof body.id).toBe('string');
      expect(body.id).not.toBe(noteId);
    });
  });

  // ---------------------------------------------------------------------------
  // note show at timestamp
  // ---------------------------------------------------------------------------

  describe('GET /cli/notes/:noteId?timestamp=T', () => {
    it('returns 200 with note content at epoch ms timestamp (far future = current)', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=${Date.now() + 1_000_000}&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { content: string; historicalAt: number };
      expect(body.content).toContain('Version 2');
      expect(body.historicalAt).toBeGreaterThan(0);
    });

    it('returns content from before the modification at early timestamp', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=1&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { content: string };
      // No updates applied at timestamp=1 → empty content
      expect(body.content).toBe('');
    });

    it('accepts ISO 8601 timestamp string', async () => {
      const isoFuture = new Date(Date.now() + 1_000_000).toISOString();
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=${encodeURIComponent(isoFuture)}&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { content: string };
      expect(body.content).toContain('Version 2');
    });

    it('returns 400 for an unparseable timestamp', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=not-a-date`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(400);
    });

    it('respects --format markdown', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=${Date.now() + 1_000_000}&format=markdown`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { content: string; format: string };
      expect(body.content).toBeDefined();
    });
  });

  // ---------------------------------------------------------------------------
  // Integration: tag add → note show --tag roundtrip
  // ---------------------------------------------------------------------------

  describe('tag add → note show --tag roundtrip', () => {
    it('creates a tag at a historical point and retrieves that version via historyTimestamp', async () => {
      // Add a tag at the pre-modification point
      const addRes = await server.inject({
        method: 'POST',
        url: `/cli/notes/${noteId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'before-v2', at: timestampBeforeModify }),
      });
      expect(addRes.statusCode).toBe(201);
      const tag = JSON.parse(addRes.body) as {
        id: string;
        name: string;
        historyTimestamp: number;
      };
      expect(tag.historyTimestamp).toBe(timestampBeforeModify);

      // Now retrieve note at the tag's historyTimestamp
      const showRes = await server.inject({
        method: 'GET',
        url: `/cli/notes/${noteId}?timestamp=${tag.historyTimestamp}&format=text`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(showRes.statusCode).toBe(200);
      const body = JSON.parse(showRes.body) as { content: string; historicalAt: number };

      // Content at timestampBeforeModify should be "Version 1" (before the second write)
      expect(body.content).toContain('Version 1');
      expect(body.historicalAt).toBe(tag.historyTimestamp);
    });
  });
});
