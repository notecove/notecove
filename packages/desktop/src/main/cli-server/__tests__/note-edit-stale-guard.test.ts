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
    const storageManager = realStorageManager();
    // Tracks the "live" doc across a reloadNote() call, mirroring how the real
    // CrdtManager replaces its tracked Y.Doc in place: merge-and-proceed depends
    // on getDocument() returning the post-merge doc, not the original stale one.
    const currentDoc = liveDoc;
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(liveDoc),
      getNoteDoc: jest.fn().mockReturnValue(null),
      getDocument: jest.fn((): Y.Doc | undefined => currentDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
      reloadNote: jest.fn(async (itemId: string) => {
        const diskDoc = await storageManager.readDiskState('sd-1', itemId, 'note');
        Y.applyUpdate(currentDoc, Y.encodeStateAsUpdate(diskDoc));
        diskDoc.destroy();
      }),
    };
    const ctx = {
      database: {
        getNoteRepository: jest.fn().mockReturnValue(noteRepo),
        getTaskRepository: jest
          .fn()
          .mockReturnValue({ getTask: jest.fn().mockResolvedValue(null) }),
        getProjectRepository: jest.fn().mockReturnValue({
          listProjects: jest.fn().mockResolvedValue([]),
        }),
      },
      crdtManager,
      storageManager,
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

  it('merges disk state into the live doc and proceeds when the live doc is missing updates that are on disk (gh#92)', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, noteRepo, crdtManager } = buildContext(stale);
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(200);
    expect(crdtManager.reloadNote).toHaveBeenCalledWith(NOTE_ID);
    // The merge pulled in the disk-only update ("added later") and the edit
    // proceeded against the now-fresh doc (the new append is also present) —
    // no content is silently lost in either direction.
    const finalText = extractTextFromFragment(stale.getXmlFragment('content'));
    expect(finalText).toContain('added later');
    expect(finalText).toContain('appended');
    expect(noteRepo.upsertNote).toHaveBeenCalled();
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

  it('fails closed (attempts reload, then 409s) when the staleness check itself errors reading disk (gh#92)', async () => {
    const { current } = makeDocs();
    // No log file on disk at all: readDiskState() is forced to throw below
    // regardless, but there's nothing for a successful reload to find either,
    // so once isLiveDocStale() fails closed and reloadNote() hits the same
    // persistent error, the edit must refuse rather than silently proceed
    // against a doc we could never actually verify as fresh.
    const { ctx, crdtManager } = buildContext(current);
    setCLIServerContext(ctx);

    const storageManager = (ctx as unknown as { storageManager: AppendLogManager }).storageManager;
    storageManager.readDiskState = (async (): Promise<Y.Doc> => {
      throw new Error('simulated persistent disk read error');
    }) as typeof storageManager.readDiskState;

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    expect(crdtManager.reloadNote).toHaveBeenCalledWith(NOTE_ID);
  });

  it('refuses the edit (409) when handlerContext disappears between the staleness check and the merge attempt (TOCTOU)', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, crdtManager } = buildContext(stale);
    setCLIServerContext(ctx);

    const storageManager = (ctx as unknown as { storageManager: AppendLogManager }).storageManager;
    const originalReadDiskState = storageManager.readDiskState.bind(storageManager);
    storageManager.readDiskState = (async (
      sdId: string,
      itemId: string,
      itemKind: 'note' | 'task' | 'channel'
    ): Promise<Y.Doc> => {
      const result = await originalReadDiskState(sdId, itemId, itemKind);
      // Simulate the context disappearing mid-flight (e.g. server shutting down)
      // while isLiveDocStale() is awaiting the disk read — before resolveLiveDocForEdit
      // re-checks handlerContext to attempt the merge.
      setCLIServerContext(null as unknown as HandlerContext);
      return result;
    }) as typeof storageManager.readDiskState;

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    expect(crdtManager.reloadNote).not.toHaveBeenCalled();
  });

  it('refuses the edit (409) when reloadNote() throws while merging disk state', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, crdtManager } = buildContext(stale);
    crdtManager.reloadNote.mockRejectedValue(new Error('simulated reload failure'));
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    const body = JSON.parse(res.body) as { error: string };
    expect(body.error).toContain('merging the current disk state into it failed');
  });

  it('logs a transient-error warning (not a corruption error) when reloadNote() fails with a known-transient message (gh#92)', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, crdtManager } = buildContext(stale);
    crdtManager.reloadNote.mockRejectedValue(new Error('ENOENT: ./note.crdtlog'));
    setCLIServerContext(ctx);
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    const errorSpy = jest.spyOn(console, 'error').mockImplementation();

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('transient'), expect.anything());
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('logs a corruption-flagged error (not a mere warning) when reloadNote() fails with a non-transient message (gh#92)', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, crdtManager } = buildContext(stale);
    crdtManager.reloadNote.mockRejectedValue(new Error('invalid utf-8 in log record'));
    setCLIServerContext(ctx);
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    const errorSpy = jest.spyOn(console, 'error').mockImplementation();

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining('crdt-health'),
      expect.anything()
    );
    warnSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('refuses the edit (409) when getDocument() returns nothing after a successful merge', async () => {
    const { stale, updates } = makeDocs();
    writeLog(updates);
    const { ctx, crdtManager } = buildContext(stale);
    // getDocument() is called twice: once up front to fetch the doc to edit (must
    // succeed so resolveLiveDocForEdit runs), and again after reloadNote() to fetch
    // the merged doc — simulate the note being unloaded concurrently in between, so
    // the manager has nothing to hand back for the edit to proceed against.
    let getDocumentCallCount = 0;
    crdtManager.getDocument.mockImplementation(() => {
      getDocumentCallCount += 1;
      return getDocumentCallCount === 1 ? stale : undefined;
    });
    setCLIServerContext(ctx);

    const res = await patch({ appendContent: 'appended' });

    expect(res.statusCode).toBe(409);
    expect(crdtManager.reloadNote).toHaveBeenCalledWith(NOTE_ID);
  });
});
