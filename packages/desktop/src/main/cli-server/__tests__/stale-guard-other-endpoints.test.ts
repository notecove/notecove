/**
 * @jest-environment node
 *
 * Stale-state guard for the other CLI endpoints that rewrite an item's content
 * from the live doc (issue #12): task content update and note history restore.
 * Same contract as note PATCH: refuse with 409 and change nothing when the live
 * doc is missing updates that are already in the log files.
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
  createSnapshotFile,
  writeLogRecord,
  LOG_HEADER_SIZE,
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
const NOTE_ID = 'stale-guard-note-other-abc';
const TASK_ID = 'stale-guard-task-other-abc';

describe('stale live doc guard on other content-rewriting endpoints', () => {
  let server: FastifyInstance;
  let sdPath: string;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    sdPath = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-stale-guard2-'));
    server = await createCLIServer({ socketPath: testSocketPath(`stale-guard2-${Date.now()}`) });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    fs.rmSync(sdPath, { recursive: true, force: true });
    jest.clearAllMocks();
  });

  function writeLog(base: 'notes' | 'tasks', id: string, updates: Uint8Array[]): void {
    const logsDir = path.join(sdPath, getShardedPath(base, id).replace(/\/$/, ''), 'logs');
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(
      path.join(logsDir, 'profile-1.inst-1.1000.crdtlog'),
      createLogFile(updates.map((data, i) => ({ timestamp: 1000 + i, sequence: i + 1, data })))
    );
  }

  /** A "current" doc (what disk holds), its updates, and a stale copy lacking the last one. */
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
    updates.slice(0, -1).forEach((u) => Y.applyUpdate(stale, u));
    return { current, stale, updates };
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
    const task = { id: TASK_ID, sdId: 'sd-1', projectId: 'proj-1', title: 'T' };
    const crdtManager = {
      loadNote: jest.fn().mockResolvedValue(liveDoc),
      getNoteDoc: jest.fn().mockReturnValue(null),
      getDocument: jest.fn().mockReturnValue(liveDoc),
      unloadNote: jest.fn().mockResolvedValue(undefined),
    };
    const exec = jest.fn().mockResolvedValue(undefined);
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
        getNoteRepository: jest.fn().mockReturnValue({
          getNote: jest.fn().mockResolvedValue(note),
          upsertNote: jest.fn().mockResolvedValue(undefined),
        }),
        getTaskRepository: jest.fn().mockReturnValue({
          getTask: jest.fn((id: string) => Promise.resolve(id === TASK_ID ? task : null)),
        }),
        getPeerPendingUpdatesRepository: jest
          .fn()
          .mockReturnValue({ getByItem: jest.fn().mockResolvedValue([]) }),
        getAdapter: jest.fn().mockReturnValue({ exec }),
      },
      crdtManager,
      storageManager: realStorageManager(),
      broadcastToAll: jest.fn(),
      logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
      profileId: 'profile-1',
    } as unknown as HandlerContext;
    return { ctx, crdtManager, exec };
  }

  const putTaskContent = (content: string) =>
    server.inject({
      method: 'PUT',
      url: `/cli/tasks/${TASK_ID}/content`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ content, format: 'markdown' }),
    });

  const restoreItem = (id: string, at: number) =>
    server.inject({
      method: 'POST',
      url: `/cli/notes/${id}/history/restore`,
      headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
      body: JSON.stringify({ at }),
    });

  describe('PUT /cli/tasks/:taskId/content', () => {
    it('refuses with 409 when the live doc is missing updates that are on disk', async () => {
      const { stale, updates } = makeDocs();
      writeLog('tasks', TASK_ID, updates);
      const { ctx, crdtManager, exec } = buildContext(stale);
      setCLIServerContext(ctx);

      const res = await putTaskContent('replacement');

      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body)).toMatchObject({
        error: expect.stringMatching(/missing changes that are already on disk/i),
      });
      expect(extractTextFromFragment(stale.getXmlFragment('content'))).not.toContain('replacement');
      expect(exec).not.toHaveBeenCalled();
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(TASK_ID);
    });

    it('edits normally when the live doc is up to date with disk', async () => {
      const { current, updates } = makeDocs();
      writeLog('tasks', TASK_ID, updates);
      const { ctx } = buildContext(current);
      setCLIServerContext(ctx);

      const res = await putTaskContent('replacement');

      expect(res.statusCode).toBe(200);
      expect(extractTextFromFragment(current.getXmlFragment('content'))).toContain('replacement');
    });
  });

  describe('POST /cli/notes/:noteId/history/restore', () => {
    it('refuses with 409 when the live doc is missing updates that are on disk', async () => {
      const { stale, updates } = makeDocs();
      writeLog('notes', NOTE_ID, updates);
      const { ctx, crdtManager } = buildContext(stale);
      setCLIServerContext(ctx);
      const before = extractTextFromFragment(stale.getXmlFragment('content'));

      const res = await restoreItem(NOTE_ID, 1000);

      expect(res.statusCode).toBe(409);
      expect(extractTextFromFragment(stale.getXmlFragment('content'))).toBe(before);
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(NOTE_ID);
    });

    it('refuses with 409 for a task when its live doc is missing updates on disk', async () => {
      const { stale, updates } = makeDocs();
      writeLog('tasks', TASK_ID, updates);
      const { ctx, crdtManager } = buildContext(stale);
      setCLIServerContext(ctx);
      const before = extractTextFromFragment(stale.getXmlFragment('content'));

      const res = await restoreItem(TASK_ID, 1000);

      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body).error).toMatch(/this task is missing changes/i);
      expect(extractTextFromFragment(stale.getXmlFragment('content'))).toBe(before);
      expect(crdtManager.unloadNote).toHaveBeenCalledWith(TASK_ID);
    });
  });

  describe('disk state is read as latest snapshot + logs rolled forward from its clock', () => {
    /** An update that adds one paragraph to the content fragment, from its own client. */
    function paragraphUpdate(text: string): Uint8Array {
      const doc = new Y.Doc();
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText(text)]);
      doc.getXmlFragment('content').insert(0, [p]);
      return Y.encodeStateAsUpdate(doc);
    }

    /**
     * Log: record 1 ("history"), record 2 ("tail"). Snapshot: state "snap" whose clock
     * says record 1 is already covered. A full replay would see history+tail; reading
     * via the snapshot sees snap+tail.
     */
    function writeSnapshotAndLog(): { snap: Uint8Array; tail: Uint8Array } {
      const history = paragraphUpdate('history');
      const tail = paragraphUpdate('tail');
      const snap = paragraphUpdate('snap');
      const base = path.join(sdPath, getShardedPath('tasks', TASK_ID).replace(/\/$/, ''));
      fs.mkdirSync(path.join(base, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(base, 'snapshots'), { recursive: true });
      const logName = 'profile-1.inst-1.1000.crdtlog';
      fs.writeFileSync(
        path.join(base, 'logs', logName),
        createLogFile([
          { timestamp: 1000, sequence: 1, data: history },
          { timestamp: 1001, sequence: 2, data: tail },
        ])
      );
      const afterRecord1 = LOG_HEADER_SIZE + writeLogRecord(1000, 1, history).length;
      fs.writeFileSync(
        path.join(base, 'snapshots', 'inst-1_5000.snapshot'),
        createSnapshotFile(
          [{ instanceId: 'inst-1', sequence: 1, offset: afterRecord1, filename: logName }],
          snap,
          true
        )
      );
      return { snap, tail };
    }

    it('does not treat a live doc matching snapshot + tail as stale', async () => {
      const { snap, tail } = writeSnapshotAndLog();
      const live = new Y.Doc();
      Y.applyUpdate(live, snap);
      Y.applyUpdate(live, tail);
      const { ctx } = buildContext(live);
      setCLIServerContext(ctx);

      const res = await putTaskContent('replacement');

      expect(res.statusCode).toBe(200);
    });

    it('still detects a live doc that is missing records after the snapshot clock', async () => {
      const { snap } = writeSnapshotAndLog();
      const live = new Y.Doc();
      Y.applyUpdate(live, snap); // lacks the tail record
      const { ctx } = buildContext(live);
      setCLIServerContext(ctx);

      const res = await putTaskContent('replacement');

      expect(res.statusCode).toBe(409);
    });
  });
});
