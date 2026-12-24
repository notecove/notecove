/**
 * Note Query Handlers Tests
 *
 * Tests for note query operations (getMetadata, list, search, counts, getInfo, etc.)
 *
 * NOTE: Simplified test file. More comprehensive tests in original handlers.test.ts
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  type AllMocks,
} from './test-utils';

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('../../../storage/sd-file-system', () => ({
  getSdFileSystem: () => require('../../../__tests__/helpers/sd-fs-over-fs').sdFsOverFs(),
  getSdKeyRegistry: () => ({ resolve: () => null }),
}));

jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: { getAllWindows: jest.fn(() => []) },
  app: {
    getPath: jest.fn((name: string) => (name === 'userData' ? '/mock/user/data' : `/mock/${name}`)),
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
jest.mock('uuid', () => ({
  v4: jest.fn((): string => {
    const { nextUuid } = require('./test-utils');
    return nextUuid();
  }),
}));
/* eslint-enable @typescript-eslint/no-require-imports */
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  stat: jest.fn().mockResolvedValue({ size: 0 }),
}));
jest.mock('../../../storage/node-fs-adapter', () => {
  const path = jest.requireActual('path');
  const fileStore = new Map();
  return {
    NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
      exists: jest.fn().mockImplementation(async (p: string) => fileStore.has(p)),
      mkdir: jest.fn().mockResolvedValue(undefined),
      readFile: jest.fn(),
      writeFile: jest.fn(),
      appendFile: jest.fn().mockResolvedValue(undefined),
      deleteFile: jest.fn(),
      listFiles: jest.fn().mockResolvedValue([]),
      joinPath: (...s: string[]) => path.join(...s),
      dirname: (p: string) => path.dirname(p),
      basename: (p: string) => path.basename(p),
    })),
    __clearFileStore: () => {
      fileStore.clear();
    },
  };
});

