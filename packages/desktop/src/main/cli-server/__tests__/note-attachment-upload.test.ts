/**
 * @jest-environment node
 *
 * Integration tests for POST /cli/notes/:noteId/attachments
 *
 * Verifies:
 * - Returns 200 with attachmentId, filename, mimeType, size, sdId on success
 * - Returns 404 when note not found
 * - Returns 400 when base64 data is missing or invalid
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

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-attach-ul';

function makeNote(sdId: string) {
  return {
    id: NOTE_ID,
    title: 'Test Note',
    sdId,
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
  };
}

function buildMockContext(sdId: string, sdPath: string) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(makeNote(sdId)),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null),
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

  const ctx = {
    database,
    storageManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, noteRepo, database };
}

describe('POST /cli/notes/:noteId/attachments', () => {
  let server: FastifyInstance;
  let testDir: string;
  let sdPath: string;
  const sdId = 'sd-test-upload';

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    testDir = join(tmpdir(), `attach-ul-test-${Date.now()}-${Math.random()}`);
    sdPath = join(testDir, 'sd');
    await mkdir(sdPath, { recursive: true });

    const socketPath = `/tmp/test-note-attach-ul-${Date.now()}.sock`;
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

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const base64Data = pngBytes.toString('base64');

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'photo.png',
        mimeType: 'image/png',
        data: base64Data,
      }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(body).toMatchObject({
      filename: 'photo.png',
      mimeType: 'image/png',
      size: pngBytes.length,
      sdId,
    });
    expect(typeof body['attachmentId']).toBe('string');
    expect((body['attachmentId'] as string).length).toBeGreaterThan(0);
  });

  it('stores the file on disk at the correct path', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
    const base64Data = pngBytes.toString('base64');

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'photo.png',
        mimeType: 'image/png',
        data: base64Data,
      }),
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    const attachmentId = body['attachmentId'] as string;

    const shardedRel = getShardedPath('notes', NOTE_ID);
    const attachmentsDir = join(sdPath, shardedRel, 'attachments');
    const files = await readdir(attachmentsDir);
    expect(files.some((f) => f.startsWith(attachmentId))).toBe(true);
  });

  it('returns 404 when note not found', async () => {
    const { ctx, noteRepo } = buildMockContext(sdId, sdPath);
    noteRepo.getNote.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/nonexistent/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'photo.png',
        mimeType: 'image/png',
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
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({ filename: 'photo.png', mimeType: 'image/png' }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when filename is missing', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        mimeType: 'image/png',
        data: Buffer.from('test').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 when file extension is blocked', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'malware.exe',
        mimeType: 'application/octet-stream',
        data: Buffer.from('evil').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as Record<string, unknown>;
    expect(typeof body['error']).toBe('string');
  });

  it('returns 401 when no auth header', async () => {
    const { ctx } = buildMockContext(sdId, sdPath);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'POST',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        filename: 'photo.png',
        mimeType: 'image/png',
        data: Buffer.from('test').toString('base64'),
      }),
    });

    expect(res.statusCode).toBe(401);
  });
});
