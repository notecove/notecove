/**
 * Note Edit Handlers Tests
 *
 * Tests for note editing operations (duplicate, togglePin, move, updateTitle).
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  clearMockNodeFs,
  getMockNodeFsStore,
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
  cp: jest.fn().mockRejectedValue({ code: 'ENOENT' }), // Source CRDT dir won't exist in tests
  rm: jest.fn().mockResolvedValue(undefined),
}));

// Mock safe-broadcast to capture broadcast calls
jest.mock('../../../safe-broadcast', () => ({
  safeBroadcast: jest.fn(),
}));

// Cross-SD move: stub the CRDT migration and wikilink rewriting (covered by their own tests)
jest.mock('../../../services/crdt-migration-service', () => ({
  CrdtMigrationService: jest.fn().mockImplementation(() => ({
    migrate: jest.fn().mockResolvedValue(undefined),
  })),
}));
jest.mock('../../../utils/note-move-helpers', () => ({
  rewriteWikilinksForMove: jest.fn().mockResolvedValue(undefined),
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
      listFiles: jest.fn().mockImplementation(async (dirPath: string) => {
        const files: string[] = [];
        const prefix = dirPath.endsWith(path.sep) ? dirPath : dirPath + path.sep;
        for (const filePath of fileStore.keys()) {
          if (filePath.startsWith(prefix)) {
            const relative = filePath.slice(prefix.length);
            if (relative && !relative.includes(path.sep)) {
              files.push(relative);
            }
          }
        }
        return files;
      }),
      stat: jest.fn().mockImplementation(async (filePath: string) => {
        if (fileStore.has(filePath)) {
          const data = fileStore.get(filePath)!;
          return { size: data.length, mtimeMs: Date.now(), ctimeMs: Date.now() };
        }
        const error = new Error(
          `ENOENT: no such file or directory, stat '${filePath}'`
        ) as NodeJS.ErrnoException;
        error.code = 'ENOENT';
        throw error;
      }),
      joinPath: (...segments: string[]) => path.join(...segments),
      dirname: (filePath: string) => path.dirname(filePath),
      basename: (filePath: string) => path.basename(filePath),
    })),
    __clearFileStore: () => {
      fileStore.clear();
    },
    __getFileStore: () => fileStore,
  };
});

import * as path from 'path';
import type * as YTypes from 'yjs';
import { IPCHandlers } from '../../handlers';
import { safeBroadcast } from '../../../safe-broadcast';

const mockSafeBroadcast = safeBroadcast as jest.MockedFunction<typeof safeBroadcast>;

describe('Note Edit Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;

  beforeEach(async () => {
    resetUuidCounter();

    // Clear the mock filesystem
    await clearMockNodeFs();

    // Reset broadcast mock
    mockSafeBroadcast.mockClear();

    // Create all mocks
    mocks = createAllMocks();

    // Create handlers
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('note:togglePin', () => {
    it('should toggle pin from false to true', async () => {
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
      const mockNoteDoc = createMockNoteDoc({
        getMetadata: jest.fn().mockReturnValue({ pinned: false }),
      });
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:togglePin', mockEvent, noteId);

      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          pinned: true,
        })
      );
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          pinned: true,
        })
      );
    });

    it('should toggle pin from true to false', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: true,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc({
        getMetadata: jest.fn().mockReturnValue({ pinned: true }),
      });
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:togglePin', mockEvent, noteId);

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          pinned: false,
        })
      );
    });
  });

  describe('note:move', () => {
    it('should move note to new folder', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const newFolderId = 'folder-456';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-123',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:move', mockEvent, noteId, newFolderId);

      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
        expect.objectContaining({
          folderId: newFolderId,
        })
      );
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          folderId: newFolderId,
        })
      );
    });

    it('should move note to root folder (null)', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-123',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:move', mockEvent, noteId, null);

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          folderId: null,
        })
      );
    });
  });

  describe('note:move - cross-SD', () => {
    it('broadcasts note:migrated (old -> new id) before note:deleted so open tabs can follow', async () => {
      const mockEvent = {} as any;
      const mockNote = {
        id: 'note-X',
        title: 'Test Note',
        sdId: 'sd-source',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      mocks.database.getNote.mockResolvedValue(mockNote);
      (mocks.database as any).getStorageDir = jest.fn().mockResolvedValue({ path: '/tmp/sd' });
      (mocks.database as any).getNoteRepository = jest
        .fn()
        .mockReturnValue({ moveNoteToFolderCrossSD: jest.fn().mockResolvedValue(undefined) });

      await invokeHandler('note:move', mockEvent, 'note-X', 'folder-target', 'sd-target');

      const channels = mockSafeBroadcast.mock.calls.map((c) => c[0]);
      const migratedCall = mockSafeBroadcast.mock.calls.find((c) => c[0] === 'note:migrated');
      expect(migratedCall).toBeDefined();
      expect(migratedCall![1]).toEqual({
        oldNoteId: 'note-X',
        newNoteId: expect.any(String),
        sdId: 'sd-target',
        folderId: 'folder-target',
      });
      expect((migratedCall![1] as { newNoteId: string }).newNoteId).not.toBe('note-X');
      expect(channels.indexOf('note:migrated')).toBeLessThan(channels.indexOf('note:deleted'));
    });
  });

  describe('note:updateTitle', () => {
    it('should update note title', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const newTitle = 'Updated Title';
      const mockNote = {
        id: noteId,
        title: 'Old Title',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);

      await invokeHandler('note:updateTitle', mockEvent, noteId, newTitle);

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          title: newTitle,
        })
      );
    });

    it('should update title and contentText if provided', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const newTitle = 'Updated Title';
      const contentText = 'Updated Title\nThis is the body content';
      const mockNote = {
        id: noteId,
        title: 'Old Title',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Old preview',
        contentText: 'Old content',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);

      await invokeHandler('note:updateTitle', mockEvent, noteId, newTitle, contentText);

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          title: newTitle,
          contentText,
          contentPreview: 'This is the body content',
        })
      );
    });

    it('should include contentPreview in note:title-updated broadcast when content changes', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const newTitle = 'Updated Title';
      const contentText = 'Updated Title\nThis is the body content';
      const mockNote = {
        id: noteId,
        title: 'Old Title',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);

      await invokeHandler('note:updateTitle', mockEvent, noteId, newTitle, contentText);

      // Find the note:title-updated broadcast call
      const titleUpdatedCall = mockSafeBroadcast.mock.calls.find(
        (call) => call[0] === 'note:title-updated'
      );
      expect(titleUpdatedCall).toBeDefined();
      expect(titleUpdatedCall![1]).toEqual(
        expect.objectContaining({
          noteId,
          title: newTitle,
          contentPreview: 'This is the body content',
        })
      );
    });

    it('broadcasts task:updated when note:updateTitle changes content for a task note', async () => {
      const mockEvent = {} as any;
      const noteId = 'task-note-456';
      const newTitle = 'Task Title';
      const contentText = 'Task Title\nTask body content';
      const mockNote = {
        id: noteId,
        title: 'Old Task Title',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
      };
      const mockTask = {
        id: noteId,
        title: newTitle,
        sdId: 'test-sd',
        folderId: null,
        projectId: 'project-1',
        projectSlugPrefix: 'TEST',
        stateId: 'state-todo',
        stateName: 'To Do',
        priority: 3,
        typeId: null,
        typeNames: [],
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
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getTaskRepository.mockReturnValue({
        getTask: jest.fn().mockResolvedValue(mockTask),
      });

      await invokeHandler('note:updateTitle', mockEvent, noteId, newTitle, contentText);

      const channels = mockSafeBroadcast.mock.calls.map((c) => c[0]);
      expect(channels).toContain('task:updated');
    });
  });

  describe('note:updateListPosition', () => {
    it('should update CRDT metadata and database cache', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const position = 'a0';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:updateListPosition', mockEvent, noteId, position);

      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith({ listPosition: position });
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          listPosition: position,
        })
      );
    });

    it('waits for the CRDT metadata write to reach disk before resolving (regression)', async () => {
      // Regression test: updateMetadata() only mutates the Y.doc in memory and fires a
      // fire-and-forget disk write tracked in crdtManager.pendingUpdates. Without awaiting
      // waitForPendingUpdates(), the IPC handler can resolve (and the app can quit) before
      // the list-position change is actually persisted, silently losing the reorder.
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:updateListPosition', mockEvent, noteId, 'a0');

      expect(mocks.crdtManager.waitForPendingUpdates).toHaveBeenCalledWith(noteId);
    });
  });

  describe('note:updateFolderListPosition', () => {
    it('waits for the CRDT metadata write to reach disk before resolving (regression)', async () => {
      // Regression test: see the matching note:updateListPosition test above — same
      // fire-and-forget disk write race on noteDoc.updateMetadata().
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:updateFolderListPosition', mockEvent, noteId, 'a0');

      expect(mocks.crdtManager.waitForPendingUpdates).toHaveBeenCalledWith(noteId);
    });

    it('should update position and broadcast note:metadata-updated', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-123';
      const position = 'a0';
      const mockNote = {
        id: noteId,
        title: 'Test Note',
        sdId: 'test-sd',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

      await invokeHandler('note:updateFolderListPosition', mockEvent, noteId, position);

      // Should update CRDT metadata
      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith({ folderListPosition: position });

      // Should update database cache
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: noteId,
          folderListPosition: position,
        })
      );

      // Should broadcast on note:metadata-updated (NOT note:updated)
      const metadataCall = mockSafeBroadcast.mock.calls.find(
        (call) => call[0] === 'note:metadata-updated'
      );
      expect(metadataCall).toBeDefined();
      expect(metadataCall![1]).toEqual(
        expect.objectContaining({
          id: noteId,
          folderListPosition: position,
        })
      );

      // Should NOT broadcast on note:updated (that's for Yjs binary updates)
      const updatedCall = mockSafeBroadcast.mock.calls.find((call) => call[0] === 'note:updated');
      expect(updatedCall).toBeUndefined();
    });

    it('should load note doc if not already loaded', async () => {
      const mockEvent = {} as any;
      const noteId = 'note-456';
      const position = 'b0';
      const mockNote = {
        id: noteId,
        title: 'Test Note 2',
        sdId: 'test-sd',
        folderId: 'folder-1',
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: '',
        created: Date.now(),
        modified: Date.now(),
        listPosition: null,
        folderListPosition: null,
        headingsJson: null,
      };
      const mockNoteDoc = createMockNoteDoc();
      mockNoteDoc.updateMetadata = jest.fn();

      mocks.database.getNote.mockResolvedValue(mockNote);
      // First call returns null (not loaded yet)
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null);
      mocks.crdtManager.loadNote.mockResolvedValue(undefined);
      // Second call returns the loaded doc
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(mockNoteDoc);

      await invokeHandler('note:updateFolderListPosition', mockEvent, noteId, position);

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, 'test-sd');
      expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith({ folderListPosition: position });
    });
  });

  describe('note:duplicate', () => {
    it('should duplicate a note', async () => {
      const mockEvent = {} as any;
      const originalNoteId = 'note-123';
      const mockNote = {
        id: originalNoteId,
        title: 'Original Note',
        sdId: 'test-sd',
        folderId: 'folder-123',
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
        created: Date.now(),
        modified: Date.now(),
      };

      // Create a real Y.Doc for the new note
      const newDoc = new (await import('yjs')).Doc();
      const newNoteDoc = createMockNoteDoc({
        initializeNote: jest.fn(),
      });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(newNoteDoc);

      const duplicateId = await invokeHandler('note:duplicate', mockEvent, originalNoteId);

      // Check that a valid Base32 ID was generated (26 chars, Crockford Base32)
      expect(duplicateId).toMatch(/^[0-9a-z]{26}$/);
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(duplicateId, 'test-sd');
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: duplicateId,
          title: 'Copy of Original Note',
          sdId: 'test-sd',
          folderId: 'folder-123',
          pinned: false,
        })
      );
    });

    it('should unload (flush) the new note CRDT to disk before SQL insert', async () => {
      // Regression test: previously unloadNote was only called on error, never on success.
      // This meant CRDT writes were still pending when note:created fired, so remote instances
      // loading the CRDT from disk would see an empty document (no content, no title).
      const originalNoteId = 'note-flush-test';
      const mockNote = {
        id: originalNoteId,
        title: 'My Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'My Note',
        contentText: 'My Note',
        created: Date.now(),
        modified: Date.now(),
      };

      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      const newNoteDoc = createMockNoteDoc({ initializeNote: jest.fn() });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(newNoteDoc);

      // Track call order between unloadNote and database.upsertNote
      const callOrder: string[] = [];
      mocks.crdtManager.unloadNote.mockImplementation(async () => {
        callOrder.push('unloadNote');
      });
      mocks.database.upsertNote.mockImplementation(async () => {
        callOrder.push('upsertNote');
      });

      const duplicateId = await invokeHandler('note:duplicate', {} as any, originalNoteId);
      expect(duplicateId).toBeTruthy();

      // unloadNote for the new note must happen BEFORE database.upsertNote
      // This guarantees the CRDT is flushed to disk before SQL + broadcast.
      const unloadIndex = callOrder.indexOf('unloadNote');
      const upsertIndex = callOrder.indexOf('upsertNote');
      expect(unloadIndex).toBeGreaterThanOrEqual(0);
      expect(upsertIndex).toBeGreaterThanOrEqual(0);
      expect(unloadIndex).toBeLessThan(upsertIndex);
    });

    it('should set the correct title in CRDT metadata (not null) so other instances see the title', async () => {
      const originalNoteId = 'note-title-test';
      const mockNote = {
        id: originalNoteId,
        title: 'My Note',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'My Note',
        contentText: 'My Note',
        created: Date.now(),
        modified: Date.now(),
      };

      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      const initializeNote = jest.fn();
      const newNoteDoc = createMockNoteDoc({ initializeNote });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(newNoteDoc);

      await invokeHandler('note:duplicate', {} as any, originalNoteId);

      // initializeNote must be called with the actual title, NOT null.
      // If title is null, other instances syncing the CRDT will see "Untitled Note".
      expect(initializeNote).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Copy of My Note' })
      );
    });

    it('should insert "Copy of " prefix into CRDT heading content', async () => {
      const Y = await import('yjs');
      const originalNoteId = 'note-crdt-prefix';
      const mockNote = {
        id: originalNoteId,
        title: 'My Note Title',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: '',
        contentText: 'My Note Title',
        created: Date.now(),
        modified: Date.now(),
      };

      // Pre-populate newDoc as if the filesystem CRDT copy had already happened.
      // The mutation code (heading prefix) operates on whatever content is in newDoc.
      const newDoc = new Y.Doc();
      newDoc.transact(() => {
        const content = newDoc.getXmlFragment('content');
        const heading = new Y.XmlElement('heading');
        heading.setAttribute('level', '1');
        const text = new Y.XmlText();
        text.insert(0, 'My Note Title');
        heading.insert(0, [text]);
        content.insert(0, [heading]);
      });

      const newNoteDoc = createMockNoteDoc({ initializeNote: jest.fn() });

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(newNoteDoc);

      await invokeHandler('note:duplicate', {} as any, originalNoteId);

      // The new doc's content should have the "Copy of " prefix in the heading text
      const content = newDoc.getXmlFragment('content');
      expect(content.length).toBeGreaterThan(0);
      const firstEl = content.get(0);
      expect(firstEl).toBeInstanceOf(Y.XmlElement);
      if (firstEl instanceof Y.XmlElement) {
        const firstText = firstEl.get(0);
        expect(firstText).toBeInstanceOf(Y.XmlText);
        if (firstText instanceof Y.XmlText) {
          expect(firstText.toString()).toBe('Copy of My Note Title');
        }
      }
    });
  });

  describe('note:duplicate - fresh history (issue #12)', () => {
    const sourceNoteId = 'note-fresh-src';
    const sdPath = '/test/sd';

    async function setup() {
      const Y = await import('yjs');
      // Source doc as loaded by the CRDT manager (has history from several clients).
      const sourceDoc = new Y.Doc();
      const sourceFragment = sourceDoc.getXmlFragment('content');
      const paragraph = new Y.XmlElement('paragraph');
      paragraph.insert(0, [new Y.XmlText('Original text')]);
      sourceFragment.insert(0, [paragraph]);
      const other = new Y.Doc();
      Y.applyUpdate(other, Y.encodeStateAsUpdate(sourceDoc));
      other.getXmlFragment('content').insert(1, [new Y.XmlElement('paragraph')]);
      Y.applyUpdate(sourceDoc, Y.encodeStateAsUpdate(other));

      const newDoc = new Y.Doc();
      mocks.database.getNote.mockResolvedValue({
        id: sourceNoteId,
        title: 'Original text',
        sdId: 'test-sd',
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Original text',
        contentText: 'Original text',
        created: Date.now(),
        modified: Date.now(),
      });
      mocks.database.getStorageDir.mockResolvedValue({
        id: 'test-sd',
        uuid: 'test-uuid',
        name: 'Test SD',
        path: sdPath,
        created: Date.now(),
        isActive: true,
      });
      mocks.crdtManager.loadNote.mockImplementation((noteId: string) =>
        Promise.resolve(noteId === sourceNoteId ? sourceDoc : newDoc)
      );
      mocks.crdtManager.getDocument.mockImplementation((noteId: string) =>
        noteId === sourceNoteId ? sourceDoc : newDoc
      );
      mocks.crdtManager.getNoteDoc.mockReturnValue(
        createMockNoteDoc({ initializeNote: jest.fn() })
      );
      return { sourceDoc, newDoc };
    }

    it('does not copy the source CRDT directory (no inherited log files)', async () => {
      await setup();
      const fsp = await import('fs/promises');
      const cpMock = fsp.cp as jest.MockedFunction<typeof fsp.cp>;
      cpMock.mockClear();

      await invokeHandler<string>('note:duplicate', {} as any, sourceNoteId);

      expect(cpMock).not.toHaveBeenCalled();
    });

    it('seeds the copy from the source current state and releases the source', async () => {
      const { sourceDoc, newDoc } = await setup();

      const duplicateId = await invokeHandler<string>('note:duplicate', {} as any, sourceNoteId);

      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(sourceNoteId, 'test-sd');
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(sourceNoteId);
      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(duplicateId);
      expect(newDoc.getXmlFragment('content').length).toBe(
        sourceDoc.getXmlFragment('content').length
      );
      const firstParagraph = newDoc.getXmlFragment('content').get(0) as YTypes.XmlElement;
      expect((firstParagraph.get(0) as YTypes.XmlText).toString()).toBe('Copy of Original text');
      // Source is untouched
      expect(
        (
          (sourceDoc.getXmlFragment('content').get(0) as YTypes.XmlElement).get(0) as YTypes.XmlText
        ).toString()
      ).toBe('Original text');
    });

    it('releases the source note even when duplication fails', async () => {
      await setup();
      mocks.crdtManager.getDocument.mockReturnValue(null);

      await expect(invokeHandler('note:duplicate', {} as any, sourceNoteId)).rejects.toThrow(
        'Failed to get CRDT document'
      );

      expect(mocks.crdtManager.unloadNote).toHaveBeenCalledWith(sourceNoteId);
    });
  });

  describe('note:duplicate - error cleanup', () => {
    it('should delete partially-created CRDT directory on failure', async () => {
      const originalNoteId = 'note-cleanup-test';
      const sdId = 'test-sd';
      const sdPath = '/test/sd';
      const mockNote = {
        id: originalNoteId,
        title: 'My Note',
        sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'My Note',
        contentText: 'My Note',
        created: Date.now(),
        modified: Date.now(),
      };

      mocks.database.getNote.mockResolvedValue(mockNote);
      mocks.database.getStorageDir.mockResolvedValue({
        id: sdId,
        uuid: 'test-uuid',
        name: 'Test SD',
        path: sdPath,
        created: Date.now(),
        isActive: true,
      });

      // Make getDocument return null → handler throws "Failed to get CRDT document"
      // This simulates a failure after the CRDT directory may have been partially created
      mocks.crdtManager.getDocument.mockReturnValue(null);

      const fsp = await import('fs/promises');
      const rmMock = fsp.rm as jest.MockedFunction<typeof fsp.rm>;
      rmMock.mockClear();

      await expect(invokeHandler('note:duplicate', {} as any, originalNoteId)).rejects.toThrow(
        'Failed to get CRDT document'
      );

      // CRDT directory cleanup must be called so orphaned files don't sync to other devices
      expect(rmMock).toHaveBeenCalledWith(
        expect.stringContaining(`notes`),
        expect.objectContaining({ recursive: true, force: true })
      );
    });
  });

  describe('note:duplicate - attachments', () => {
    const sourceNoteId = 'note-123';
    const sdId = 'test-sd';
    const sdPath = '/test/sd';
    const attachmentId = 'a0b1c2d3e4f5g6h7j8k9m0n1p2';
    const mediaRef = `notes_${sourceNoteId}_${attachmentId}`;
    const attachmentData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const metadataJson = JSON.stringify({
      filename: 'photo.png',
      mimeType: 'image/png',
      size: 4,
      created: 1000000,
    });

    async function getFileStore(): Promise<Map<string, Uint8Array>> {
      return getMockNodeFsStore();
    }

    async function setupSourceAttachments(): Promise<void> {
      const fileStore = await getFileStore();
      const attachDir = path.join(
        sdPath,
        'notes',
        sourceNoteId.charAt(0).toLowerCase(),
        sourceNoteId.charAt(1).toLowerCase(),
        sourceNoteId,
        'attachments'
      );
      // Mark directory as existing so MediaStorage.listMedia() finds it
      fileStore.set(attachDir, new Uint8Array(0));
      fileStore.set(path.join(attachDir, `${attachmentId}.png`), attachmentData);
      fileStore.set(
        path.join(attachDir, `${attachmentId}.meta.json`),
        new TextEncoder().encode(metadataJson)
      );
    }

    async function createNewDocWithImage(): Promise<InstanceType<typeof import('yjs').Doc>> {
      // Pre-populate newDoc as if the filesystem CRDT copy had already happened.
      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      newDoc.transact(() => {
        const content = newDoc.getXmlFragment('content');
        const paragraph = new Y.XmlElement('paragraph');
        const text = new Y.XmlText('Original text');
        paragraph.insert(0, [text]);
        content.insert(0, [paragraph]);
        const imageNode = new Y.XmlElement('notecoveImage');
        imageNode.setAttribute('imageId', mediaRef);
        imageNode.setAttribute('sdId', sdId);
        content.insert(1, [imageNode]);
      });
      return newDoc;
    }

    function setupMocksForDuplicate(newDoc: unknown): void {
      mocks.database.getNote.mockResolvedValue({
        id: sourceNoteId,
        title: 'Note With Image',
        sdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
        created: Date.now(),
        modified: Date.now(),
      });
      mocks.database.getStorageDir.mockResolvedValue({
        id: sdId,
        uuid: 'test-uuid',
        name: 'Test SD',
        path: sdPath,
        created: Date.now(),
        isActive: true,
      });
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(
        createMockNoteDoc({ initializeNote: jest.fn() })
      );
    }

    it('should copy attachments when duplicating a note with images', async () => {
      await setupSourceAttachments();
      const newDoc = await createNewDocWithImage();
      setupMocksForDuplicate(newDoc);

      const duplicateId = await invokeHandler<string>('note:duplicate', {} as any, sourceNoteId);

      const fileStore = await getFileStore();
      const f = duplicateId.charAt(0).toLowerCase();
      const s = duplicateId.charAt(1).toLowerCase();
      const newAttachDir = path.join(sdPath, 'notes', f, s, duplicateId, 'attachments');
      const newAttachPath = path.join(newAttachDir, `${attachmentId}.png`);
      const newMetaPath = path.join(newAttachDir, `${attachmentId}.meta.json`);

      expect(fileStore.has(newAttachPath)).toBe(true);
      expect(fileStore.has(newMetaPath)).toBe(true);
      expect(fileStore.get(newAttachPath)).toEqual(attachmentData);
    });

    it('should rewrite media references in duplicated note content', async () => {
      await setupSourceAttachments();
      const newDoc = await createNewDocWithImage();
      setupMocksForDuplicate(newDoc);

      const duplicateId = await invokeHandler<string>('note:duplicate', {} as any, sourceNoteId);

      // Traverse the new doc to find the rewritten imageId
      const Y = await import('yjs');
      const content = newDoc.getXmlFragment('content');
      let foundImageId: string | null = null;

      function traverse(element: YTypes.XmlElement | InstanceType<typeof Y.XmlFragment>): void {
        if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
          foundImageId = element.getAttribute('imageId') as string;
        }
        for (let i = 0; i < element.length; i++) {
          const child = element.get(i);
          if (child instanceof Y.XmlElement) {
            traverse(child);
          }
        }
      }
      traverse(content);

      expect(foundImageId).toBe(`notes_${duplicateId}_${attachmentId}`);
      expect(foundImageId).not.toBe(mediaRef);
    });

    it('should initialize filesystem directories when duplicating', async () => {
      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      setupMocksForDuplicate(newDoc);

      const duplicateId = await invokeHandler<string>('note:duplicate', {} as any, sourceNoteId);

      // Collect all mkdir calls from all NodeFileSystemAdapter instances
      const { NodeFileSystemAdapter } = await import('../../../storage/node-fs-adapter');
      const allMkdirCalls: string[] = [];
      for (const result of (NodeFileSystemAdapter as jest.Mock).mock.results) {
        if (result.type === 'return') {
          for (const call of result.value.mkdir.mock.calls) {
            allMkdirCalls.push(call[0] as string);
          }
        }
      }

      const f = duplicateId.charAt(0).toLowerCase();
      const s = duplicateId.charAt(1).toLowerCase();
      const expectedRoot = path.join(sdPath, 'notes', f, s, duplicateId);

      expect(allMkdirCalls).toContain(expectedRoot);
      expect(allMkdirCalls).toContain(path.join(expectedRoot, 'logs'));
      expect(allMkdirCalls).toContain(path.join(expectedRoot, 'snapshots'));
      expect(allMkdirCalls).toContain(path.join(expectedRoot, 'attachments'));
    });

    it('should duplicate note without attachments when SD is available', async () => {
      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      newDoc.transact(() => {
        const content = newDoc.getXmlFragment('content');
        const paragraph = new Y.XmlElement('paragraph');
        const text = new Y.XmlText('Just text, no images');
        paragraph.insert(0, [text]);
        content.insert(0, [paragraph]);
      });
      setupMocksForDuplicate(newDoc);

      const duplicateId = await invokeHandler('note:duplicate', {} as any, sourceNoteId);

      expect(duplicateId).toMatch(/^[0-9a-z]{26}$/);
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: duplicateId,
          title: 'Copy of Note With Image',
        })
      );
    });
  });

  describe('note:duplicate - cross-SD', () => {
    const sourceNoteId = 'note-123';
    const sourceSdId = 'sd-source';
    const sourceSdPath = '/test/sd-source';
    const targetSdId = 'sd-target';
    const targetSdPath = '/test/sd-target';
    const targetFolderId = 'folder-target';
    const attachmentId = 'a0b1c2d3e4f5g6h7j8k9m0n1p2';
    const mediaRef = `notes_${sourceNoteId}_${attachmentId}`;
    const attachmentData = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const metadataJson = JSON.stringify({
      filename: 'photo.png',
      mimeType: 'image/png',
      size: 4,
      created: 1000000,
    });

    async function getFileStore(): Promise<Map<string, Uint8Array>> {
      return getMockNodeFsStore();
    }

    async function setupSourceAttachments(): Promise<void> {
      const fileStore = await getFileStore();
      const attachDir = path.join(
        sourceSdPath,
        'notes',
        sourceNoteId.charAt(0).toLowerCase(),
        sourceNoteId.charAt(1).toLowerCase(),
        sourceNoteId,
        'attachments'
      );
      fileStore.set(attachDir, new Uint8Array(0));
      fileStore.set(path.join(attachDir, `${attachmentId}.png`), attachmentData);
      fileStore.set(
        path.join(attachDir, `${attachmentId}.meta.json`),
        new TextEncoder().encode(metadataJson)
      );
    }

    async function createNewDocWithImage(): Promise<InstanceType<typeof import('yjs').Doc>> {
      // Pre-populate newDoc as if the filesystem CRDT copy had already happened.
      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      newDoc.transact(() => {
        const content = newDoc.getXmlFragment('content');
        const paragraph = new Y.XmlElement('paragraph');
        const text = new Y.XmlText('Original text');
        paragraph.insert(0, [text]);
        content.insert(0, [paragraph]);
        const imageNode = new Y.XmlElement('notecoveImage');
        imageNode.setAttribute('imageId', mediaRef);
        imageNode.setAttribute('sdId', sourceSdId);
        content.insert(1, [imageNode]);
      });
      return newDoc;
    }

    function setupMocksForCrossSD(newDoc: unknown): void {
      mocks.database.getNote.mockResolvedValue({
        id: sourceNoteId,
        title: 'Note With Image',
        sdId: sourceSdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
        created: Date.now(),
        modified: Date.now(),
      });
      // getStorageDir is called multiple times with different IDs:
      // target SD (for writing), source SD (for CRDT image refs), source SD (for disk-only copy)
      mocks.database.getStorageDir.mockImplementation(async (id: string) => {
        if (id === sourceSdId) {
          return {
            id: sourceSdId,
            uuid: 'source-uuid',
            name: 'Source SD',
            path: sourceSdPath,
            created: Date.now(),
            isActive: true,
          };
        }
        if (id === targetSdId) {
          return {
            id: targetSdId,
            uuid: 'target-uuid',
            name: 'Target SD',
            path: targetSdPath,
            created: Date.now(),
            isActive: true,
          };
        }
        return null;
      });
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(
        createMockNoteDoc({ initializeNote: jest.fn() })
      );
    }

    it('should duplicate note to a different SD and folder', async () => {
      const newDoc = await createNewDocWithImage();
      setupMocksForCrossSD(newDoc);
      await setupSourceAttachments();

      const duplicateId = await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        targetFolderId
      );

      expect(duplicateId).toMatch(/^[0-9a-z]{26}$/);
      // Note should be loaded in target SD
      expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(duplicateId, targetSdId);
      // Database record should be in target SD/folder
      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: duplicateId,
          sdId: targetSdId,
          folderId: targetFolderId,
          title: 'Copy of Note With Image',
        })
      );
      // Broadcast is verified indirectly via BrowserWindow.getAllWindows mock;
      // the handler calls broadcastToAll('note:created', { sdId, noteId, folderId })
      // which is internal to IPCHandlers and not directly mockable here.
    });

    it('should copy attachments to the target SD', async () => {
      await setupSourceAttachments();
      const newDoc = await createNewDocWithImage();
      setupMocksForCrossSD(newDoc);

      const duplicateId = await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        targetFolderId
      );

      const fileStore = await getFileStore();
      const f = duplicateId.charAt(0).toLowerCase();
      const s = duplicateId.charAt(1).toLowerCase();
      // Attachment should be in target SD path, not source SD path
      const targetAttachPath = path.join(
        targetSdPath,
        'notes',
        f,
        s,
        duplicateId,
        'attachments',
        `${attachmentId}.png`
      );
      const targetMetaPath = path.join(
        targetSdPath,
        'notes',
        f,
        s,
        duplicateId,
        'attachments',
        `${attachmentId}.meta.json`
      );

      expect(fileStore.has(targetAttachPath)).toBe(true);
      expect(fileStore.has(targetMetaPath)).toBe(true);
      expect(fileStore.get(targetAttachPath)).toEqual(attachmentData);
    });

    it('should rewrite sdId attributes on notecoveImage nodes to target SD', async () => {
      await setupSourceAttachments();
      const newDoc = await createNewDocWithImage();
      setupMocksForCrossSD(newDoc);

      await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        targetFolderId
      );

      const Y = await import('yjs');
      const content = newDoc.getXmlFragment('content');
      let foundSdId: string | null = null;

      function traverse(element: YTypes.XmlElement | InstanceType<typeof Y.XmlFragment>): void {
        if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
          foundSdId = element.getAttribute('sdId') as string;
        }
        for (let i = 0; i < element.length; i++) {
          const child = element.get(i);
          if (child instanceof Y.XmlElement) {
            traverse(child);
          }
        }
      }
      traverse(content);

      expect(foundSdId).toBe(targetSdId);
      expect(foundSdId).not.toBe(sourceSdId);
    });

    it('should rewrite imageId refs to new note ID in cross-SD duplicate', async () => {
      await setupSourceAttachments();
      const newDoc = await createNewDocWithImage();
      setupMocksForCrossSD(newDoc);

      const duplicateId = await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        targetFolderId
      );

      const Y = await import('yjs');
      const content = newDoc.getXmlFragment('content');
      let foundImageId: string | null = null;

      function traverse(element: YTypes.XmlElement | InstanceType<typeof Y.XmlFragment>): void {
        if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
          foundImageId = element.getAttribute('imageId') as string;
        }
        for (let i = 0; i < element.length; i++) {
          const child = element.get(i);
          if (child instanceof Y.XmlElement) {
            traverse(child);
          }
        }
      }
      traverse(content);

      expect(foundImageId).toBe(`notes_${duplicateId}_${attachmentId}`);
    });

    it('should copy attachments from CRDT-referenced SD when it differs from sourceNote.sdId (regression)', async () => {
      // Regression test: A note was previously moved from SD-A to SD-B (old cross-SD move).
      // The CRDT still has sdId=SD-A on its notecoveImage nodes, and the attachment file
      // lives in SD-A. When cross-SD duplicating to SD-C, we must read from SD-A (CRDT ref),
      // NOT from SD-B (sourceNote.sdId).
      const thirdSdId = 'sd-original';
      const thirdSdPath = '/test/sd-original';

      const Y = await import('yjs');
      // Pre-populate newDoc as if the filesystem CRDT copy had already happened.
      // The CRDT references SD-A (thirdSdId), NOT sourceSdId (sd-source / SD-B).
      const newDoc = new Y.Doc();
      newDoc.transact(() => {
        const content = newDoc.getXmlFragment('content');
        const paragraph = new Y.XmlElement('paragraph');
        const text = new Y.XmlText('Moved note text');
        paragraph.insert(0, [text]);
        content.insert(0, [paragraph]);
        const imageNode = new Y.XmlElement('notecoveImage');
        imageNode.setAttribute('imageId', mediaRef);
        imageNode.setAttribute('sdId', thirdSdId);
        content.insert(1, [imageNode]);
      });

      // Source note is in sourceSdId (SD-B), but CRDT points to thirdSdId (SD-A)
      mocks.database.getNote.mockResolvedValue({
        id: sourceNoteId,
        title: 'Previously Moved Note',
        sdId: sourceSdId, // SD-B — note's current location
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
        created: Date.now(),
        modified: Date.now(),
      });
      mocks.database.getStorageDir.mockImplementation(async (id: string) => {
        if (id === sourceSdId) {
          return {
            id: sourceSdId,
            uuid: 'source-uuid',
            name: 'Source SD (B)',
            path: sourceSdPath,
            created: Date.now(),
            isActive: true,
          };
        }
        if (id === targetSdId) {
          return {
            id: targetSdId,
            uuid: 'target-uuid',
            name: 'Target SD (C)',
            path: targetSdPath,
            created: Date.now(),
            isActive: true,
          };
        }
        if (id === thirdSdId) {
          return {
            id: thirdSdId,
            uuid: 'original-uuid',
            name: 'Original SD (A)',
            path: thirdSdPath,
            created: Date.now(),
            isActive: true,
          };
        }
        return null;
      });
      mocks.crdtManager.getDocument.mockReturnValueOnce(newDoc);
      mocks.crdtManager.getNoteDoc.mockReturnValueOnce(
        createMockNoteDoc({ initializeNote: jest.fn() })
      );

      // Put the attachment in SD-A (thirdSdPath), NOT in SD-B (sourceSdPath)
      const fileStore = await getFileStore();
      const origAttachDir = path.join(
        thirdSdPath,
        'notes',
        sourceNoteId.charAt(0).toLowerCase(),
        sourceNoteId.charAt(1).toLowerCase(),
        sourceNoteId,
        'attachments'
      );
      fileStore.set(origAttachDir, new Uint8Array(0));
      fileStore.set(path.join(origAttachDir, `${attachmentId}.png`), attachmentData);
      fileStore.set(
        path.join(origAttachDir, `${attachmentId}.meta.json`),
        new TextEncoder().encode(metadataJson)
      );

      const duplicateId = await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        targetFolderId
      );

      // Attachment should have been copied from SD-A to the target SD (SD-C)
      const f = duplicateId.charAt(0).toLowerCase();
      const s = duplicateId.charAt(1).toLowerCase();
      const targetAttachPath = path.join(
        targetSdPath,
        'notes',
        f,
        s,
        duplicateId,
        'attachments',
        `${attachmentId}.png`
      );
      expect(fileStore.has(targetAttachPath)).toBe(true);
      expect(fileStore.get(targetAttachPath)).toEqual(attachmentData);

      // sdId in the new CRDT should point to target SD, not the original SD-A
      const content = newDoc.getXmlFragment('content');
      let rewrittenSdId: string | null = null;
      function traverse(element: YTypes.XmlElement | InstanceType<typeof Y.XmlFragment>): void {
        if (element instanceof Y.XmlElement && element.nodeName === 'notecoveImage') {
          rewrittenSdId = element.getAttribute('sdId') as string;
        }
        for (let i = 0; i < element.length; i++) {
          const child = element.get(i);
          if (child instanceof Y.XmlElement) {
            traverse(child);
          }
        }
      }
      traverse(content);
      expect(rewrittenSdId).toBe(targetSdId);
    });

    it('should throw when target SD does not exist', async () => {
      mocks.database.getNote.mockResolvedValue({
        id: sourceNoteId,
        title: 'Some Note',
        sdId: sourceSdId,
        folderId: null,
        deleted: false,
        pinned: false,
        contentPreview: 'Preview',
        contentText: 'Content',
        created: Date.now(),
        modified: Date.now(),
      });
      // getStorageDir returns null for the non-existent target SD
      mocks.database.getStorageDir.mockResolvedValue(null);

      await expect(
        invokeHandler<string>('note:duplicate', {} as any, sourceNoteId, 'nonexistent-sd', null)
      ).rejects.toThrow('Target storage directory nonexistent-sd not found');
    });

    it('should duplicate to target SD root when targetFolderId is null', async () => {
      const Y = await import('yjs');
      const newDoc = new Y.Doc();
      setupMocksForCrossSD(newDoc);

      const duplicateId = await invokeHandler<string>(
        'note:duplicate',
        {} as any,
        sourceNoteId,
        targetSdId,
        null
      );

      expect(mocks.database.upsertNote).toHaveBeenCalledWith(
        expect.objectContaining({
          id: duplicateId,
          sdId: targetSdId,
          folderId: null,
        })
      );
    });
  });
});
