/**
 * @jest-environment node
 *
 * Integration tests for GET /cli/notes/:noteId/attachments
 *
 * Verifies:
 * - Returns list of attachment nodes extracted from CRDT
 * - Handles notecoveImage, notecovePdf, notecoveVideo, notecoveFile
 * - Returns 404 for unknown note
 * - Returns 403 for unauthorized access
 * - anchored: true for content-referenced attachments
 * - anchored: false for disk-only (unanchored) attachments
 * - markdownRef included in each attachment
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
import { mkdir, writeFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { getShardedPath } from '@notecove/shared';
import { createCLIServer, setCLIServerContext } from '../cli-server.js';
import type { HandlerContext } from '../../ipc/handlers/types.js';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-attach-list';

function makeNote(overrides = {}) {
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
    ...overrides,
  };
}

function buildMockContext(
  doc: Y.Doc,
  sdPath = '/nonexistent/path',
  knownAttachmentIds: string[] = []
) {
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
    getCommentThreadsForNote: jest.fn().mockResolvedValue([]),
    getRepliesForThread: jest.fn().mockResolvedValue([]),
    getAttachment: jest.fn().mockImplementation((id: string) => {
      if (knownAttachmentIds.includes(id)) {
        return Promise.resolve({
          id,
          sdId: 'sd-1',
          filename: `${id}.png`,
          mimeType: 'image/png',
          type: 'image',
          size: 100,
          created: 1000,
          deletedAt: null,
        });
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

  return { ctx, noteRepo };
}

function addImageNode(fragment: Y.XmlFragment, imageId: string, alt = '', caption = '') {
  const img = new Y.XmlElement('notecoveImage');
  img.setAttribute('imageId', imageId);
  img.setAttribute('sdId', 'sd-1');
  img.setAttribute('alt', alt);
  img.setAttribute('caption', caption);
  fragment.push([img]);
}

function addPdfNode(fragment: Y.XmlFragment, attachmentId: string, filename: string | null) {
  const pdf = new Y.XmlElement('notecovePdf');
  pdf.setAttribute('attachmentId', attachmentId);
  if (filename) pdf.setAttribute('filename', filename);
  fragment.push([pdf]);
}

function addVideoNode(fragment: Y.XmlFragment, attachmentId: string, filename: string | null) {
  const video = new Y.XmlElement('notecoveVideo');
  video.setAttribute('attachmentId', attachmentId);
  if (filename) video.setAttribute('filename', filename);
  fragment.push([video]);
}

function addFileNode(
  fragment: Y.XmlFragment,
  attachmentId: string,
  filename: string | null,
  mimeType: string | null
) {
  const file = new Y.XmlElement('notecoveFile');
  file.setAttribute('attachmentId', attachmentId);
  if (filename) file.setAttribute('filename', filename);
  if (mimeType) file.setAttribute('mimeType', mimeType);
  fragment.push([file]);
}

describe('GET /cli/notes/:noteId/attachments', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-attach-list-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('returns 200 with empty list when note has no attachments', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const para = new Y.XmlElement('paragraph');
    const text = new Y.XmlText('just text');
    para.push([text]);
    fragment.push([para]);

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: unknown[] };
    expect(body.attachments).toEqual([]);
  });

  it('returns notecoveImage attachment with stripped attachmentId', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addImageNode(fragment, `notes_${NOTE_ID}_abc123def456`, 'My photo', '');

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: unknown[] };
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0]).toMatchObject({
      type: 'image',
      attachmentId: 'abc123def456',
      alt: 'My photo',
    });
  });

  it('returns notecovePdf attachment', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addPdfNode(fragment, 'pdf123', 'report.pdf');

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: unknown[] };
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0]).toMatchObject({
      type: 'pdf',
      attachmentId: 'pdf123',
      filename: 'report.pdf',
    });
  });

  it('returns notecoveVideo attachment', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addVideoNode(fragment, 'vid456', 'demo.mp4');

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: unknown[] };
    expect(body.attachments[0]).toMatchObject({ type: 'video', attachmentId: 'vid456' });
  });

  it('returns notecoveFile attachment', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addFileNode(fragment, 'fil789', 'data.csv', 'text/csv');

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: unknown[] };
    expect(body.attachments[0]).toMatchObject({
      type: 'file',
      attachmentId: 'fil789',
      filename: 'data.csv',
      mimeType: 'text/csv',
    });
  });

  it('returns all attachment types from mixed doc', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addImageNode(fragment, `notes_${NOTE_ID}_img1`, '', '');
    addPdfNode(fragment, 'pdf1', 'doc.pdf');
    addVideoNode(fragment, 'vid1', null);
    addFileNode(fragment, 'fil1', null, null);

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as { attachments: { type: string }[] };
    expect(body.attachments).toHaveLength(4);
    expect(body.attachments.map((a) => a.type)).toEqual(['image', 'pdf', 'video', 'file']);
  });

  it('returns 404 when note is not found', async () => {
    const doc = new Y.Doc();
    const { ctx, noteRepo } = buildMockContext(doc);
    noteRepo.getNote.mockResolvedValue(null);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: '/cli/notes/unknown-note-id/attachments',
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(404);
  });

  it('returns 401 when no auth header', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
    });

    expect(res.statusCode).toBe(401);
  });

  it('includes anchored: true for content-referenced attachments', async () => {
    const ATTACHMENT_ID = 'abc123def456ghi789jkl012mn';
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addImageNode(fragment, `notes_${NOTE_ID}_${ATTACHMENT_ID}`, 'My photo', '');

    const { ctx } = buildMockContext(doc, '/nonexistent', [ATTACHMENT_ID]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      attachments: { attachmentId: string; anchored: boolean }[];
    };
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0]!.attachmentId).toBe(ATTACHMENT_ID);
    expect(body.attachments[0]!.anchored).toBe(true);
  });

  it('includes markdownRef for image attachment', async () => {
    const ATTACHMENT_ID = 'abc123def456ghi789jkl012mn';
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    addImageNode(fragment, `notes_${NOTE_ID}_${ATTACHMENT_ID}`, 'My photo', '');

    const { ctx } = buildMockContext(doc, '/nonexistent', [ATTACHMENT_ID]);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'GET',
      url: `/cli/notes/${NOTE_ID}/attachments`,
      headers: { authorization: AUTH_HEADER },
    });

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      attachments: { markdownRef: string }[];
    };
    expect(body.attachments[0]!.markdownRef).toMatch(/^!\[.*\]\(.*\)$/);
  });

  it('includes disk-only (unanchored) attachment with anchored: false', async () => {
    const UNANCHORED_ID = 'disk0nlyattachment00000001';
    const tempSdPath = join(tmpdir(), `test-sd-unanchored-${Date.now()}`);
    const shardedPath = getShardedPath('notes', NOTE_ID).replace(/\/$/, '');
    const attachmentsDir = join(tempSdPath, shardedPath, 'attachments');

    await mkdir(attachmentsDir, { recursive: true });
    await writeFile(join(attachmentsDir, `${UNANCHORED_ID}.png`), 'fake image data');
    await writeFile(
      join(attachmentsDir, `${UNANCHORED_ID}.meta.json`),
      JSON.stringify({ filename: 'unanchored.png', mimeType: 'image/png', size: 15, created: 1000 })
    );

    try {
      const doc = new Y.Doc();
      // No content attachments — only disk attachment
      const { ctx } = buildMockContext(doc, tempSdPath);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${NOTE_ID}/attachments`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as {
        attachments: { attachmentId: string; anchored: boolean; markdownRef: string }[];
      };

      const unanchored = body.attachments.find((a) => a.attachmentId === UNANCHORED_ID);
      expect(unanchored).toBeDefined();
      expect(unanchored!.anchored).toBe(false);
      expect(unanchored!.markdownRef).toMatch(/^!\[.*\]\(.*\)$/);
    } finally {
      await rm(tempSdPath, { recursive: true, force: true });
    }
  });

  it('merges content-anchored and disk-only attachments in one list', async () => {
    const CONTENT_ID = 'contentanchoredid000000001';
    const DISK_ID = 'diskonlyattachmentid000001';
    const tempSdPath = join(tmpdir(), `test-sd-merged-${Date.now()}`);
    const shardedPath = getShardedPath('notes', NOTE_ID).replace(/\/$/, '');
    const attachmentsDir = join(tempSdPath, shardedPath, 'attachments');

    await mkdir(attachmentsDir, { recursive: true });
    // Also create the content-anchored attachment file on disk (as would happen after upload)
    await writeFile(join(attachmentsDir, `${CONTENT_ID}.png`), 'content image');
    await writeFile(
      join(attachmentsDir, `${CONTENT_ID}.meta.json`),
      JSON.stringify({ filename: 'content.png', mimeType: 'image/png', size: 13, created: 1000 })
    );
    await writeFile(join(attachmentsDir, `${DISK_ID}.pdf`), 'disk pdf');
    await writeFile(
      join(attachmentsDir, `${DISK_ID}.meta.json`),
      JSON.stringify({ filename: 'disk.pdf', mimeType: 'application/pdf', size: 8, created: 1000 })
    );

    try {
      const doc = new Y.Doc();
      const fragment = doc.getXmlFragment('content');
      // Only CONTENT_ID is in the CRDT content
      addImageNode(fragment, `notes_${NOTE_ID}_${CONTENT_ID}`, '', '');

      const { ctx } = buildMockContext(doc, tempSdPath, [CONTENT_ID]);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'GET',
        url: `/cli/notes/${NOTE_ID}/attachments`,
        headers: { authorization: AUTH_HEADER },
      });

      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body) as {
        attachments: { attachmentId: string; anchored: boolean }[];
      };

      expect(body.attachments).toHaveLength(2);
      const contentItem = body.attachments.find((a) => a.attachmentId === CONTENT_ID);
      const diskItem = body.attachments.find((a) => a.attachmentId === DISK_ID);
      expect(contentItem!.anchored).toBe(true);
      expect(diskItem!.anchored).toBe(false);
    } finally {
      await rm(tempSdPath, { recursive: true, force: true });
    }
  });
});
