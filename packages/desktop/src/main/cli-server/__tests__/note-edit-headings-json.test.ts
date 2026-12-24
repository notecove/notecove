/**
 * @jest-environment node
 *
 * Tests for headings_json population on PATCH /cli/notes/:noteId.
 *
 * Covers all three content edit modes (replace, append, diff) since they all
 * converge on the same contentFragment before the headings_json cache is
 * recomputed, plus idempotence: editing a note must preserve the existing
 * heading ids already assigned to unchanged headings rather than regenerating
 * them on every PATCH.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

// Mock SyncDirectoryStructure to avoid real filesystem operations in tests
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
import type { HeadingInfo } from '@notecove/shared';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-headings-edit-abc';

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

function buildMockContext(doc: Y.Doc, initialNote = makeNote()) {
  let currentNote = { ...initialNote };

  const noteRepo = {
    getNote: jest.fn().mockImplementation(() => Promise.resolve({ ...currentNote })),
    upsertNote: jest.fn().mockImplementation((note: Record<string, unknown>) => {
      currentNote = { ...currentNote, ...note };
      return Promise.resolve();
    }),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null), // not a task
  };

  const database = {
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    getProjectRepository: jest.fn().mockReturnValue({
      listProjects: jest.fn().mockResolvedValue([]),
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

  return { ctx, getCurrentNote: () => currentNote };
}

describe('PATCH /cli/notes/:noteId — headings_json population', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-edit-headings-${Date.now()}-${Math.random()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('populates headings_json on a full content replace', async () => {
    const doc = new Y.Doc();
    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '# Replaced Heading\n\nNew body',
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('Replaced Heading');
    expect(headings[0]?.id).toMatch(/^h_[A-Za-z0-9_-]{8}$/);
  });

  it('populates headings_json on a surgical (non-replace) content update', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('Just a plain paragraph');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '# Surgical Heading\n\nUpdated body',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('Surgical Heading');
  });

  it('updates headings_json when appendContent adds a new heading', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('# First\n\nBody one');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        appendContent: '# Second\n\nBody two',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(2);
    expect(headings[0]?.text).toBe('First');
    expect(headings[1]?.text).toBe('Second');
  });

  it('updates headings_json when diffContent adds a heading', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('line one\nold line\nlast line');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const diffText =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,3 +1,3 @@',
        ' line one',
        '-old line',
        '+# New Heading',
        ' last line',
      ].join('\n') + '\n';

    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ diffContent: diffText }),
    });

    expect(res.statusCode).toBe(200);
    const headings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(headings).toHaveLength(1);
    expect(headings[0]?.text).toBe('New Heading');
  });

  it('clears headings_json back to null when all headings are removed', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('# Going away');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        content: 'No headings anymore',
        contentFormat: 'markdown',
        replace: true,
      }),
    });

    expect(res.statusCode).toBe(200);
    expect(getCurrentNote().headingsJson).toBeNull();
  });
});

describe('PATCH /cli/notes/:noteId — heading id idempotence', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`note-edit-headings-idem-${Date.now()}-${Math.random()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('preserves an existing heading id across an unrelated append', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('# Stable Heading\n\nOriginal body');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx, getCurrentNote } = buildMockContext(doc);
    setCLIServerContext(ctx);

    // First PATCH: populate headings_json for the first time.
    const first = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ pinned: true }), // no content change, just to trigger a round-trip
    });
    expect(first.statusCode).toBe(200);

    // Trigger initial headings_json population via a no-op-ish content touch.
    const populate = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ appendContent: '', contentFormat: 'markdown' }),
    });
    expect(populate.statusCode).toBe(200);
    const firstHeadings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(firstHeadings).toHaveLength(1);
    const originalId = firstHeadings[0]?.id;
    expect(originalId).toMatch(/^h_[A-Za-z0-9_-]{8}$/);

    // Second PATCH: append a new, unrelated heading. The original heading's id
    // must be unchanged — it's already persisted on the CRDT node's attrs.
    const second = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        appendContent: '# New Heading\n\nNew body',
        contentFormat: 'markdown',
      }),
    });
    expect(second.statusCode).toBe(200);

    const secondHeadings = JSON.parse(getCurrentNote().headingsJson as string) as HeadingInfo[];
    expect(secondHeadings).toHaveLength(2);
    expect(secondHeadings[0]?.id).toBe(originalId);
    expect(secondHeadings[0]?.text).toBe('Stable Heading');
    expect(secondHeadings[1]?.text).toBe('New Heading');
  });
});
