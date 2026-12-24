/**
 * @jest-environment node
 *
 * Tests verifying that content with attachment references is validated before
 * being written to the CRDT document.
 *
 * If a note/task write path receives markdown (or other content) that references
 * attachment IDs not present in the DB, the server must return a 400 with the
 * list of missing IDs.
 *
 * Verifies:
 * - Note PATCH (replace): returns 400 when importImage src not in DB
 * - Note PATCH (replace): returns 200 when importImage src IS in DB
 * - Note PATCH: error body lists ALL missing attachment IDs
 * - Note POST (create): returns 400 when content references missing attachment
 * - notecoveImage with unknown imageId returns 400 (JSON content path)
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-validate01';
const KNOWN_ID = 'knownattachmentid000000001';
const UNKNOWN_ID = 'unknownattachid000000000001';
const UNKNOWN_ID2 = 'unknownattachid000000000002';

function makeNote() {
  return {
    id: NOTE_ID,
    title: 'Test Note',
    sdId: 'sd-1',
    folderId: 'folder-1',
    created: 1000,
    modified: 1000,
    deleted: false,
    pinned: false,
    contentPreview: '',
    contentText: '',
  };
}

function makeAttachment(id: string) {
  return {
    id,
    sdId: 'sd-1',
    filename: 'photo.png',
    mimeType: 'image/png',
    type: 'image' as const,
    size: 100,
    created: 1000,
    deletedAt: null,
    width: 100,
    height: 100,
    pageCount: null,
    pdfTitle: null,
    pdfAuthor: null,
    duration: null,
    codec: null,
  };
}

function buildMockContext(doc: Y.Doc, knownAttachmentIds: string[]) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(makeNote()),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null),
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
    }),
    getAttachment: jest.fn().mockImplementation((id: string) => {
      if (knownAttachmentIds.includes(id)) {
        return Promise.resolve(makeAttachment(id));
      }
      return Promise.resolve(null);
    }),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue(null),
    getDocument: jest.fn().mockReturnValue(doc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    // isLiveDocStale() fails closed on a read error (gh#92); give it a disk
    // read that succeeds with no state so staleness checks don't interfere.
    storageManager: { readDiskState: jest.fn().mockResolvedValue(new Y.Doc()) },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, database };
}

describe('attachment content validation via CLI write paths', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-validate-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 400 when markdown content references an attachment not in DB (PATCH replace)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, []); // No known attachments
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![photo](${UNKNOWN_ID})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string; context?: string };
    expect(body.error).toMatch(/missing attachments/i);
    expect(body.context).toContain(UNKNOWN_ID);
  });

  it('returns 200 when markdown content references an attachment that IS in DB (PATCH replace)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, [KNOWN_ID]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![photo](${KNOWN_ID})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);
  });

  it('lists ALL missing attachment IDs in the 400 error body', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, []); // No known attachments
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![a](${UNKNOWN_ID})\n\n![b](${UNKNOWN_ID2})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string; context?: string };
    expect(body.context).toContain(UNKNOWN_ID);
    expect(body.context).toContain(UNKNOWN_ID2);
  });

  it('returns 400 when markdown content references missing attachment (PATCH append)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, []);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        appendContent: `![photo](${UNKNOWN_ID})`,
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for JSON content containing notecoveImage with unknown imageId', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, []); // No known attachments
    setCLIServerContext(ctx);

    const notecoveImageDoc = {
      type: 'doc',
      content: [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: `notes_${NOTE_ID}_${UNKNOWN_ID}`,
            sdId: 'sd-1',
            alt: '',
            caption: '',
          },
        },
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: JSON.stringify(notecoveImageDoc),
        contentFormat: 'json',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string; context?: string };
    expect(body.context).toContain(UNKNOWN_ID);
  });

  it('returns 200 for JSON content with notecoveImage that exists in DB', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, [KNOWN_ID]);
    setCLIServerContext(ctx);

    const notecoveImageDoc = {
      type: 'doc',
      content: [
        {
          type: 'notecoveImage',
          attrs: {
            imageId: `notes_${NOTE_ID}_${KNOWN_ID}`,
            sdId: 'sd-1',
            alt: '',
            caption: '',
          },
        },
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: JSON.stringify(notecoveImageDoc),
        contentFormat: 'json',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);
  });
});
