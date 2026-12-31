/**
 * @jest-environment node
 *
 * Real integration test for PUT /cli/tasks/:taskId/content with format: 'markdown'
 *
 * Uses real CRDTManagerImpl, SqliteDatabase, and AppendLogManager to verify
 * that the full disk round-trip works: markdown content is written as structured
 * CRDT elements (heading, paragraph), persisted to disk, and correctly
 * reconstructed when the note is reloaded.
 *
 * This test exists because the mock tests confirm in-memory correctness,
 * but cannot detect bugs in the disk persistence or reload paths.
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
import {
  AppendLogManager,
  type AppendLogManagerDb,
  extractTextFromFragment,
} from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';

// Minimal mock DB for AppendLogManager sync state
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

describe('PUT /cli/tasks/:taskId/content — real CRDT round-trip (disk persistence)', () => {
  let testDir: string;
  let sdPath: string;
  let database: SqliteDatabase;
  let crdtManager: CRDTManagerImpl;
  let storageManager: AppendLogManager;
  let server: FastifyInstance;
  let taskId: string;

  const sdId = 'test-sd-task-content';
  const profileId = 'test-profile-tc';
  const instanceId = 'test-instance-tc';

  beforeEach(async () => {
    // Create unique test directory
    testDir = join(tmpdir(), `task-content-rt-${Date.now()}-${Math.random()}`);
    await mkdir(testDir, { recursive: true });

    const userDataPath = join(testDir, 'user-data');
    sdPath = join(testDir, 'sd');
    await mkdir(userDataPath, { recursive: true });
    await mkdir(sdPath, { recursive: true });

    // Initialize real database
    const dbPath = join(userDataPath, 'notecove.db');
    const adapter = new BetterSqliteAdapter(dbPath);
    database = new SqliteDatabase(adapter);
    await database.initialize();

    // Register storage directory
    await database.getAdapter().exec(
      `INSERT INTO storage_dirs (id, name, path, uuid, created, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sdId, 'Test SD', sdPath, 'test-uuid-task-content', Date.now(), 1]
    );

    // Create folder
    await database.upsertFolder({
      id: 'test-folder-tc',
      sdId,
      name: 'Test Folder',
      parentId: null,
      order: 0,
      deleted: false,
    });

    // Create project
    const projectRepo = database.getProjectRepository();
    const project = await projectRepo.createProject({
      name: 'Test Project',
      slugPrefix: 'TEST',
      sdId,
      defaultFolderId: 'test-folder-tc',
    });

    // Create task
    const taskRepo = database.getTaskRepository();
    const task = await taskRepo.createTask({
      title: 'Test Task',
      sdId,
      projectId: project.id,
      folderId: 'test-folder-tc',
    });
    taskId = task.id;

    // Initialize real storage manager and CRDT manager
    const fsAdapter = new NodeFileSystemAdapter();
    storageManager = new AppendLogManager(fsAdapter, mockSyncDb, profileId, instanceId);
    storageManager.registerSD(sdId, sdPath);

    crdtManager = new CRDTManagerImpl(storageManager as any, database);

    // Initialize the task CRDT (required before content can be read/written)
    await crdtManager.loadNote(taskId, sdId, true);
    const noteDoc = crdtManager.getNoteDoc(taskId);
    if (noteDoc) {
      noteDoc.initializeNote({
        id: taskId,
        created: task.created,
        modified: task.modified,
        sdId,
        folderId: 'test-folder-tc',
        deleted: false,
        pinned: false,
        isTask: true,
        title: task.title,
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
    }
    await crdtManager.unloadNote(taskId);

    // Build HandlerContext with real database and CRDT manager
    const ctx = {
      database,
      crdtManager,
      storageManager,
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId,
    } as unknown as HandlerContext;

    // Set up CLI server with real context
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`task-content-rt-${Date.now()}`);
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
      // Ignore cleanup errors
    }
  });

  it('persists markdown content as structured CRDT elements that survive disk reload', async () => {
    // Call the PUT endpoint with markdown content
    const res = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${taskId}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '## A heading\n\nSome bold **text** here',
        format: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);

    // Reload the note from disk (simulates the user opening the task fresh)
    await crdtManager.loadNote(taskId, sdId, true);
    const doc = crdtManager.getDocument(taskId);
    expect(doc).toBeDefined();

    const fragment = doc!.getXmlFragment('content');
    const text = extractTextFromFragment(fragment);

    // Text should contain heading content WITHOUT markdown syntax
    expect(text).toContain('A heading');
    expect(text).toContain('Some bold');
    expect(text).toContain('text here');

    // MUST NOT have raw markdown syntax — if it does, the text path ran instead of markdown
    expect(text).not.toContain('## A heading');
    expect(text).not.toContain('**text**');

    // MUST have a heading element (not a plain paragraph with raw ## text)
    let hasHeadingElement = false;
    for (let i = 0; i < fragment.length; i++) {
      const child = fragment.get(i);
      if (child instanceof Y.XmlElement && child.nodeName === 'heading') {
        hasHeadingElement = true;
        break;
      }
    }
    expect(hasHeadingElement).toBe(true);

    await crdtManager.unloadNote(taskId);
  });

  it('replaces existing task content with markdown structure after disk reload', async () => {
    // First, set some plain text content
    const firstRes = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${taskId}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: 'Original plain text content', format: 'text' }),
    });
    expect(firstRes.statusCode).toBe(200);

    // Now update with markdown format
    const secondRes = await server.inject({
      method: 'PUT',
      url: `/cli/tasks/${taskId}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: '## New heading\n\nNew body', format: 'markdown' }),
    });
    expect(secondRes.statusCode).toBe(200);

    // Reload from disk
    await crdtManager.loadNote(taskId, sdId, true);
    const doc = crdtManager.getDocument(taskId);
    expect(doc).toBeDefined();

    const fragment = doc!.getXmlFragment('content');
    const text = extractTextFromFragment(fragment);

    // Old plain text content must be gone
    expect(text).not.toContain('Original plain text content');

    // New content must be present
    expect(text).toContain('New heading');
    expect(text).toContain('New body');

    // Must not have raw markdown syntax
    expect(text).not.toContain('## New heading');

    // Must have a heading element
    let hasHeadingElement = false;
    for (let i = 0; i < fragment.length; i++) {
      const child = fragment.get(i);
      if (child instanceof Y.XmlElement && child.nodeName === 'heading') {
        hasHeadingElement = true;
        break;
      }
    }
    expect(hasHeadingElement).toBe(true);

    await crdtManager.unloadNote(taskId);
  });
});
