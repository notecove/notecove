/**
 * @jest-environment node
 *
 * Step 5 verification (gh#117): confirms the `contentFormat: 'json'` content
 * path for POST /cli/notes and PATCH /cli/notes/:noteId gets the same
 * heading-id assignment and headings_json population as the `markdown` path.
 *
 * Both formats only differ in how the raw `content` string is parsed into
 * ProseMirrorNode[] (JSON.parse vs markdownToProsemirror) — from there, every
 * write path (prosemirrorJsonToYXmlFragment, applySurgicalContentUpdate,
 * applySurgicalDiff, appendProsemirrorJsonToYXmlFragment) converges on the
 * same createPopulatedXmlElement choke point (Step 1), so no separate
 * implementation is needed for the json format — this file only verifies
 * that coverage holds.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initializeNote: jest.fn().mockResolvedValue(undefined),
    initializeTask: jest.fn().mockResolvedValue(undefined),
  })),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { markdownToProsemirror, prosemirrorJsonToYXmlFragment } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import type { StorageDirCache, HeadingInfo } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-headings-json-fmt';

function makeStorageDir(id: string): StorageDirCache {
  return { id, name: `SD ${id}`, path: `/tmp/sd-${id}`, uuid: null, created: 1000, isActive: true };
}

function makeNote(overrides: Record<string, unknown> = {}) {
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
    headingsJson: null as string | null,
    ...overrides,
  };
}

function buildPostMockContext(doc: Y.Doc) {
  const createdNotes: { id: string; headingsJson?: string | null }[] = [];

  const noteRepo = {
    upsertNote: jest
      .fn()
      .mockImplementation((note: { id: string; headingsJson?: string | null }) => {
        const existing = createdNotes.findIndex((n) => n.id === note.id);
        if (existing >= 0) {
          createdNotes[existing] = { ...note };
        } else {
          createdNotes.push({ ...note });
        }
        return Promise.resolve();
      }),
    getNote: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(createdNotes.find((n) => n.id === id) ?? null)
      ),
  };

  const sdA = makeStorageDir('sd-a');
  const database = {
    getAllStorageDirs: jest.fn().mockResolvedValue([sdA]),
    getStorageDir: jest.fn().mockResolvedValue(sdA),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getFolder: jest.fn().mockResolvedValue(null),
  };

  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn().mockReturnValue({ initializeNote: jest.fn() }),
    getDocument: jest.fn().mockReturnValue(doc),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    waitForPendingUpdates: jest.fn().mockResolvedValue(undefined),
  };

  const ctx = {
    database,
    crdtManager,
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, createdNotes };
}

function buildPatchMockContext(doc: Y.Doc, initialNote = makeNote()) {
  let currentNote = { ...initialNote };

  const noteRepo = {
    getNote: jest.fn().mockImplementation(() => Promise.resolve({ ...currentNote })),
    upsertNote: jest.fn().mockImplementation((note: Record<string, unknown>) => {
      currentNote = { ...currentNote, ...note };
      return Promise.resolve();
    }),
  };

  const taskRepo = { getTask: jest.fn().mockResolvedValue(null) };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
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
    storageManager: { readDiskState: jest.fn().mockResolvedValue(new Y.Doc()) },
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, getCurrentNote: () => currentNote };
}

describe('contentFormat: json — headings_json coverage (Step 5)', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-headings-json-fmt-${Date.now()}-${Math.random()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('POST /cli/notes with contentFormat json populates headings_json', async () => {
    const { ctx, createdNotes } = buildPostMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const jsonDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'JSON Heading' }],
        },
        { type: 'paragraph', content: [{ type: 'text', text: 'body text' }] },
      ],
    };

    const res = await server.inject({
      method: 'POST',
      url: '/cli/notes',
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: JSON.stringify(jsonDoc), contentFormat: 'json' }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(createdNotes[0]?.headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('JSON Heading');
    expect(headings[0]?.id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
  });

  it('PATCH /cli/notes/:noteId full replace with contentFormat json populates headings_json', async () => {
    const { ctx, getCurrentNote } = buildPatchMockContext(new Y.Doc());
    setCLIServerContext(ctx);

    const jsonDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Replaced JSON Heading' }],
        },
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: JSON.stringify(jsonDoc),
        contentFormat: 'json',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('Replaced JSON Heading');
    expect(headings[0]?.level).toBe(2);
  });

  it('PATCH /cli/notes/:noteId surgical (non-replace) update with contentFormat json populates headings_json', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('Just a plain paragraph');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildPatchMockContext(doc);
    setCLIServerContext(ctx);

    const jsonDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Surgical JSON Heading' }],
        },
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content: JSON.stringify(jsonDoc), contentFormat: 'json' }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('Surgical JSON Heading');
  });

  it('PATCH /cli/notes/:noteId appendContent with contentFormat json populates headings_json', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('# First\n\nBody one');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildPatchMockContext(doc);
    setCLIServerContext(ctx);

    const jsonDoc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 1 },
          content: [{ type: 'text', text: 'Appended JSON Heading' }],
        },
      ],
    };

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ appendContent: JSON.stringify(jsonDoc), contentFormat: 'json' }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(2);
    expect(headings[0]?.text).toBe('First');
    expect(headings[1]?.text).toBe('Appended JSON Heading');
  });
});
