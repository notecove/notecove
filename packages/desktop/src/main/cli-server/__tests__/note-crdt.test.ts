/**
 * @jest-environment node
 *
 * Tests verifying CLI note mutation endpoints correctly handle content operations.
 *
 * Covers:
 * - appendContent with markdown format (bug: was inserting raw markdown string)
 * - appendContent with text format
 * - diffContent (unified diff application)
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import {
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
  extractTextFromFragment,
  prosemirrorToMarkdown,
  xmlFragmentToJson,
} from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'test-note-abc123';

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

function buildMockContext(doc: Y.Doc) {
  const noteRepo = {
    getNote: jest.fn().mockResolvedValue(makeNote()),
    upsertNote: jest.fn().mockResolvedValue(undefined),
  };

  const taskRepo = {
    getTask: jest.fn().mockResolvedValue(null), // not a task
  };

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

  const broadcastToAll = jest.fn();

  const ctx = {
    database,
    crdtManager,
    broadcastToAll,
    logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
    profileId: 'profile-1',
  } as unknown as HandlerContext;

  return { ctx, noteRepo, crdtManager };
}

describe('CLI note CRDT — appendContent', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = `/tmp/test-note-crdt-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('appends plain text as a paragraph (text format)', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ appendContent: 'Hello world', contentFormat: 'text' }),
    });

    expect(res.statusCode).toBe(200);
    const text = extractTextFromFragment(fragment);
    expect(text).toContain('Hello world');
  });

  it('appends markdown content as parsed structure (not raw markdown string)', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');

    // Seed the doc with some initial content
    const initDoc = markdownToProsemirror('Initial paragraph');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        appendContent: '## My Heading\n\nSome paragraph',
        contentFormat: 'markdown',
      }),
    });

    expect(res.statusCode).toBe(200);

    const text = extractTextFromFragment(fragment);
    // Should contain the heading text without markdown syntax
    expect(text).toContain('My Heading');
    expect(text).toContain('Some paragraph');
    // Should NOT contain raw markdown syntax characters like ## prefix
    expect(text).not.toContain('## My Heading');
    // Initial content should still be present
    expect(text).toContain('Initial paragraph');

    // The fragment should have a heading element, not a paragraph with raw markdown
    let hasHeadingElement = false;
    for (let i = 0; i < fragment.length; i++) {
      const child = fragment.get(i);
      if (child instanceof Y.XmlElement && child.nodeName === 'heading') {
        hasHeadingElement = true;
        break;
      }
    }
    expect(hasHeadingElement).toBe(true);
  });

  it('appends bold markdown as formatted text, not raw asterisks', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ appendContent: '**bold text**', contentFormat: 'markdown' }),
    });

    expect(res.statusCode).toBe(200);

    const text = extractTextFromFragment(fragment);
    expect(text).toContain('bold text');
    // Should NOT have raw asterisks
    expect(text).not.toContain('**bold text**');
  });
});

describe('CLI note CRDT — diffContent', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = `/tmp/test-note-diff-${Date.now()}.sock`;
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  it('applies a unified diff to note content', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');

    // Seed with initial content
    const initDoc = markdownToProsemirror('line one\nold line\nlast line');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    // Capture the current markdown to build a valid diff against it
    const currentMarkdown = prosemirrorToMarkdown(xmlFragmentToJson(fragment));

    // Build a diff that replaces "old line" with "new line"
    const diffText =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,3 +1,3 @@',
        ' line one',
        '-old line',
        '+new line',
        ' last line',
      ].join('\n') + '\n';

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ diffContent: diffText }),
    });

    expect(res.statusCode).toBe(200);

    const text = extractTextFromFragment(fragment);
    expect(text).toContain('new line');
    expect(text).toContain('line one');
    expect(text).toContain('last line');
    expect(text).not.toContain('old line');

    // Suppress unused variable warning
    void currentMarkdown;
  });

  it('returns 400 when diff does not apply cleanly', async () => {
    const doc = new Y.Doc();
    const fragment = doc.getXmlFragment('content');
    const initDoc = markdownToProsemirror('some content');
    prosemirrorJsonToYXmlFragment(initDoc, fragment);

    const badDiff =
      [
        '--- a/note',
        '+++ b/note',
        '@@ -1,1 +1,1 @@',
        '-this line does not exist in the note',
        '+replacement',
      ].join('\n') + '\n';

    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ diffContent: badDiff }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toContain('diff');
  });

  it('returns 400 when both diffContent and content are provided', async () => {
    const doc = new Y.Doc();
    const { ctx } = buildMockContext(doc);
    setCLIServerContext(ctx);

    const res = await server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({
        diffContent: '--- a\n+++ b\n',
        content: 'new content',
      }),
    });

    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toContain('mutually exclusive');
  });
});
