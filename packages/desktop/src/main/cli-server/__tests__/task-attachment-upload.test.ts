/**
 * @jest-environment node
 *
 * Integration tests for POST /cli/tasks/:taskId/attachments
 *
 * Verifies:
 * - Returns 200 with attachmentId, filename, mimeType, size, sdId on success
 * - Returns 404 when task not found
 * - Returns 400 when data field is missing
 * - Returns 400 when file extension is blocked
 * - Returns 401 when no auth header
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
import { mkdir, rm, readdir } from 'fs/promises';
import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import { getShardedPath } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const TASK_ID = 'test-task-attach-ul';

function makeTask(sdId: string) {
  return {
    id: TASK_ID,
    title: 'Test Task',
    sdId,
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
    projectId: 'proj-1',
    stateId: 'todo',
    priority: 3,
    typeId: null,
    parentTaskId: null,
    position: null,
    listPosition: 'a0',
    folderListPosition: null,
    assigneeId: null,
  };
}

function buildMockContext(sdId: string, sdPath: string) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(null),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(makeTask(sdId)),
    upsertTask: jest.fn().mockResolvedValue(undefined),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getAttachment: jest.fn().mockResolvedValue(null),
    getAttachmentsByItemId: jest.fn().mockResolvedValue([]),
    getStorageDir: jest.fn().mockResolvedValue({ id: sdId, path: sdPath, name: 'Test SD' }),
    upsertAttachment: jest.fn().mockResolvedValue(undefined),
  };

  const storageManager = {
    getSDPath: jest.fn().mockReturnValue(sdPath),
  };

  const configManager = {
    getFileSizeSettings: jest.fn().mockResolvedValue({ warnMB: 50, maxMB: 500 }),
  };

  const ctx = {
    database,
    storageManager,
    configManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, taskRepo, database, configManager };
}

describe('POST /cli/tasks/:taskId/attachments', () => {
  let server: FastifyInstance;
  let testDir: string;
  let sdPath: string;
  const sdId = 'sd-test-task-upload';

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    testDir = join(tmpdir(), `task-attach-ul-test-${Date.now()}-${Math.random()}`);
    sdPath = join(testDir, 'sd');
    await mkdir(sdPath, { recursive: true });

    const socketPath = testSocketPath(`task-attach-ul-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
    await rm(testDir, { recursive: true, force: true });
  });

  it('returns 200 with full attachment metadata on success', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const pdfBytes = Buffer.from('%PDF-1.4 test');
    const base64Data = pdfBytes.toString('base64');

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'report.pdf',
        mimeType: 'application/pdf',
        data: base64Data,
      }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      filename: 'report.pdf',
      mimeType: 'application/pdf',
      size: pdfBytes.length,
      sdId,
    });
    expect(typeof body['attachmentId']).toBe('string');
    expect((body['attachmentId'] as string).length).toBeGreaterThan(0);
  });

  it('stores the file on disk at the correct task path', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const bytes = Buffer.from('csv,data\n1,2');
    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'data.csv',
        mimeType: 'text/csv',
        data: bytes.toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const attachmentId = body['attachmentId'] as string;

    const shardedRel = getShardedPath('tasks', TASK_ID);
    const attachmentsDir = join(sdPath, shardedRel, 'attachments');
    const files = await readdir(attachmentsDir);
    expect(files.some((f) => f.startsWith(attachmentId))).toBe(true);
  });

  it('returns 404 when task not found', async () => {
    const { ctx, taskRepo } = buildMockContext(sdId, sdPath);
    taskRepo.getTask.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/nonexistent/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'file.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('test').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 400 when data field is missing', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({ filename: 'file.pdf', mimeType: 'application/pdf' }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when file extension is blocked', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'script.sh',
        mimeType: 'application/x-sh',
        data: Buffer.from('#!/bin/bash').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 401 when no auth header', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'file.pdf',
        mimeType: 'application/pdf',
        data: Buffer.from('test').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(401);
  });

  it('returns 413 when the decoded file exceeds the configured maxMB', async () => {
    const { ctx, configManager } = buildMockContext(sdId, sdPath);
    configManager.getFileSizeSettings.mockResolvedValue({ warnMB: 1, maxMB: 1 });
    setCLIServerContext(ctx);

    // 2 MiB decoded — over the configured maxMB of 1
    const bytes = Buffer.alloc(2 * 1024 * 1024, 0x41);
    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'big.pdf',
        mimeType: 'application/pdf',
        data: bytes.toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(413);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body['error']).toMatch(/FILE_TOO_LARGE/);
  });

  it('accepts a file under the configured maxMB', async () => {
    const { ctx, configManager } = buildMockContext(sdId, sdPath);
    configManager.getFileSizeSettings.mockResolvedValue({ warnMB: 1, maxMB: 10 });
    setCLIServerContext(ctx);

    // 2 MiB decoded — under the configured maxMB of 10
    const bytes = Buffer.alloc(2 * 1024 * 1024, 0x41);
    const res = await server.inject({
      method: 'POST',
      url: `/cli/tasks/${TASK_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'ok.pdf',
        mimeType: 'application/pdf',
        data: bytes.toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(200);
  });
});
