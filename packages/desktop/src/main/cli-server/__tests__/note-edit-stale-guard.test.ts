/**
 * @jest-environment node
 *
 * Stale-state guard for CLI note edits (issue #12).
 *
 * A CLI edit is a read-modify-write: it computes the new content from the live
 * doc and writes the result back. If the live doc is missing updates that are
 * already in the note's log files, the edit would silently overwrite current
 * content with stale content. The server must refuse instead.
 */

jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { NodeFileSystemAdapter } from '../../storage/node-fs-adapter';
import {
  createLogFile,
  getShardedPath,
  markdownToProsemirror,
  prosemirrorJsonToYXmlFragment,
  extractTextFromFragment,
  AppendLogManager,
  type AppendLogManagerDb,
} from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const NOTE_ID = 'stale-guard-note-abc123';

describe('PATCH /cli/notes/:noteId — stale live doc guard', () => {
  let server: FastifyInstance;
  let sdPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    sdPath = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-stale-guard-'));
    server = await createCLIServer({ socketPath: testSocketPath(`stale-guard-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(sdPath, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  /** Writes `updates` as one log file in the note's logs dir. */
  function writeLog(updates: Uint8Array[]): void {
    const logsDir = path.join(sdPath, getShardedPath('notes', NOTE_ID).replace(/\/$/, ''), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(
      path.join(logsDir, 'profile-1.inst-1.1000.crdtlog'),
      createLogFile(updates.map((data, i) => ({ timestamp: 1000 + i, sequence: i + 1, data })))
    );
  }

  function buildContext(liveDoc: Y.Doc) {
    const note = {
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
    const noteRepo = {
      getNote: jest.fn().mockResolvedValue(note),
      upsertNote: jest.fn().mockResolvedValue(undefined),
    };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(liveDoc),
      getNoteDoc: jest.fn().mockReturnValue(null),
      getDocument: jest.fn().mockReturnValue(liveDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    // Real storage manager over the temp SD: the guard reads disk through it.
    // The DB is never consulted (readDiskState bypasses the cache).
    const realStorageManager = (): AppendLogManager => {
      const manager = new AppendLogManager(
        new NodeFileSystemAdapter(),
        {} as AppendLogManagerDb,
        'profile-1',
        'inst-1'
      );
      manager.registerSD('sd-1', sdPath);
      return manager;
    };
    const ctx = {
      database: {
        getNoteRepository: jest.fn().mockReturnValue(noteRepo),
        getTaskRepository: jest
          .fn()
          .mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
      },
      crdtManager,
      storageManager: realStorageManager(),
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId: 'profile-1',
    } as unknown as HandlerContext;
    return { ctx, noteRepo, crdtManager };
  }

  /** A "current" doc (what disk holds) and the stale copy that lacks its last update. */
  function makeDocs() {
    const current = new Y.Doc();
    const updates: Uint8Array[] = [];
    current.on('update', (u: Uint8Array) => updates.push(u));
    const fragment = current.getXmlFragment('content');
    prosemirrorJsonToYXmlFragment(markdownToProsemirror('line one\nold line'), fragment);
    const paragraph = new Y.XmlElement('paragraph');
    paragraph.insert(0, [new Y.XmlText('added later')]);
    fragment.insert(fragment.length, [paragraph]);

    const stale = new Y.Doc();
    // Everything except the last update
    updates.slice(0, -1).forEach((u) => Y.applyUpdate(stale, u));
    return { current, stale, updates };
  }

  const patch = (body: Record<string, unknown>) =>
    server.inject({
      method: 'PATCH',
      url: `/cli/notes/${NOTE_ID}`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('refuses to edit when the live doc is missing updates that are on disk', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, noteRepo, crdtManager } = buildContext(stale);
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toMatch(/missing changes that are already on disk/i);
    // Nothing was written and the doc was released
    expect(extractTextFromFragment(stale.getXmlFragment('content'))).not.toContain('appended');
    expect(noteRepo.upsertNote).not.toHaveBeenCalled();
    expect(crdtManager.unloadNote).toHaveBeenCalledWith(NOTE_ID);
  });

  it('edits normally when the live doc is up to date with disk', async () => {
    const { current, updates } = makeDocs();
    writeLog(updates);
    const { ctx } = buildContext(current);
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(200);
    expect(extractTextFromFragment(current.getXmlFragment('content'))).toContain('appended');
  });

  it('edits normally when the live doc is ahead of disk (unflushed edits)', async () => {
    const { current, updates } = makeDocs();
    writeLog(updates.slice(0, -1)); // disk lacks the last update the live doc has
    const { ctx } = buildContext(current);
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(200);
  });

  it('edits normally when the note has no log files on disk yet', async () => {
    const { current } = makeDocs();
    const { ctx } = buildContext(current);
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(200);
  });
});
