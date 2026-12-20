/**
 * @jest-environment node
 *
 * Tests verifying that importImage nodes with bare attachment IDs are resolved
 * to notecoveImage nodes when writing markdown content via the CLI server.
 *
 * This covers the case where a user writes:
 *   ![photo](attachmentId)
 * in markdown content and the attachment exists in storage — the server should
 * store a notecoveImage node (renderable by the desktop app) instead of the
 * intermediate importImage node.
 *
 * Verifies:
 * - Note PATCH (replace): importImage → notecoveImage when attachment exists in DB
 * - Note PATCH (append): importImage → notecoveImage when attachment exists in DB
 * - importImage src that is NOT a known attachment is left as-is (no crash)
 * - notecoveImage imageId uses format: notes_{noteId}_{attachmentId}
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
import { xmlFragmentToJson } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-imgres';
const ATTACHMENT_ID = 'abc123def456ghi789jkl012mn';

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

function buildMockContext(doc: Y.Doc, attachmentRecord: ReturnType<typeof makeAttachment> | null) {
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
    getAttachment: jest.fn().mockResolvedValue(attachmentRecord),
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

/** Walk a ProseMirror JSON tree and collect all nodes of a given type. */
function findNodes(
  node: { type?: string; content?: unknown[]; attrs?: Record<string, unknown> },
  type: string
): Array<{ type: string; attrs?: Record<string, unknown> }> {
  const results: Array<{ type: string; attrs?: Record<string, unknown> }> = [];
  if (node.type === type) results.push(node as { type: string; attrs?: Record<string, unknown> });
  if (node.content) {
    for (const child of node.content) {
      results.push(...findNodes(child as typeof node, type));
    }
  }
  return results;
}

describe('note importImage resolution via CLI PATCH', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-imgres-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('resolves importImage to notecoveImage when attachment exists in DB (replace)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, makeAttachment(ATTACHMENT_ID));
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![photo](${ATTACHMENT_ID})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);

    const fragment = doc.getXmlFragment('content');
    const jsonContent = xmlFragmentToJson(fragment);

    const importImageNodes = findNodes(jsonContent, 'importImage');
    const notecoveImageNodes = findNodes(jsonContent, 'notecoveImage');

    expect(importImageNodes).toHaveLength(0);
    expect(notecoveImageNodes).toHaveLength(1);
    expect(notecoveImageNodes[0]!.attrs?.['imageId']).toBe(`notes_${NOTE_ID}_${ATTACHMENT_ID}`);
  });

  it('resolves importImage to notecoveImage when attachment exists in DB (append)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, makeAttachment(ATTACHMENT_ID));
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        appendContent: `![photo](${ATTACHMENT_ID})`,
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);

    const fragment = doc.getXmlFragment('content');
    const jsonContent = xmlFragmentToJson(fragment);

    const importImageNodes = findNodes(jsonContent, 'importImage');
    const notecoveImageNodes = findNodes(jsonContent, 'notecoveImage');

    expect(importImageNodes).toHaveLength(0);
    expect(notecoveImageNodes).toHaveLength(1);
  });

  it('returns 400 when attachment is NOT in DB (validation rejects missing attachment)', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc, null); // No attachment in DB
    setCLIServerContext(ctx);

    const unknownId = 'unknownattachmentid0000000';
    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![photo](${unknownId})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    // Content validation returns 400 for unknown attachment IDs
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string; context?: string };
    expect(body.context).toContain(unknownId);
  });

  it('stores notecoveImage with correct sdId from attachment record', async () => {
    const doc = new Y.Doc();
    const attachment = makeAttachment(ATTACHMENT_ID);
    attachment.sdId = 'custom-sd-id';
    const { ctx } = buildMockContext(doc, attachment);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: `![photo](${ATTACHMENT_ID})`,
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);

    const fragment = doc.getXmlFragment('content');
    const jsonContent = xmlFragmentToJson(fragment);
    const notecoveImageNodes = findNodes(jsonContent, 'notecoveImage');

    expect(notecoveImageNodes[0]!.attrs?.['sdId']).toBe('custom-sd-id');
  });
});