import { IPCHandlers } from '../../handlers';
import * as Y from 'yjs';
import * as fs from 'fs/promises';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('Note Query Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let semanticSearchService: {
    searchSemantic: jest.Mock;
    findSimilarNotes: jest.Mock;
  };

  beforeEach(async () => {
    resetUuidCounter();
    mocks = createAllMocks();
    semanticSearchService = {
      searchSemantic: jest.fn().mockResolvedValue([]),
      findSimilarNotes: jest.fn().mockResolvedValue([]),
    };
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks, { semanticSearchService }));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('note:list', () => {
    it('should list notes in a folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-123';
      const notes = [{ id: 'note-1', title: 'Note 1' }];
      mocks.database.getNotesByFolder.mockResolvedValue(notes);
      const result = await invokeHandler('note:list', mockEvent, sdId, folderId);
      expect(result).toEqual(notes);
    });
  });

  describe('note:search', () => {
    it('should search notes', async () => {
      const mockEvent = {} as any;
      const query = 'test';
      const results = [
        { noteId: 'note-1', title: 'Test Note', snippet: 'test content', rank: 0.5 },
      ];
      mocks.database.searchNotes.mockResolvedValue(results);
      const result = await invokeHandler('note:search', mockEvent, query);
      expect(result).toEqual(results);
    });
  });

  describe('note:searchUnified', () => {
    it('must not invoke semantic search even when SemanticSearchEnabled flag is "true"', async () => {
      const mockEvent = {} as any;
      const query = 'hello';
      const ftsResults = [
        {
          type: 'note' as const,
          noteId: 'note-1',
          title: 'Hello World',
          snippet: 'hello',
          rank: 0.5,
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          sdId: 'sd-1',
        },
      ];
      (mocks.database as unknown as { searchUnified: jest.Mock }).searchUnified = jest
        .fn()
        .mockResolvedValue(ftsResults);
      mocks.database.getState.mockResolvedValue('true');

      const result = await invokeHandler('note:searchUnified', mockEvent, query, 50);

      expect(result).toEqual(ftsResults);
      expect(semanticSearchService.searchSemantic).not.toHaveBeenCalled();
    });

    it('returns FTS results when flag is unset (regression guard on default behavior)', async () => {
      const mockEvent = {} as any;
      const ftsResults = [
        {
          type: 'note' as const,
          noteId: 'note-2',
          title: 'Unset flag',
          snippet: 'x',
          rank: 0.1,
          folderId: null,
          created: Date.now(),
          modified: Date.now(),
          sdId: 'sd-1',
        },
      ];
      (mocks.database as unknown as { searchUnified: jest.Mock }).searchUnified = jest
        .fn()
        .mockResolvedValue(ftsResults);
      mocks.database.getState.mockResolvedValue(undefined);

      const result = await invokeHandler('note:searchUnified', mockEvent, 'anything', 50);

      expect(result).toEqual(ftsResults);
      expect(semanticSearchService.searchSemantic).not.toHaveBeenCalled();
    });
  });

  describe('note:getMetadata', () => {
    it('should return all metadata fields from the database without loading CRDT', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const created = Date.now() - 1000;
      const modified = Date.now();
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: true,
        contentPreview: '',
        contentText: '',
        created,
        modified,
      };
      mocks.database.getNote.mockResolvedValue(mockNote);

      const result = await invokeHandler<{
        createdAt: number;
        modifiedAt: number;
        noteId: string;
        sdId: string;
        title: string;
        folderId: string;
        deleted: boolean;
        pinned: boolean;
      }>('note:getMetadata', mockEvent, noteId);

      expect(result).toEqual({
        noteId,
        sdId: 'test-sd',
        title: 'Test Note',
        folderId: '',
        createdAt: created,
        modifiedAt: modified,
        deleted: false,
        pinned: true,
      });

      // ADR data-flow compliance: must NOT load CRDT for a metadata query
      expect(mocks.crdtManager.getNoteDoc).not.toHaveBeenCalled();
      expect(mocks.crdtManager.loadNote).not.toHaveBeenCalled();
    });

    it('should use database sdId, not attempt to read from CRDT', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-456';
      const mockNote = {
        id: noteId,
        title: 'Another Note',
        sdId: 'db-sd-id',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      mocks.database.getNote.mockResolvedValue(mockNote);

      const result = await invokeHandler<{ sdId: string }>('note:getMetadata', mockEvent, noteId);

      expect(result.sdId).toBe('db-sd-id');
      expect(mocks.crdtManager.getNoteDoc).not.toHaveBeenCalled();
      expect(mocks.crdtManager.loadNote).not.toHaveBeenCalled();
    });
  });

  describe('note:getCountForFolder', () => {
    it('should return note count for folder', async () => {
      const mockEvent = {} as any;
      const folderId = 'folder-123';
      mocks.database.getNoteCountForFolder.mockResolvedValue(5);
      const result = await invokeHandler('note:getCountForFolder', mockEvent, folderId);
      expect(result).toBe(5);
    });
  });

  describe('note:getInfo', () => {
    it('should return task info with correct directory path and file size', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-test-123';
      const sdId = 'test-sd';
      const sdPath = '/mock/sd/path';

      // Mock task data
      const mockTask = {
        id: taskId,
        title: 'Test Task',
        sdId: sdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Test task content',
      };

      // Mock storage directory
      const mockSD = {
        id: sdId,
        name: 'Test SD',
        path: sdPath,
        syncEnabled: false,
      };

      // Mock task repository
      const mockTaskRepository = {
        getTask: jest.fn().mockResolvedValue(mockTask),
      };

      // Create mock Y.Doc with some content
      const mockDoc = new Y.Doc();
      const content = mockDoc.getXmlFragment('content');
      const textNode = new Y.XmlText();
      textNode.insert(0, 'Test task content');
      content.insert(0, [textNode]);

      // Mock vector clock
      const vectorClock = {
        'instance-1': { sequence: 10, offset: 100, file: 'test.crdtlog' },
      };

      // Set up mocks
      mocks.database.getNote.mockResolvedValue(null); // Not a note
      mocks.database.getTaskRepository.mockReturnValue(mockTaskRepository);
      mocks.database.getStorageDir.mockResolvedValue(mockSD);
      mocks.database.getTagsForNote.mockResolvedValue([]);
      mocks.crdtManager.getDocument.mockReturnValue(null);
      mocks.crdtManager.getNoteDoc.mockReturnValue(null);
      mocks.crdtManager.loadNote.mockResolvedValue(undefined);

      // Mock loadTask to return the task data
      mocks.appendLogManager.loadTask.mockResolvedValue({
        doc: mockDoc,
        vectorClock: vectorClock,
      });

      // Mock fs.readdir to return some log and snapshot files
      (fs.readdir as jest.Mock).mockImplementation(async (dirPath: string) => {
        if (dirPath.includes(nativePath('/logs'))) {
          return ['001.crdtlog', '002.crdtlog'];
        } else if (dirPath.includes(nativePath('/snapshots'))) {
          return ['001.snapshot'];
        }
        return [];
      });

      // Mock fs.stat to return file sizes
      (fs.stat as jest.Mock).mockResolvedValue({ size: 1024 });

      const result = await invokeHandler<{
        id: string;
        noteDirPath: string;
        totalFileSize: number;
      }>('note:getInfo', mockEvent, taskId);

      // Verify the result
      expect(result).toBeDefined();
      if (!result) return; // Type guard for TypeScript
      expect(result.id).toBe(taskId);

      // CRITICAL: Verify the directory path contains 'tasks' not 'notes'
      expect(result.noteDirPath).toContain('tasks');
      expect(result.noteDirPath).not.toContain(nativePath('/notes/'));

      // CRITICAL: Verify file size is non-zero
      expect(result.totalFileSize).toBeGreaterThan(0);

      // Verify loadTask was called (not loadNote)
      expect(mocks.appendLogManager.loadTask).toHaveBeenCalledWith(sdId, taskId);
    });

    it('should prioritize task table when ID exists in both notes and tasks tables', async () => {
      const mockEvent = {} as any;
      const itemId = 'conflict-id-123';
      const sdId = 'test-sd';
      const sdPath = '/mock/sd/path';

      // Mock note data (same ID in notes table - wrong!)
      const mockNote = {
        id: itemId,
        title: 'This is actually a task but cached as note',
        sdId: sdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Note content',
        contentText: 'Note content',
      };

      // Mock task data (correct - this should take priority)
      const mockTask = {
        id: itemId,
        title: 'Correct task title',
        sdId: sdId,
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: 'Task content',
      };

      // Mock storage directory
      const mockSD = {
        id: sdId,
        name: 'Test SD',
        path: sdPath,
        syncEnabled: false,
      };

      // Mock task repository
      const mockTaskRepository = {
        getTask: jest.fn().mockResolvedValue(mockTask),
      };

      // Create mock Y.Doc
      const mockDoc = new Y.Doc();
      const content = mockDoc.getXmlFragment('content');
      const textNode = new Y.XmlText();
      textNode.insert(0, 'Task content');
      content.insert(0, [textNode]);

      // Mock vector clock
      const vectorClock = {
        'instance-1': { sequence: 5, offset: 50, file: 'test.crdtlog' },
      };

      // CRITICAL: Set up both getNote and getTask to return data
      // This simulates the bug where an item exists in both tables
      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTaskRepository.mockReturnValue(mockTaskRepository);
      mocks.database.getStorageDir.mockResolvedValue(mockSD);
      mocks.database.getTagsForNote.mockResolvedValue([]);
      mocks.crdtManager.getDocument.mockReturnValue(null);
      mocks.crdtManager.getNoteDoc.mockReturnValue(null);
      mocks.crdtManager.loadNote.mockResolvedValue(undefined);

      // Mock loadTask to return the task data
      mocks.appendLogManager.loadTask.mockResolvedValue({
        doc: mockDoc,
        vectorClock: vectorClock,
      });

      // Mock fs.readdir to return some log files
      (fs.readdir as jest.Mock).mockImplementation(async (dirPath: string) => {
        if (dirPath.includes(nativePath('/logs'))) {
          return ['001.crdtlog'];
        } else if (dirPath.includes(nativePath('/snapshots'))) {
          return ['001.snapshot'];
        }
        return [];
      });

      const result = await invokeHandler<{
        id: string;
        title: string;
        noteDirPath: string;
        totalFileSize: number;
      }>('note:getInfo', mockEvent, itemId);

      // Verify the result
      expect(result).toBeDefined();
      if (!result) return;

      // CRITICAL: Should use task title, not note title
      expect(result.title).toBe('Correct task title');

      // CRITICAL: Should use tasks directory, not notes directory
      expect(result.noteDirPath).toContain('tasks');
      expect(result.noteDirPath).not.toContain(nativePath('/notes/'));

      // CRITICAL: Should call loadTask, not loadNote
      expect(mocks.appendLogManager.loadTask).toHaveBeenCalledWith(sdId, itemId);
      expect(mocks.appendLogManager.loadNote).not.toHaveBeenCalled();
    });
  });
});
