/**
 * @jest-environment node
 *
 * gh#130 Phase 5: CLI / main-process scan-on-write.
 *
 * Verifies that markdown content written via the CLI server — note create,
 * task create, and comment create — is scanned for bare ticket-slug
 * references (e.g. "TEST-abc") and that unique matches are converted to
 * `[[T:id|title]]` syntax before being persisted. Ambiguous and not-found
 * candidates must be left untouched.
 */

// Mock electron before any imports
jest.mock('electron', () => ({
  dialog: { showMessageBox: jest.fn() },
  app: { getVersion: () => '0.3.0' },
}));

jest.mock('@notecove/shared', () => ({
  ...jest.requireActual('@notecove/shared'),
  SyncDirectoryStructure: jest.fn().mockImplementation(() => ({
    initializeNote: jest.fn().mockResolvedValue(undefined),
    initializeTask: jest.fn().mockResolvedValue(undefined),
  })),
}));

jest.mock('../../sync-note-indexes.js', () => ({
  syncNoteIndexes: jest.fn().mockResolvedValue(undefined),
}));

import * as Y from 'yjs';
import { createCLIServer, setCLIServerContext } from '../cli-server';
import { extractTextFromFragment } from '@notecove/shared';
import type { HandlerContext } from '../../ipc/handlers/types';
import type { FastifyInstance } from 'fastify';
import { testSocketPath } from './test-socket-path';

const AUTH_HEADER = 'Bearer test-secret';
const SD_ID = 'sd-1';
const PROJECT_ID = 'project-1';
const NOTE_ID = 'test-note-autolink-001';
const TASK_ID = '00000000-0000-4000-a000-000000000050';

const project = {
  id: PROJECT_ID,
  sdId: SD_ID,
  slugPrefix: 'TEST',
  name: 'Test Project',
  deleted: false,
  archived: false,
  created: 1000,
  modified: 1000,
};

