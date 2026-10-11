/**
 * @jest-environment node
 *
 * Integration tests for GET /cli/notes/:noteId/attachments/:attachmentId
 *
 * Verifies:
 * - Returns 200 with binary data and correct Content-Type
 * - Returns 404 when note not found
 * - Returns 404 when attachment file not found
 * - Falls back to filesystem scan when attachment not in DB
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
import { mkdir, writeFile, rm } from 'fs/promises';
import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import { getShardedPath } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-attach-dl';
const ATTACHMENT_ID = 'att123xyz456';

function makeNote(sdId: string, overrides = {}) {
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
    ...overrides,
  };
}

function buildMockContext(sdId: string, sdPath: string, attachmentRecord: unknown | null) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(makeNote(sdId)),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null),
  };

  const attachmentRepo = {
    getAttachment: jest.fn().mockResolvedValue(attachmentRecord),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getAttachmentRepository: jest.fn().mockReturnValue(attachmentRepo),
    getAttachment: jest.fn().mockResolvedValue(attachmentRecord),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(null),
    getDocument: jest.fn().mockReturnValue(new Y.Doc()),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const storageManager = {
    getSDPath: jest.fn().mockReturnValue(sdPath),
  };

  const ctx = {
    database,
    crdtManager,
    storageManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, noteRepo, attachmentRepo };
}

describe('GET /cli/notes/:noteId/attachments/:attachmentId', () => {
  let server: FastifyInstance;
  let testDir: string;
  let sdPath: string;
  const sdId = 'sd-test-download';

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    testDir = join(tmpdir(), `attach-dl-test-${Date.now()}-${Math.random()}`);
    sdPath = join(testDir, 'sd');
    await mkdir(sdPath, { recursive: true });

    const socketPath = testSocketPath(`note-attach-dl-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
    await rm(testDir, { recursive: true, force: true });
  });

  async function createAttachmentFile(
    noteId: string,
    attachmentId: string,
    ext: string,
    content: Buffer
  ): Promise<string> {
    const shardedRel = getShardedPath('notes', noteId);
    const attachmentsDir = join(sdPath, shardedRel, 'attachments');
    await mkdir(attachmentsDir, { recursive: true });
    const filePath = join(attachmentsDir, `${attachmentId}.${ext}`);
    await writeFile(filePath, content);
    return filePath;
  }

  it('returns 200 with binary data and Content-Type for known attachment', async () => {
    const imageBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47]); // PNG magic bytes
    await createAttachmentFile(NOTE_ID, ATTACHMENT_ID, 'png', imageBytes);

    const attachmentRecord = {
      id: ATTACHMENT_ID,
      sdId,
      filename: 'photo.png',
      mimeType: 'image/png',
      type: 'image',
      size: imageBytes.length,
      created: Date.now(),
      deletedAt: null,
      width: 100,
      height: 100,
      pageCount: null,
      pdfTitle: null,
      pdfAuthor: null,
      duration: null,
      codec: null,
    };

    const { ctx } = buildMockContext(sdId, sdPath, attachmentRecord);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments/${ATTACHMENT_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('image/png');
    expect(Buffer.from(res.rawPayload)).toEqual(imageBytes);
  });

  it('falls back to filesystem scan when attachment not in DB', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4');
    await createAttachmentFile(NOTE_ID, ATTACHMENT_ID, 'pdf', pdfBytes);

    // Attachment not in DB — null returned
    const { ctx } = buildMockContext(sdId, sdPath, null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments/${ATTACHMENT_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(res.rawPayload)).toEqual(pdfBytes);
  });

  it('returns 404 when note is not found', async () => {
    const { ctx, noteRepo } = buildMockContext(sdId, sdPath, null);
    noteRepo.getNote.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/unknown-note/attachments/${ATTACHMENT_ID}`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when attachment file does not exist on disk', async () => {
    const { ctx } = buildMockContext(sdId, sdPath, null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments/nonexistent-attachment`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 401 when no auth header', async () => {
    const { ctx } = buildMockContext(sdId, sdPath, null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments/${ATTACHMENT_ID}`,
    });

    expect(res.statusCode).toBe(401);
  });
});
