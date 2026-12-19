/**
 * Regression tests for GH#122 (CRDT remote-sync origin): when a remotely-synced
 * task carries new comment threads, `reloadItem('task', ...)` must broadcast a
 * fresh `task:updated` after `syncCommentThreadsToDb` runs, so the Kanban/Task
 * List comment-count badge live-updates on receiving instances. See
 * `task-comment-count-notify.ts` (the shared helper, already wired for the
 * local-IPC and CLI-server origins) and `sd-watcher-callbacks.ts`.
 *
 * Covers both branches of `reloadItem('task', ...)`:
 * - new task imported from another instance (sd-watcher-callbacks.ts ~line 716)
 * - existing task updated from another instance (~line 837)
 *
 * The note-sync path (`reloadNoteImpl`, used for itemType 'note') is NOT covered
 * here: it only ever operates on ids that resolve via `database.getNote()`, which
 * returns null for a task id — so it structurally can never affect a task's
 * comment count (same reasoning as the CLI server's note-scoped endpoint, see
 * `task-comment-count-live-update.test.ts` under `cli-server/__tests__`).
 */

import * as Y from 'yjs';
import { createActivitySyncCallbacks } from '../sd-watcher-callbacks';
import type { ActivityCallbackContext } from '../sd-watcher-callbacks';
import { safeBroadcast } from '../safe-broadcast';

jest.mock('../storage/sd-file-system', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  getSdFileSystem: () => require('./helpers/sd-fs-over-fs').sdFsOverFs(),
}));

jest.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: jest.fn().mockReturnValue([]),
  },
}));

jest.mock('../sync-note-indexes', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(false),
}));

jest.mock('fs/promises', () => ({
  rm: jest.fn().mockResolvedValue(undefined),
  readFile: jest.fn().mockResolvedValue(''),
}));

