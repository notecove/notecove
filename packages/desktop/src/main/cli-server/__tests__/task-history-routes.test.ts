/**
 * @jest-environment node
 *
 * Integration tests for task history CLI server routes.
 *
 * Routes under test:
 *   GET  /cli/tasks/:taskId/history/sessions
 *   GET  /cli/tasks/:taskId/history/tags
 *   POST /cli/tasks/:taskId/history/tags          (add tag)
 *   DELETE /cli/tasks/:taskId/history/tags/:tagId  (remove by ID)
 *
 * And the extended task show:
 *   GET  /cli/tasks/:taskId?timestamp=T            (historical content by ms epoch)
 *   GET  /cli/tasks/:taskId?timestamp=ISO          (historical content by ISO string)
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

describe('Task history CLI server routes', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  let server: FastifyInstance;
  let taskId: string;
  let timestampBeforeModify: number;
  let timestampAfterModify: number;

  const sdId = 'test-sd-task-history';
  const folderId = 'test-folder-task-history';
  const profileId = 'test-profile-task-history';
  const instanceId = 'test-instance-task-history';

  beforeEach(async () => {
    testDir = join(tmpdir(), `task-history-test-${Date.now()}-${Math.random()}`);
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
      [sdId, 'Test SD', sdPath, 'test-uuid-task-history', Date.now(), 1]
    );

    await database.upsertFolder({
      id: folderId,
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Create project (required for tasks)
    const projectRepo = database.getProjectRepository();
    const project = await projectRepo.createProject({
      name: 'Task History Project',
      slugPrefix: 'THP',
      sdId,
      defaultFolderId: folderId,
    });

    // Create task
    const taskRepo = database.getTaskRepository();
    const task = await taskRepo.createTask({
      title: 'History Test Task',
      sdId,
      projectId: project.id,
      folderId,
    });
    taskId = task.id;

    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockSyncDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);

    const now = Date.now();

    // Seed initial CRDT content: "Task Version 1"
    await crdtManager.loadNote(taskId, sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (noteDoc) {
      noteDoc.initializeNote({
        id: taskId,
        created: now,
        modified: now,
        sdId,
        folderId,
        deleted: false,
        pinned: false,
        isTask: true,
        title: 'History Test Task',
        projectId: project.id,
        stateId: task.stateId,
        priority: task.priority,
        typeId: null,
        typeIds: [],
        parentTaskId: null,
        boardPositions: null,
        listPosition: task.listPosition,
        folderListPosition: null,
        assigneeId: null,
      });
      const fragment = noteDoc.content;
      const pm = markdownToProsemirror('Task Version 1 content');
      prosemirrorJsonToYXmlFragment(pm, fragment);
    }
    await crdtManager.unloadNote(taskId);

    // Record timestamp boundary, then write a second update
    timestampBeforeModify = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 10)); // ensure ts difference

    await crdtManager.loadNote(taskId, sdId, true);
    const noteDoc2 = crdtManager.getNoteDoc(taskId);
    if (noteDoc2) {
      const fragment = noteDoc2.content;
      if (fragment.length > 0) fragment.delete(0, fragment.length);
      const pm2 = markdownToProsemirror('Task Version 2 content');
      prosemirrorJsonToYXmlFragment(pm2, fragment);
    }
    await crdtManager.unloadNote(taskId);

    timestampAfterModify = Date.now();

    const ctx = {
      database,
      crdtManager,
      storageManager,
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId,
    } as unknown as HandlerContext;

    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-history-${Date.now()}`);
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
        url: `/cli/tasks/${taskId}/history/sessions`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as unknown[];
      expect(Array.isArray(body)).toBe(true);
      expect(body.length).toBeGreaterThan(0);
    });

    it('returns 404 for a non-existent task', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/cli/tasks/nonexistent-task/history/sessions',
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
        url: `/cli/tasks/${taskId}/history/tags`,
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
        url: `/cli/tasks/${taskId}/history/tags`,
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
        url: `/cli/tasks/${taskId}/history/tags`,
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

    it('returns 404 when task does not exist', async () => {
      const res = await server.inject({
        method: 'POST',
        url: '/cli/tasks/nonexistent/history/tags',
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
        url: `/cli/tasks/${taskId}/history/tags`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'to-delete' }),
      });
      expect(addRes.statusCode).toBe(201);
      const { id: tagId } = JSON.parse(addRes.body) as { id: string };

      // Delete it
      const delRes = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${taskId}/history/tags/${tagId}`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(delRes.statusCode).toBe(200);

      // Verify gone
      const listAfter = await server.inject({
        method: 'GET',
        url: `/cli/tasks/${taskId}/history/tags`,
        headers: { authorization: AUTH_HEADER },
      });
      expect((JSON.parse(listAfter.body) as unknown[]).length).toBe(0);
    });

    it('returns 404 for non-existent tag ID', async () => {
      const res = await server.inject({
        method: 'DELETE',
        url: `/cli/tasks/${taskId}/history/tags/nonexistent-tag-id`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Historical task show via ?timestamp=
  // ---------------------------------------------------------------------------

  describe('GET /cli/tasks/:taskId?timestamp=T', () => {
    it('returns 200 with task content at epoch ms timestamp (far future = current)', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/tasks/${taskId}?timestamp=${timestampAfterModify + 1000}&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { description?: string; historicalAt?: number };
      expect(body.historicalAt).toBeDefined();
      expect(body.description).toContain('Version 2');
    });

    it('returns content from before the modification at early timestamp', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/tasks/${taskId}?timestamp=1&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { description?: string; historicalAt?: number };
      // At timestamp 1, no updates have been applied → empty content
      expect(body.description ?? '').toBe('');
    });

    it('accepts ISO 8601 timestamp string', async () => {
      const iso = new Date(timestampAfterModify + 1000).toISOString();
      const res = await server.inject({
        method: 'GET',
        url: `/cli/tasks/${taskId}?timestamp=${encodeURIComponent(iso)}&format=text`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as { historicalAt?: number };
      expect(body.historicalAt).toBeDefined();
    });

    it('returns 400 for an unparseable timestamp', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/cli/tasks/${taskId}?timestamp=not-a-date`,
        headers: { authorization: AUTH_HEADER },
      });
      expect(res.statusCode).toBe(400);
    });
  });
});
