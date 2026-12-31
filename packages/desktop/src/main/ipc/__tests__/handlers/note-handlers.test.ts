/**
 * Note Core Handlers Tests
 *
 * Tests for core note operations (create, delete, restore, permanentDelete, load, unload, getState, applyUpdate).
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  clearMockNodeFs,
  invokeHandler,
  createMockNoteDoc,
  type AllMocks,
} from './test-utils';

// Mock electron with handler registry
/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
  app: {
    getPath: jest.fn((name: string) => {
      if (name === 'userData') {
        return '/mock/user/data';
      }
      return `/mock/${name}`;
    }),
  },
}));

// Mock crypto and uuid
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

// Mock fs/promises
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  rm: jest.fn().mockResolvedValue(undefined),
  appendFile: jest.fn().mockResolvedValue(undefined),
}));

// Mock node-fs-adapter
jest.mock('../../../storage/node-fs-adapter', () => {
  const path = jest.requireActual('path');
  const fileStore = new Map<string, Uint8Array>();

  return {
    NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
      exists: jest.fn().mockImplementation(async (filePath: string) => {
        return fileStore.has(filePath);
      }),
      mkdir: jest.fn().mockResolvedValue(undefined),
      readFile: jest.fn().mockImplementation(async (filePath: string) => {
        if (fileStore.has(filePath)) {
          return fileStore.get(filePath);
        }
        const error = new Error(
          `ENOENT: no such file or directory, open '${filePath}'`
        ) as NodeJS.ErrnoException;
        error.code = 'ENOENT';
        throw error;
      }),
      writeFile: jest.fn().mockImplementation(async (filePath: string, data: Uint8Array) => {
        fileStore.set(filePath, data);
      }),
      appendFile: jest.fn().mockResolvedValue(undefined),
      deleteFile: jest.fn().mockImplementation(async (filePath: string) => {
        fileStore.delete(filePath);
      }),
      listFiles: jest.fn().mockResolvedValue([]),
      joinPath: (...segments: string[]) => path.join(...segments),
      dirname: (filePath: string) => path.dirname(filePath),
      basename: (filePath: string) => path.basename(filePath),
    })),
    __clearFileStore: () => {
      fileStore.clear();
    },
  };
});

import { IPCHandlers } from '../../handlers';
import * as Y from 'yjs';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('Note Core Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;

  beforeEach(async () => {
    resetUuidCounter();

    // Clear the mock filesystem
    await clearMockNodeFs();

    // Create all mocks
    mocks = createAllMocks();

    // Create handlers
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(
      buildHandlerDeps(realMocks, { getDeletionLogger: mocks.getDeletionLogger })
    );
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('note:create', () => {
    it('should create a note in root folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = null;
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      const noteId = await invokeHandler('note:create', mockEvent, sdId, folderId);

      expect(noteId).toBeDefined();
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId);
      expect(mockNoteDoc.initializeNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          sdId,
          folderId,
          deleted: false,
          pinned: false,
        })
      );
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          title: 'Untitled',
          sdId,
          folderId,
          deleted: false,
          pinned: false,
        })
      );
    });

    it('should create a note in a folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-123';
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.initializeNote = jest.fn();

      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:create', mockEvent, sdId, folderId);

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          sdId,
          folderId,
        })
      );
    });
  });

  describe('note:delete', () => {
    it('should soft delete a note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.markDeleted = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:delete', mockEvent, noteId);

      expect(mockNoteDoc.markDeleted).toHaveBeenCalled();
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          deleted: true,
        })
      );
    });

    it('should load note if not already loaded', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.markDeleted = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(mockNoteDoc);

      await invokeHandler('note:delete', mockEvent, noteId);

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId);
      expect(mockNoteDoc.markDeleted).toHaveBeenCalled();
    });

    it('should throw error if note not found', async () => {
      const mockEvent = {} as any;
      mocks.database.getNote.mockResolvedValue(null);

      await expect(invokeHandler('note:delete', mockEvent, 'non-existent-note')).rejects.toThrow(
        'Note non-existent-note not found'
      );
    });

    it('should unpin a pinned note when deleting', async () => {
      const mockEvent = {} as any;
      const noteId = 'pinned-note-123';
      const mockNote = {
        id: noteId,
        title: 'Pinned Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: true, // Note is pinned
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.markDeleted = jest.fn();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:delete', mockEvent, noteId);

      // Should update CRDT metadata to unpin
      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          pinned: false,
        })
      );

      // Should save unpinned state to database
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          deleted: true,
          pinned: false,
        })
      );
    });
  });

  describe('note:restore', () => {
    it('should restore a deleted note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.markRestored = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:restore', mockEvent, noteId);

      expect(mockNoteDoc.markRestored).toHaveBeenCalled();
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          deleted: false,
        })
      );
    });
  });

  describe('note:permanentDelete', () => {
    it('should permanently delete a note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);

      await invokeHandler('note:permanentDelete', mockEvent, noteId);

      // Regression (gh#131 code review Finding - Concurrency, applied
      // project-wide): permanentlyDeleteNote never calls loadNote() of its
      // own (getVectorClock() below is a read-only peek), so it must not
      // call unloadNote() either - see the dedicated ref-count test below.
      expect(mocks.crdtManager.unloadNote).not.toHaveBeenCalled();
      expect(mocks.database.deleteNote).toHaveBeenCalledWith(noteId);
    });

    it("never decrements another consumer's real note-doc ref-count (gh#131 code review Finding - Concurrency, applied project-wide)", async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      let refCount = 0;
      let destroyed = false;
      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.loadNote.mockImplementation(async () => {
        refCount++;
        return {} as any;
      });
      mocks.crdtManager.unloadNote.mockImplementation(async () => {
        refCount--;
        if (refCount <= 0) destroyed = true;
      });

      // Simulate another consumer (e.g. an open editor window) already
      // holding a real reference before the permanent delete runs.
      await mocks.crdtManager.loadNote(noteId, sdId);
      expect(refCount).toBe(1);

      await invokeHandler('note:permanentDelete', mockEvent, noteId);

      expect(refCount).toBe(1);
      expect(destroyed).toBe(false);
    });

    it('should record deletion with vector clock (Phase 4)', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      const mockVectorClock = {
        'instance-1': { sequence: 5, offset: 100, file: 'test.crdtlog' },
        'instance-2': { sequence: 3, offset: 50, file: 'test2.crdtlog' },
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null), // Not a task
      });
      mocks.crdtManager.getVectorClock.mockReturnValue(mockVectorClock);

      await invokeHandler('note:permanentDelete', mockEvent, noteId);

      // Verify vector clock was retrieved before unloading
      expect(mocks.crdtManager.getVectorClock).toHaveBeenCalledWith(noteId);

      // Verify deletion was recorded with vector clock (converted to simple format)
      const deletionLogger = mocks.getDeletionLogger(sdId);
      expect(deletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
        'note',
        noteId,
        expect.any(Number), // timestamp
        { 'instance-1': 5, 'instance-2': 3 } // Simple format (just sequence numbers)
      );

      // See the dedicated ref-count regression test above: unloadNote is
      // never called here, since no owning loadNote() was called either.
      expect(mocks.crdtManager.unloadNote).not.toHaveBeenCalled();
    });

    it('should use task item type when deleting a task (Phase 4)', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-123';
      const sdId = 'test-sd';

      const mockNote = {
        id: taskId,
        title: 'Test Task',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      const mockTask = {
        id: taskId,
        noteId: taskId,
        projectId: 'project-1',
        sdId,
      };

      const mockVectorClock = {
        'instance-1': { sequence: 2, offset: 40, file: 'test.crdtlog' },
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask), // Is a task
      });
      mocks.crdtManager.getVectorClock.mockReturnValue(mockVectorClock);

      await invokeHandler('note:permanentDelete', mockEvent, taskId);

      // Verify deletion was recorded with 'task' item type and simple vector clock format
      const deletionLogger = mocks.getDeletionLogger(sdId);
      expect(deletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
        'task',
        taskId,
        expect.any(Number), // timestamp
        { 'instance-1': 2 } // Simple format (just sequence numbers)
      );
    });

    it('should handle empty vector clock (Phase 4)', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      // Empty vector clock (note not yet loaded or no updates)
      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTask.mockResolvedValue(null);
      mocks.crdtManager.getVectorClock.mockReturnValue(undefined);

      await invokeHandler('note:permanentDelete', mockEvent, noteId);

      // Verify deletion was recorded with empty vector clock
      const deletionLogger = mocks.getDeletionLogger(sdId);
      expect(deletionLogger.recordDeletionWithVectorClock).toHaveBeenCalledWith(
        'note',
        noteId,
        expect.any(Number),
        {} // Empty vector clock when getVectorClock returns undefined
      );
    });

    it('should delete note directory using sharded path (Bug fix: notes/{first}/{second}/{noteId})', async () => {
      const fs = await import('fs/promises');
      const mockRm = fs.rm as jest.MockedFunction<typeof fs.rm>;
      mockRm.mockClear();

      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';
      const sdPath = '/test/sd';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getStorageDir.mockResolvedValue({ id: sdId, path: sdPath, name: 'Test' });
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(null), // Not a task
      });

      await invokeHandler('note:permanentDelete', mockEvent, noteId);

      // Should use sharded path: /test/sd/notes/n/o/note-123/
      // NOT the unsharded path: /test/sd/notes/note-123
      expect(mockRm).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/notes/n/o/note-123')),
        {
          recursive: true,
          force: true,
        }
      );
      // Verify it's NOT the old unsharded path
      expect(mockRm).not.toHaveBeenCalledWith('/test/sd/notes/note-123', expect.anything());
    });

    it('should delete task directory using sharded tasks path (Bug fix: tasks/{first}/{second}/{taskId})', async () => {
      const fs = await import('fs/promises');
      const mockRm = fs.rm as jest.MockedFunction<typeof fs.rm>;
      mockRm.mockClear();

      const mockEvent = {} as any;
      const taskId = 'task-abc';
      const sdId = 'test-sd';
      const sdPath = '/test/sd';

      const mockNote = {
        id: taskId,
        title: 'Test Task',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      const mockTask = {
        id: taskId,
        noteId: taskId,
        projectId: 'project-1',
        sdId,
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getStorageDir.mockResolvedValue({ id: sdId, path: sdPath, name: 'Test' });
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask), // Is a task
      });

      await invokeHandler('note:permanentDelete', mockEvent, taskId);

      // Should use sharded task path: /test/sd/tasks/t/a/task-abc/
      // NOT /test/sd/notes/task-abc (wrong dir, no sharding)
      expect(mockRm).toHaveBeenCalledWith(
        expect.stringContaining(nativePath('/tasks/t/a/task-abc')),
        {
          recursive: true,
          force: true,
        }
      );
      // Verify it's NOT the old unsharded notes path
      expect(mockRm).not.toHaveBeenCalledWith('/test/sd/notes/task-abc', expect.anything());
    });
    it('should broadcast task:permanentDeleted (not note:permanentDeleted) when deleting a task', async () => {
      const mockEvent = {} as any;
      const taskId = 'task-broadcast-test';
      const sdId = 'test-sd';

      const mockNote = {
        id: taskId,
        title: 'Test Task',
        sdId,
        folderId: null,
        deleted: true,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockTask = { id: taskId, noteId: taskId, projectId: 'proj-1', sdId };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask),
      });
      mocks.database.getStorageDir.mockResolvedValue({ id: sdId, path: '/test/sd', name: 'Test' });

      // Capture broadcasts via the BrowserWindow mock
      const mockSend = jest.fn();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as {
        BrowserWindow: { getAllWindows: jest.Mock };
      };
      electron.BrowserWindow.getAllWindows.mockReturnValueOnce([
        { isDestroyed: () => false, webContents: { send: mockSend } },
      ]);

      await invokeHandler('note:permanentDelete', mockEvent, taskId);

      expect(mockSend).toHaveBeenCalledWith('task:permanentDeleted', taskId);
      expect(mockSend).not.toHaveBeenCalledWith('note:permanentDeleted', taskId);
    });
  });

  describe('note:emptyTrash', () => {
    it('should permanently delete all notes in trash', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';

      const deletedNotes = [
        {
          id: 'note-1',
          title: 'Deleted Note 1',
          sdId,
          folderId: null,
          deleted: true,
          pinned: false,
          contentPreview: '',
          contentText: '',
          created: Date.now(),
          modified: Date.now(),
        },
        {
          id: 'note-2',
          title: 'Deleted Note 2',
          sdId,
          folderId: null,
          deleted: true,
          pinned: false,
          contentPreview: '',
          contentText: '',
          created: Date.now(),
          modified: Date.now(),
        },
      ];

      mocks.database.getDeletedNotes.mockResolvedValue(deletedNotes);
      mocks.database.getNote
        .mockResolvedValueOnce(deletedNotes[0])
        .mockResolvedValueOnce(deletedNotes[1]);

      const result = await invokeHandler('note:emptyTrash', mockEvent, sdId);

      expect(result).toBe(2);
      expect(mocks.database.getDeletedNotes).toHaveBeenCalledWith(sdId);
      // permanentlyDeleteNote never calls unloadNote (gh#131 code review
      // Finding - Concurrency; see the dedicated ref-count regression test).
      expect(mocks.crdtManager.unloadNote).not.toHaveBeenCalled();
      expect(mocks.database.deleteNote).toHaveBeenCalledWith('note-1');
      expect(mocks.database.deleteNote).toHaveBeenCalledWith('note-2');
    });

    it('should return 0 when trash is empty', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';

      mocks.database.getDeletedNotes.mockResolvedValue([]);

      const result = await invokeHandler('note:emptyTrash', mockEvent, sdId);

      expect(result).toBe(0);
      expect(mocks.database.getDeletedNotes).toHaveBeenCalledWith(sdId);
      expect(mocks.crdtManager.unloadNote).not.toHaveBeenCalled();
      expect(mocks.database.deleteNote).not.toHaveBeenCalled();
    });

    it('should continue deleting if one note fails', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';

      const deletedNotes = [
        {
          id: 'note-1',
          title: 'Deleted Note 1',
          sdId,
          folderId: null,
          deleted: true,
          pinned: false,
          contentPreview: '',
          contentText: '',
          created: Date.now(),
          modified: Date.now(),
        },
        {
          id: 'note-2',
          title: 'Deleted Note 2',
          sdId,
          folderId: null,
          deleted: true,
          pinned: false,
          contentPreview: '',
          contentText: '',
          created: Date.now(),
          modified: Date.now(),
        },
      ];

      mocks.database.getDeletedNotes.mockResolvedValue(deletedNotes);
      // First note fails, second succeeds
      mocks.database.getNote
        .mockRejectedValueOnce(new Error('Failed to find note'))
        .mockResolvedValueOnce(deletedNotes[1]);

      const result = await invokeHandler('note:emptyTrash', mockEvent, sdId);

      // Should still return 1 since one note succeeded
      expect(result).toBe(1);
      expect(mocks.database.deleteNote).toHaveBeenCalledWith('note-2');
    });

    it('should also permanently delete tasks in trash (Bug fix: emptyTrash should include tasks)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';

      // No deleted notes
      mocks.database.getDeletedNotes.mockResolvedValue([]);

      // But there are deleted tasks
      const deletedTasks = [
        {
          id: 'task-1',
          title: 'Deleted Task 1',
          sdId,
          folderId: null,
          deleted: true,
          pinned: false,
          contentPreview: '',
          contentText: '',
          created: Date.now(),
          modified: Date.now(),
        },
      ];

      // Mock getDeletedTasks on task repo
      const mockTaskRepo = {
        getTask: jest
          .fn()
          .mockResolvedValue({ id: 'task-1', noteId: 'task-1', projectId: 'proj-1', sdId }),
        getDeletedTasks: jest.fn().mockResolvedValue(deletedTasks),
      };
      mocks.database.getTaskRepository.mockReturnValue(mockTaskRepo);
      mocks.database.getNote.mockResolvedValue(deletedTasks[0]);
      mocks.database.getStorageDir.mockResolvedValue({ id: sdId, path: '/test/sd', name: 'Test' });

      // Capture broadcasts via the BrowserWindow mock
      const mockSend = jest.fn();
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const electron = require('electron') as {
        BrowserWindow: { getAllWindows: jest.Mock };
      };
      electron.BrowserWindow.getAllWindows.mockReturnValue([
        { isDestroyed: () => false, webContents: { send: mockSend } },
      ]);

      const result = await invokeHandler('note:emptyTrash', mockEvent, sdId);

      // Should include the deleted task in the count
      expect(result).toBeGreaterThanOrEqual(1);
      expect(mocks.database.deleteNote).toHaveBeenCalledWith('task-1');
      // Task must broadcast task:permanentDeleted, not note:permanentDeleted
      expect(mockSend).toHaveBeenCalledWith('task:permanentDeleted', 'task-1');
      expect(mockSend).not.toHaveBeenCalledWith('note:permanentDeleted', 'task-1');
    });
  });

  describe('note:load', () => {
    it('should load a note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.getMetadata = jest.fn().mockReturnValue({
        id: noteId,
        sdId: sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        created: Date.now(),
        modified: Date.now(),
      });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:load', mockEvent, noteId);

      // handleLoadNote now explicitly passes isTask=false for regular notes
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId, false);
    });

    it('should NOT update modified timestamp when CRDT metadata is incomplete', async () => {
      // Regression test: opening a note was updating its modification time because
      // getMetadata() returns Date.now() for missing timestamp fields, and the old
      // guard `crdtMetadata.id` could be truthy even when `modified` was absent.
      // Fix: use noteDoc.hasMetadata() which requires ALL fields to be present.
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const sdId = 'test-sd';
      const originalModified = 1000000; // fixed timestamp from the past

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: 999000,
        modified: originalModified,
      };

      // CRDT doc has id but is missing modified — simulates a partially-initialized doc
      const mockNoteDoc = createMockNoteDoc({
        hasMetadata: jest.fn().mockReturnValue(false), // incomplete metadata
        getMetadata: jest.fn().mockReturnValue({
          id: noteId,
          sdId,
          folderId: null,
          deleted: false,
          pinned: false,
          created: 999000,
          modified: Date.now(), // would be now() if used (the bug)
        }),
      });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:load', mockEvent, noteId);

      // upsertNote should NOT have been called with a "now" modified timestamp
      // (and ideally not called at all for the metadata sync path)
      const upsertCalls = mocks.database.upsertNote.mock.calls;
      for (const [calledNote] of upsertCalls) {
        // If upsertNote was called, the modified value must be the original, not a fresh Date.now()
        if (calledNote && 'modified' in calledNote) {
          expect(calledNote.modified).toBe(originalModified);
        }
      }
    });
  });

  describe('note:unload', () => {
    it('should unload a note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';

      await invokeHandler('note:unload', mockEvent, noteId);

      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(noteId);
    });
  });

  describe('note:getState', () => {
    it('should get note state as Uint8Array', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockDoc = new Y.Doc();

      mocks.crdtManager.getDocument.mockReturnValue(mockDoc);

      const result = await invokeHandler('note:getState', mockEvent, noteId);

      expect(result).toBeInstanceOf(Uint8Array);
    });
  });

  describe('note:applyUpdate', () => {
    it('should apply update to note', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const update = new Uint8Array([1, 2, 3]);

      await invokeHandler('note:applyUpdate', mockEvent, noteId, update);

      expect(mocks.crdtManager.applyUpdate).toHaveBeenCalledWith(noteId, update, undefined);
    });

    it('should pass skipTimestampUpdate flag to CRDT manager', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const update = new Uint8Array([1, 2, 3]);

      await invokeHandler('note:applyUpdate', mockEvent, noteId, update, true);

      expect(mocks.crdtManager.applyUpdate).toHaveBeenCalledWith(noteId, update, true);
    });
  });

  describe('note:applyUpdate - cross-profile sdId bug', () => {
    it('should NOT overwrite local sdId with CRDT metadata sdId from another profile', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const update = new Uint8Array([1, 2, 3]);

      // Local profile uses SD ID 'local-sd-id' for this path
      const localSdId = 'local-sd-id';
      // Another profile created the note with a different SD ID for the same path
      const foreignSdId = 'foreign-sd-id-from-other-profile';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: localSdId, // Local database has local SD ID
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      // CRDT metadata has the foreign SD ID (from when the note was created by another profile)
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.getMetadata = jest.fn().mockReturnValue({
        id: noteId,
        sdId: foreignSdId, // Foreign SD ID from CRDT
        folderId: null,
        deleted: false,
        pinned: false,
        created: Date.now(),
        modified: Date.now(),
      });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:applyUpdate', mockEvent, noteId, update);

      // The upsertNote should NOT be called because:
      // 1. We removed sdId from metadataChanged check
      // 2. Other metadata (deleted, folderId) hasn't changed
      // Previously this would have been called with the foreign sdId, corrupting the database
      expect(mocks.database.upsertNote).not.toHaveBeenCalled();
    });

    it('should still sync other metadata changes but preserve local sdId', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const update = new Uint8Array([1, 2, 3]);

      const localSdId = 'local-sd-id';
      const foreignSdId = 'foreign-sd-id-from-other-profile';

      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: localSdId,
        folderId: null,
        deleted: false, // Note is not deleted locally
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      // CRDT says note was deleted (synced from another instance)
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.getMetadata = jest.fn().mockReturnValue({
        id: noteId,
        sdId: foreignSdId,
        folderId: null,
        deleted: true, // Deletion synced from another instance
        pinned: false,
        created: Date.now(),
        modified: Date.now(),
      });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:applyUpdate', mockEvent, noteId, update);

      // Should update deleted status but preserve local sdId
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          sdId: localSdId, // Local SD ID preserved, not foreign one
          deleted: true, // Deletion status synced
        })
      );
    });
  });
});