jest.mock('../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

const BASE_METADATA = {
  isTask: true,
  projectId: 'project-1',
  title: 'Comment Count Sync Task',
  sdId: 'test-sd',
  folderId: null,
  created: 1000,
  modified: 2000,
  deleted: false,
  pinned: false,
  stateId: null,
  priority: null,
  typeId: null,
  color: null,
  parentTaskId: null,
  listPosition: null,
  boardPositions: null,
  assigneeId: null,
};

function makeCommentThread(overrides: Record<string, unknown> = {}) {
  return {
    id: 'thread-sync-1',
    noteId: 'placeholder',
    anchorStart: new Uint8Array(0),
    anchorEnd: new Uint8Array(0),
    originalText: '',
    authorId: 'other-user',
    authorName: 'Other User',
    authorHandle: '@other',
    content: 'synced comment',
    created: 1000,
    modified: 1000,
    resolved: false,
    ...overrides,
  };
}

function createMockNoteDoc(metadata: Record<string, unknown>, threads: unknown[] = []) {
  return {
    getMetadata: jest.fn().mockReturnValue(metadata),
    hasMetadata: jest.fn().mockReturnValue(true),
    getRelationships: jest.fn().mockReturnValue({ blockers: [], discoveredFrom: [] }),
    getCommentThreads: jest.fn().mockReturnValue(threads),
  };
}

function createMockYDoc(contentLength = 0) {
  const mockXmlFragment = {
    length: contentLength,
    forEach: jest.fn(),
    toArray: jest.fn().mockReturnValue([]),
    get: jest.fn().mockReturnValue(null),
    toString: jest.fn().mockReturnValue(''),
  };
  return {
    getXmlFragment: jest.fn().mockReturnValue(mockXmlFragment),
    getText: jest.fn().mockReturnValue({ toJSON: () => '' }),
  };
}

function createMockContext(taskId: string) {
  const taskRepo = {
    getTask: jest.fn(),
    upsertTaskFromSync: jest.fn().mockResolvedValue({ id: taskId, commentCount: 0 }),
    syncRelationshipsFromCRDT: jest.fn().mockResolvedValue(undefined),
  };
  const crdtManager = {
    loadNote: jest.fn().mockResolvedValue(undefined),
    unloadNote: jest.fn().mockResolvedValue(undefined),
    getNoteDoc: jest.fn(),
    getDocument: jest.fn(),
    getLoadedNotes: jest.fn().mockReturnValue([]),
    syncFromOtherInstances: jest.fn().mockResolvedValue(undefined),
    checkCRDTLogExists: jest.fn().mockResolvedValue(false),
  };
  const database = {
    getNote: jest.fn().mockResolvedValue(null),
    upsertNote: jest.fn().mockResolvedValue(undefined),
    getLinksToNote: jest.fn().mockResolvedValue([]),
    getNotes: jest.fn().mockResolvedValue([]),
    getTaskRepository: jest.fn().mockReturnValue(taskRepo),
    upsertCommentThread: jest.fn().mockResolvedValue(undefined),
    getNotificationRuleRepository: jest
      .fn()
      .mockReturnValue({ listByProject: jest.fn().mockResolvedValue([]) }),
  };

  const context: ActivityCallbackContext = {
    sdId: 'test-sd',
    sdPath: '/test/sd/path',
    crdtManager: crdtManager as any,
    database: database as any,
  };

  return { context, crdtManager, database, taskRepo };
}

describe('sd-watcher-callbacks comment-count live update (GH#122)', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('reloadItem - new task imported from another instance', () => {
    it('broadcasts task:updated with the fresh commentCount after syncing comment threads', async () => {
      const taskId = 'test-task-new-with-comments';
      const sdId = 'test-sd';
      const { context, crdtManager, taskRepo } = createMockContext(taskId);

      // Task doesn't exist locally yet (import path).
      taskRepo.getTask.mockResolvedValueOnce(null);
      // After syncCommentThreadsToDb runs, the helper re-fetches — return the fresh count.
      taskRepo.getTask.mockResolvedValue({ id: taskId, commentCount: 1 });

      const thread = makeCommentThread({ noteId: taskId });
      const mockNoteDoc = createMockNoteDoc(BASE_METADATA, [thread]);
      const mockYDoc = createMockYDoc(0);
      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(mockYDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      expect(taskRepo.getTask).toHaveBeenCalledTimes(2);
      expect(safeBroadcast).toHaveBeenCalledWith('task:updated', {
        task: expect.objectContaining({ id: taskId, commentCount: 1 }),
      });
    });
  });

  describe('reloadItem - existing task updated from another instance', () => {
    it('broadcasts task:updated with the fresh commentCount after syncing comment threads', async () => {
      const taskId = 'test-task-existing-with-comments';
      const sdId = 'test-sd';
      const { context, crdtManager, taskRepo } = createMockContext(taskId);

      const existingTask = {
        id: taskId,
        sdId,
        projectId: 'project-1',
        title: 'Comment Count Sync Task',
        folderId: null,
        created: 1000,
        modified: 2000,
        deleted: false,
        pinned: false,
        stateId: null,
        priority: null,
        typeId: null,
        parentTaskId: null,
        listPosition: null,
        assigneeId: null,
        commentCount: 0,
      };
      // Existing-task lookup, then the post-sync re-fetch by the notify helper.
      taskRepo.getTask.mockResolvedValueOnce(existingTask);
      taskRepo.getTask.mockResolvedValue({ ...existingTask, commentCount: 1 });

      const thread = makeCommentThread({ noteId: taskId });
      const mockNoteDoc = createMockNoteDoc(BASE_METADATA, [thread]);
      const realDoc = new Y.Doc();
      crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);
      crdtManager.getDocument.mockReturnValue(realDoc);

      const callbacks = createActivitySyncCallbacks(context);
      await callbacks.reloadItem!('task', taskId, sdId);

      expect(taskRepo.getTask).toHaveBeenCalledTimes(2);
      expect(safeBroadcast).toHaveBeenCalledWith('task:updated', {
        task: expect.objectContaining({ id: taskId, commentCount: 1 }),
      });
    });
  });
});