function makeNote(overrides = {}) {
  return {
    id: NOTE_ID,
    title: 'Test Note',
    sdId: SD_ID,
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

function makeTask(overrides = {}) {
  return {
    id: TASK_ID,
    title: 'Test Task',
    sdId: SD_ID,
    folderId: 'folder-1',
    projectId: PROJECT_ID,
    projectSlugPrefix: 'TEST',
    stateId: 'state-todo',
    priority: 3,
    typeId: null,
    parentTaskId: null,
    position: null,
    listPosition: 'a0',
    folderListPosition: null,
    assigneeId: null,
    deleted: false,
    pinned: false,
    created: 1000,
    modified: 1000,
    contentPreview: '',
    ...overrides,
  };
}

describe('CLI ticket-slug autolink on write', () => {
  let server: FastifyInstance;

  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    const socketPath = testSocketPath(`cli-ticket-autolink-${Date.now()}`);
    server = await createCLIServer({ socketPath });
    await server.ready();
  });

  afterEach(async () => {
    await server.close();
    jest.clearAllMocks();
  });

  describe('POST /cli/notes', () => {
    function buildNoteCreateContext(getTaskBySlug: jest.Mock) {
      const noteRepo = {
        getNote: jest.fn().mockResolvedValue(makeNote()),
        upsertNote: jest.fn().mockResolvedValue(undefined),
      };

      const mockNoteDoc = { initializeNote: jest.fn() };
      const doc = new Y.Doc();

      const database = {
        getAllStorageDirs: jest.fn().mockResolvedValue([{ id: SD_ID, name: 'SD 1' }]),
        getActiveStorageDir: jest.fn().mockResolvedValue({ id: SD_ID, name: 'SD 1' }),
        getStorageDir: jest.fn().mockResolvedValue({ id: SD_ID, name: 'SD 1', path: '/tmp/sd-1' }),
        getFolder: jest.fn().mockResolvedValue(null),
        getNoteRepository: jest.fn().mockReturnValue(noteRepo),
        getTaskRepository: jest.fn().mockReturnValue({ getTaskBySlug }),
        getProjectRepository: jest.fn().mockReturnValue({
          listProjects: jest.fn().mockResolvedValue([project]),
        }),
      };

      const crdtManager = {
        loadNote: jest.fn().mockResolvedValue(undefined),
        getNoteDoc: jest.fn().mockReturnValue(mockNoteDoc),
        getDocument: jest.fn().mockReturnValue(doc),
        unloadNote: jest.fn().mockResolvedValue(undefined),
        waitForPendingUpdates: jest.fn().mockResolvedValue(undefined),
      };

      const ctx = {
        database,
        crdtManager,
        broadcastToAll: jest.fn(),
        storageManager: { readDiskState: jest.fn().mockResolvedValue(new Y.Doc()) },
        logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
        profileId: 'profile-1',
      } as unknown as HandlerContext;

      return { ctx, doc };
    }

    it('converts a candidate with exactly one match to [[T:id|title]] syntax', async () => {
      const getTaskBySlug = jest.fn().mockResolvedValue({
        type: 'exact',
        matches: [{ taskId: 'resolved-task-id', title: 'Fix the bug', slug: 'TEST-abc' }],
      });
      const { ctx, doc } = buildNoteCreateContext(getTaskBySlug);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'please see TEST-abc for details',
          contentFormat: 'markdown',
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(getTaskBySlug).toHaveBeenCalledWith('test', 'abc');

      const text = extractTextFromFragment(doc.getXmlFragment('content'));
      expect(text).toContain('[[T:resolved-task-id|Fix the bug]]');
      expect(text).not.toContain('TEST-abc');
    });

    it('leaves an ambiguous candidate as plain text', async () => {
      const getTaskBySlug = jest.fn().mockResolvedValue({
        type: 'ambiguous',
        matches: [
          { taskId: 'task-1', title: 'One', slug: 'TEST-abc' },
          { taskId: 'task-2', title: 'Two', slug: 'TEST-abcd' },
        ],
      });
      const { ctx, doc } = buildNoteCreateContext(getTaskBySlug);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'please see TEST-abc for details',
          contentFormat: 'markdown',
        }),
      });

      expect(res.statusCode).toBe(200);
      const text = extractTextFromFragment(doc.getXmlFragment('content'));
      expect(text).toContain('TEST-abc');
      expect(text).not.toContain('[[T:');
    });

    it('leaves a not-found candidate as plain text', async () => {
      const getTaskBySlug = jest.fn().mockResolvedValue({ type: 'not_found', matches: [] });
      const { ctx, doc } = buildNoteCreateContext(getTaskBySlug);
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/notes',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'please see TEST-abc for details',
          contentFormat: 'markdown',
        }),
      });

      expect(res.statusCode).toBe(200);
      const text = extractTextFromFragment(doc.getXmlFragment('content'));
      expect(text).toContain('TEST-abc');
      expect(text).not.toContain('[[T:');
    });
  });

  describe('POST /cli/tasks', () => {
    it('converts a candidate with exactly one match to [[T:id|title]] syntax', async () => {
      const task = makeTask();
      const taskRepo = {
        getTask: jest.fn().mockResolvedValue(task),
        prepareTaskCreation: jest.fn().mockResolvedValue({
          ...task,
          contentText: '',
          contentPreview: '',
        }),
        insertPreparedTask: jest.fn().mockResolvedValue(task),
        getTaskBySlug: jest.fn().mockResolvedValue({
          type: 'exact',
          matches: [{ taskId: 'resolved-task-id', title: 'Fix the bug', slug: 'TEST-abc' }],
        }),
      };

      const projectRepo = {
        getProject: jest.fn().mockResolvedValue(project),
        getProjects: jest.fn().mockResolvedValue([project]),
        listProjects: jest.fn().mockResolvedValue([project]),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        getTaskIdsForProject: jest.fn().mockResolvedValue([]),
        getActiveTaskIdsForProject: jest.fn().mockResolvedValue([]),
      };

      const database = {
        getTaskRepository: jest.fn().mockReturnValue(taskRepo),
        getProjectRepository: jest.fn().mockReturnValue(projectRepo),
        getAdapter: jest.fn().mockReturnValue({ exec: jest.fn().mockResolvedValue(undefined) }),
        getStorageDir: jest.fn().mockResolvedValue({ id: SD_ID, name: 'SD 1', path: '/tmp/sd-1' }),
      };

      const noteDoc = { initializeNote: jest.fn() };
      const doc = new Y.Doc();
      const crdtManager = {
        loadNote: jest.fn().mockResolvedValue(undefined),
        getNoteDoc: jest.fn().mockReturnValue(noteDoc),
        getDocument: jest.fn().mockReturnValue(doc),
        unloadNote: jest.fn().mockResolvedValue(undefined),
      };

      const ctx = {
        database,
        crdtManager,
        broadcastToAll: jest.fn(),
        logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
        profileId: 'profile-1',
      } as unknown as HandlerContext;
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: '/cli/tasks',
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'New task',
          projectSlugPrefix: 'TEST',
          content: 'please see TEST-abc for details',
          contentFormat: 'markdown',
        }),
      });

      expect(res.statusCode).toBe(200);
      expect(taskRepo.getTaskBySlug).toHaveBeenCalledWith('test', 'abc');

      const savedPrepared = (taskRepo.insertPreparedTask as jest.Mock).mock.calls[0][0];
      expect(savedPrepared.contentText).toContain('[[T:resolved-task-id|Fix the bug]]');
      expect(savedPrepared.contentText).not.toContain('TEST-abc');
    });
  });

  describe('POST /cli/notes/:noteId/comments', () => {
    it('converts a candidate with exactly one match to [[T:id|title]] syntax', async () => {
      let capturedThread: Record<string, unknown> = {
        id: 'thread-1',
        noteId: NOTE_ID,
        anchorStart: new Uint8Array(0),
        anchorEnd: new Uint8Array(0),
        originalText: '',
        authorId: 'profile-1',
        authorName: 'author',
        authorHandle: 'author',
        content: '',
        created: 1000,
        modified: 1000,
        resolved: false,
        resolvedBy: null,
        resolvedAt: null,
      };

      const noteDoc = {
        addCommentThread: jest.fn().mockImplementation((data: Record<string, unknown>) => {
          capturedThread = { ...capturedThread, ...data, id: 'thread-1' };
          return 'thread-1';
        }),
        getCommentThread: jest.fn().mockImplementation(() => capturedThread),
        content: {},
        doc: {},
      };

      const noteRepo = { getNote: jest.fn().mockResolvedValue(makeNote()) };
      const taskRepo = {
        getTask: jest.fn().mockResolvedValue(null),
        getTaskBySlug: jest.fn().mockResolvedValue({
          type: 'exact',
          matches: [{ taskId: 'resolved-task-id', title: 'Fix the bug', slug: 'TEST-abc' }],
        }),
      };

      const database = {
        getNoteRepository: jest.fn().mockReturnValue(noteRepo),
        getTaskRepository: jest.fn().mockReturnValue(taskRepo),
        getProjectRepository: jest.fn().mockReturnValue({
          listProjects: jest.fn().mockResolvedValue([project]),
        }),
        getState: jest.fn().mockImplementation((key: string) => {
          if (key === 'username') return Promise.resolve('DB User');
          if (key === 'user_handle') return Promise.resolve('dbuser');
          return Promise.resolve(null);
        }),
        upsertCommentThread: jest.fn().mockResolvedValue(undefined),
      };

      const crdtManager = {
        loadNote: jest.fn().mockResolvedValue(undefined),
        getNoteDoc: jest.fn().mockReturnValue(noteDoc),
        unloadNote: jest.fn().mockResolvedValue(undefined),
      };

      const ctx = {
        database,
        crdtManager,
        broadcastToAll: jest.fn(),
        logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
        profileId: 'profile-1',
      } as unknown as HandlerContext;
      setCLIServerContext(ctx);

      const res = await server.inject({
        method: 'POST',
        url: `/cli/notes/${NOTE_ID}/comments`,
        headers: { authorization: AUTH_HEADER, 'content-type': 'application/json' },
        payload: { content: 'please see TEST-abc for details' },
      });

      expect(res.statusCode).toBe(200);
      expect(taskRepo.getTaskBySlug).toHaveBeenCalledWith('test', 'abc');

      const saved = (database.upsertCommentThread as jest.Mock).mock.calls[0][0];
      expect(saved.contentJson).toContain('[[T:resolved-task-id|Fix the bug]]');
      expect(saved.contentJson).not.toContain('TEST-abc');
    });
  });
});
