/**
 * Folder Handlers Tests
 *
 * Tests for folder CRUD operations via IPC handlers.
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  clearMockNodeFs,
  invokeHandler,
  type AllMocks,
} from './test-utils';

// Mock electron with handler registry
/* eslint-disable @typescript-eslint/no-require-imports */
// NODE_ENV=test (set by Jest) is itself a headless signal, so drive the decision explicitly.
// The helper's own env logic is covered in headless.test.ts.
let mockHeadless = false;
jest.mock('../../../headless', () => ({
  isHeadlessTestRun: () => mockHeadless,
  isHeadlessDaemon: () => false,
  getBrowserWindowClass: () => require('electron').BrowserWindow,
}));

jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
    fromWebContents: jest.fn(),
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
import type { FolderData } from '@notecove/shared';

describe('Folder Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;

  beforeEach(async () => {
    mockHeadless = false;
    resetUuidCounter();

    // Clear the mock filesystem
    await clearMockNodeFs();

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

  describe('folder:create', () => {
    it('should create a root folder with valid name', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const name = 'New Folder';

      mocks.folderTree.getRootFolders.mockReturnValue([]);
      mocks.folderTree.getFolder.mockImplementation((id: string) => ({
        id,
        name: 'New Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      }));
      mocks.folderTree.getSiblings.mockImplementation((id: string) => [
        {
          id,
          name: 'New Folder',
          parentId: null,
          sdId,
          order: 0,
          deleted: false,
        },
      ]);

      const result = await invokeHandler('folder:create', mockEvent, sdId, null, name);

      expect(result).toBeTruthy();
      expect(typeof result).toBe('string');

      expect(mocks.crdtManager.loadFolderTree).toHaveBeenCalledWith(sdId);
      expect(mocks.folderTree.getRootFolders).toHaveBeenCalled();

      expect(mocks.folderTree.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          id: result,
          name: 'New Folder',
          parentId: null,
          sdId,
          order: 0,
          deleted: false,
        })
      );

      expect(mocks.database.upsertFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          id: result,
          name: 'New Folder',
          parentId: null,
          sdId,
          order: 0,
          deleted: false,
        })
      );
    });

    it('should create a subfolder when parentId is provided', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const parentId = 'parent-folder-id';
      const name = 'Sub Folder';

      mocks.folderTree.getChildFolders.mockReturnValue([
        { id: 'existing', name: 'Existing', order: 0 } as FolderData,
      ]);

      await invokeHandler('folder:create', mockEvent, sdId, parentId, name);

      expect(mocks.folderTree.getChildFolders).toHaveBeenCalledWith(parentId);

      expect(mocks.folderTree.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          parentId,
          order: 1,
        })
      );
    });

    it('should reject empty folder name', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';

      await expect(invokeHandler('folder:create', mockEvent, sdId, null, '')).rejects.toThrow(
        'Folder name cannot be empty'
      );

      await expect(invokeHandler('folder:create', mockEvent, sdId, null, '   ')).rejects.toThrow(
        'Folder name cannot be empty'
      );
    });

    it('should reject duplicate folder names (case-insensitive)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const name = 'Duplicate';

      mocks.folderTree.getRootFolders.mockReturnValue([
        { id: 'existing', name: 'duplicate', order: 0 } as FolderData,
      ]);

      await expect(invokeHandler('folder:create', mockEvent, sdId, null, name)).rejects.toThrow(
        'A folder named "Duplicate" already exists in this location'
      );
    });

    it('should trim folder names', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const name = '  Trimmed Name  ';

      mocks.folderTree.getRootFolders.mockReturnValue([]);

      await invokeHandler('folder:create', mockEvent, sdId, null, name);

      expect(mocks.folderTree.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Trimmed Name',
        })
      );
    });

    it('should calculate correct order for multiple folders', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const name = 'Third Folder';

      mocks.folderTree.getRootFolders.mockReturnValue([
        { id: 'f1', name: 'First', order: 0 } as FolderData,
        { id: 'f2', name: 'Second', order: 1 } as FolderData,
      ]);

      await invokeHandler('folder:create', mockEvent, sdId, null, name);

      expect(mocks.folderTree.createFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          order: 2,
        })
      );
    });
  });

  describe('folder:rename', () => {
    it('should rename folder with valid name', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const newName = 'Renamed Folder';
      const existingFolder: FolderData = {
        id: folderId,
        name: 'Old Name',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(existingFolder);
      mocks.folderTree.getRootFolders.mockReturnValue([existingFolder]);

      await invokeHandler('folder:rename', mockEvent, sdId, folderId, newName);

      expect(mocks.folderTree.getFolder).toHaveBeenCalledWith(folderId);
      expect(mocks.folderTree.getRootFolders).toHaveBeenCalled();

      expect(mocks.folderTree.updateFolder).toHaveBeenCalledWith(folderId, {
        name: 'Renamed Folder',
      });

      expect(mocks.database.upsertFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          id: folderId,
          name: 'Renamed Folder',
        })
      );
    });

    it('should reject empty folder name', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';

      await expect(invokeHandler('folder:rename', mockEvent, sdId, folderId, '')).rejects.toThrow(
        'Folder name cannot be empty'
      );
    });

    it('should reject if folder not found', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'nonexistent';
      const newName = 'New Name';

      mocks.folderTree.getFolder.mockReturnValue(null);

      await expect(
        invokeHandler('folder:rename', mockEvent, sdId, folderId, newName)
      ).rejects.toThrow('Folder nonexistent not found');
    });

    it('should reject duplicate names in same location (case-insensitive)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newName = 'Existing';
      const folder1: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const folder2: FolderData = {
        id: 'folder-2',
        name: 'existing',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(folder1);
      mocks.folderTree.getRootFolders.mockReturnValue([folder1, folder2]);

      await expect(
        invokeHandler('folder:rename', mockEvent, sdId, folderId, newName)
      ).rejects.toThrow('A folder named "Existing" already exists in this location');
    });

    it('should allow renaming to same name (case changes)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const newName = 'FOLDER';
      const existingFolder: FolderData = {
        id: folderId,
        name: 'folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(existingFolder);
      mocks.folderTree.getRootFolders.mockReturnValue([existingFolder]);

      await invokeHandler('folder:rename', mockEvent, sdId, folderId, newName);

      expect(mocks.folderTree.updateFolder).toHaveBeenCalledWith(folderId, {
        name: 'FOLDER',
      });
    });

    it('should check child folders when renaming subfolder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const parentId = 'parent-id';
      const folderId = 'child-id';
      const newName = 'Renamed Child';
      const childFolder: FolderData = {
        id: folderId,
        name: 'Old Child',
        parentId,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(childFolder);
      mocks.folderTree.getChildFolders.mockReturnValue([childFolder]);

      await invokeHandler('folder:rename', mockEvent, sdId, folderId, newName);

      expect(mocks.folderTree.getChildFolders).toHaveBeenCalledWith(parentId);
      expect(mocks.folderTree.getRootFolders).not.toHaveBeenCalled();
    });
  });

  describe('folder:delete', () => {
    it('should soft delete folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const folder: FolderData = {
        id: folderId,
        name: 'To Delete',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(folder);

      await invokeHandler('folder:delete', mockEvent, sdId, folderId);

      expect(mocks.folderTree.getFolder).toHaveBeenCalledWith(folderId);
      expect(mocks.folderTree.deleteFolder).toHaveBeenCalledWith(folderId);

      expect(mocks.database.upsertFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          id: folderId,
          deleted: true,
        })
      );
    });

    it('should reject if folder not found', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'nonexistent';

      mocks.folderTree.getFolder.mockReturnValue(null);

      await expect(invokeHandler('folder:delete', mockEvent, sdId, folderId)).rejects.toThrow(
        'Folder nonexistent not found'
      );
    });

    it('should reject if folder is a project default folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const folder: FolderData = {
        id: folderId,
        name: 'Project Default Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(folder);
      mocks.database.getProjectsUsingFolderAsDefault.mockResolvedValue([
        { id: 'proj-1', name: 'My Project', slugPrefix: 'myproj' },
      ]);

      await expect(invokeHandler('folder:delete', mockEvent, sdId, folderId)).rejects.toThrow(
        'Cannot delete folder: it is the default folder for project(s): My Project'
      );

      // Should not have attempted to delete the folder
      expect(mocks.folderTree.deleteFolder).not.toHaveBeenCalled();
      expect(mocks.database.upsertFolder).not.toHaveBeenCalled();
    });

    it('should reject with multiple project names if folder is default for multiple projects', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const folder: FolderData = {
        id: folderId,
        name: 'Shared Default Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(folder);
      mocks.database.getProjectsUsingFolderAsDefault.mockResolvedValue([
        { id: 'proj-1', name: 'Project A', slugPrefix: 'proja' },
        { id: 'proj-2', name: 'Project B', slugPrefix: 'projb' },
      ]);

      await expect(invokeHandler('folder:delete', mockEvent, sdId, folderId)).rejects.toThrow(
        'Cannot delete folder: it is the default folder for project(s): Project A, Project B'
      );
    });

    describe('reparent mode', () => {
      it('should update note CRDT metadata when moving notes to parent folder', async () => {
        const mockEvent = {} as any;
        const sdId = 'test-sd';
        const folderId = 'folder-to-delete';
        const parentFolderId = 'parent-folder';
        const noteId = 'note-1';

        const folder: FolderData = {
          id: folderId,
          name: 'To Delete',
          parentId: parentFolderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const note = {
          id: noteId,
          title: 'Test Note',
          sdId,
          folderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const mockNoteDoc = {
          updateMetadata: jest.fn(),
          getMetadata: jest.fn().mockReturnValue({ id: noteId, folderId }),
        };

        mocks.folderTree.getFolder.mockReturnValue(folder);
        mocks.folderTree.getChildFolders.mockReturnValue([]);
        mocks.database.getNotesByFolder.mockResolvedValue([note]);
        mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

        await invokeHandler('folder:delete', mockEvent, sdId, folderId, 'reparent');

        // Should update note's CRDT metadata with new folderId
        expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
          expect.objectContaining({
            folderId: parentFolderId,
          })
        );
      });

      it('should load note CRDT if not already loaded', async () => {
        const mockEvent = {} as any;
        const sdId = 'test-sd';
        const folderId = 'folder-to-delete';
        const parentFolderId = 'parent-folder';
        const noteId = 'note-1';

        const folder: FolderData = {
          id: folderId,
          name: 'To Delete',
          parentId: parentFolderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const note = {
          id: noteId,
          title: 'Test Note',
          sdId,
          folderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const mockNoteDoc = {
          updateMetadata: jest.fn(),
          getMetadata: jest.fn().mockReturnValue({ id: noteId, folderId }),
        };

        mocks.folderTree.getFolder.mockReturnValue(folder);
        mocks.folderTree.getChildFolders.mockReturnValue([]);
        mocks.database.getNotesByFolder.mockResolvedValue([note]);
        // First call returns null (not loaded), second returns the doc
        mocks.crdtManager.getNoteDoc.mockReturnValueOnce(null).mockReturnValueOnce(mockNoteDoc);

        await invokeHandler('folder:delete', mockEvent, sdId, folderId, 'reparent');

        // Should have loaded the note
        expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith(noteId, sdId);
        // Should update metadata after loading
        expect(mockNoteDoc.updateMetadata).toHaveBeenCalled();
      });

      it('should broadcast note:moved event for each moved note', async () => {
        const mockEvent = {} as any;
        const sdId = 'test-sd';
        const folderId = 'folder-to-delete';
        const parentFolderId = 'parent-folder';

        const folder: FolderData = {
          id: folderId,
          name: 'To Delete',
          parentId: parentFolderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const notes = [
          {
            id: 'note-1',
            title: 'Note 1',
            sdId,
            folderId,
            created: Date.now(),
            modified: Date.now(),
            deleted: false,
            pinned: false,
            contentPreview: '',
            contentText: '',
          },
          {
            id: 'note-2',
            title: 'Note 2',
            sdId,
            folderId,
            created: Date.now(),
            modified: Date.now(),
            deleted: false,
            pinned: false,
            contentPreview: '',
            contentText: '',
          },
        ];

        const mockNoteDoc = {
          updateMetadata: jest.fn(),
          getMetadata: jest.fn(),
        };

        mocks.folderTree.getFolder.mockReturnValue(folder);
        mocks.folderTree.getChildFolders.mockReturnValue([]);
        mocks.database.getNotesByFolder.mockResolvedValue(notes);
        mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

        // Mock BrowserWindow to capture broadcasts
        const { BrowserWindow } = await import('electron');
        const mockWindow = {
          webContents: {
            send: jest.fn(),
            isDestroyed: jest.fn().mockReturnValue(false),
          },
          isDestroyed: jest.fn().mockReturnValue(false),
        };
        (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([mockWindow]);

        await invokeHandler('folder:delete', mockEvent, sdId, folderId, 'reparent');

        // Should broadcast note:moved for each note
        const noteMoved = mockWindow.webContents.send.mock.calls.filter(
          (call: unknown[]) => call[0] === 'note:moved'
        );
        expect(noteMoved.length).toBe(2);
        expect(noteMoved[0][1]).toEqual({
          noteId: 'note-1',
          oldFolderId: folderId,
          newFolderId: parentFolderId,
        });
        expect(noteMoved[1][1]).toEqual({
          noteId: 'note-2',
          oldFolderId: folderId,
          newFolderId: parentFolderId,
        });
      });
    });

    describe('cascade mode', () => {
      it('should update note CRDT metadata for notes in all deleted folders', async () => {
        const mockEvent = {} as any;
        const sdId = 'test-sd';
        const folderId = 'folder-to-delete';
        const parentFolderId = 'parent-folder';
        const childFolderId = 'child-folder';

        const folder: FolderData = {
          id: folderId,
          name: 'To Delete',
          parentId: parentFolderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const childFolder: FolderData = {
          id: childFolderId,
          name: 'Child',
          parentId: folderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const noteInParent = {
          id: 'note-in-parent',
          title: 'Note in parent folder',
          sdId,
          folderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const noteInChild = {
          id: 'note-in-child',
          title: 'Note in child folder',
          sdId,
          folderId: childFolderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const mockNoteDoc = {
          updateMetadata: jest.fn(),
          getMetadata: jest.fn(),
        };

        mocks.folderTree.getFolder.mockImplementation((id: string) => {
          if (id === folderId) return folder;
          if (id === childFolderId) return childFolder;
          return null;
        });
        mocks.folderTree.getDescendants.mockReturnValue([childFolder]);
        mocks.database.getNotesByFolder.mockImplementation(async (id: string) => {
          if (id === folderId) return [noteInParent];
          if (id === childFolderId) return [noteInChild];
          return [];
        });
        mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

        await invokeHandler('folder:delete', mockEvent, sdId, folderId, 'cascade');

        // Should update CRDT metadata for both notes
        expect(mockNoteDoc.updateMetadata).toHaveBeenCalledTimes(2);
        expect(mockNoteDoc.updateMetadata).toHaveBeenCalledWith(
          expect.objectContaining({
            folderId: parentFolderId,
          })
        );
      });

      it('should broadcast note:moved event for all notes in deleted folders', async () => {
        const mockEvent = {} as any;
        const sdId = 'test-sd';
        const folderId = 'folder-to-delete';
        const parentFolderId = 'parent-folder';
        const childFolderId = 'child-folder';

        const folder: FolderData = {
          id: folderId,
          name: 'To Delete',
          parentId: parentFolderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const childFolder: FolderData = {
          id: childFolderId,
          name: 'Child',
          parentId: folderId,
          sdId,
          order: 0,
          deleted: false,
        };

        const noteInParent = {
          id: 'note-in-parent',
          title: 'Note in parent folder',
          sdId,
          folderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const noteInChild = {
          id: 'note-in-child',
          title: 'Note in child folder',
          sdId,
          folderId: childFolderId,
          created: Date.now(),
          modified: Date.now(),
          deleted: false,
          pinned: false,
          contentPreview: '',
          contentText: '',
        };

        const mockNoteDoc = {
          updateMetadata: jest.fn(),
          getMetadata: jest.fn(),
        };

        mocks.folderTree.getFolder.mockImplementation((id: string) => {
          if (id === folderId) return folder;
          if (id === childFolderId) return childFolder;
          return null;
        });
        mocks.folderTree.getDescendants.mockReturnValue([childFolder]);
        mocks.database.getNotesByFolder.mockImplementation(async (id: string) => {
          if (id === folderId) return [noteInParent];
          if (id === childFolderId) return [noteInChild];
          return [];
        });
        mocks.crdtManager.getNoteDoc.mockReturnValue(mockNoteDoc);

        // Mock BrowserWindow to capture broadcasts
        const { BrowserWindow } = await import('electron');
        const mockWindow = {
          webContents: {
            send: jest.fn(),
            isDestroyed: jest.fn().mockReturnValue(false),
          },
          isDestroyed: jest.fn().mockReturnValue(false),
        };
        (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([mockWindow]);

        await invokeHandler('folder:delete', mockEvent, sdId, folderId, 'cascade');

        // Should broadcast note:moved for each note
        const noteMoved = mockWindow.webContents.send.mock.calls.filter(
          (call: unknown[]) => call[0] === 'note:moved'
        );
        expect(noteMoved.length).toBe(2);
      });
    });
  });

  describe('folder:list', () => {
    it('should list all visible folders for SD from DB', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const visibleFolders: FolderData[] = [
        {
          id: 'f1',
          name: 'Folder 1',
          parentId: null,
          sdId,
          order: 0,
          deleted: false,
        },
        {
          id: 'f2',
          name: 'Folder 2',
          parentId: 'f1',
          sdId,
          order: 0,
          deleted: false,
        },
      ];

      mocks.database.getVisibleFoldersBySd.mockResolvedValue(visibleFolders);

      const result = await invokeHandler('folder:list', mockEvent, sdId);

      expect(mocks.database.getVisibleFoldersBySd).toHaveBeenCalledWith(sdId);
      expect(mocks.crdtManager.loadFolderTree).not.toHaveBeenCalled();
      expect(result).toEqual(visibleFolders);
    });

    it('should return DB-filtered visible folders (no CRDT call)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const visibleFolders: FolderData[] = [
        { id: 'f1', name: 'Active', parentId: null, sdId, order: 0, deleted: false },
      ];

      mocks.database.getVisibleFoldersBySd.mockResolvedValue(visibleFolders);

      const result = await invokeHandler<FolderData[]>('folder:list', mockEvent, sdId);

      expect(mocks.database.getVisibleFoldersBySd).toHaveBeenCalledWith(sdId);
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('f1');
    });
  });

  describe('folder:get', () => {
    it('should get single folder by ID from DB', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-id';
      const folder: FolderData = {
        id: folderId,
        name: 'Test Folder',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.database.getFolder.mockResolvedValue(folder);

      const result = await invokeHandler('folder:get', mockEvent, sdId, folderId);

      expect(mocks.database.getFolder).toHaveBeenCalledWith(folderId);
      expect(mocks.crdtManager.loadFolderTree).not.toHaveBeenCalled();
      expect(result).toEqual(folder);
    });

    it('should return null if folder not found in DB', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'nonexistent';

      mocks.database.getFolder.mockResolvedValue(null);

      const result = await invokeHandler('folder:get', mockEvent, sdId, folderId);

      expect(result).toBeNull();
    });
  });

  describe('folder:getChildInfo', () => {
    it('should return child info from DB without loading CRDT', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'parent-folder';
      const folder: FolderData = {
        id: folderId,
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };
      const children: FolderData[] = [
        { id: 'child1', name: 'Child 1', parentId: folderId, sdId, order: 0, deleted: false },
        { id: 'child2', name: 'Child 2', parentId: folderId, sdId, order: 1, deleted: false },
      ];
      const descendants: FolderData[] = [
        ...children,
        {
          id: 'grandchild',
          name: 'Grandchild',
          parentId: 'child1',
          sdId,
          order: 0,
          deleted: false,
        },
      ];

      mocks.database.getFolder.mockResolvedValue(folder);
      mocks.database.getChildFolders.mockResolvedValue(children);
      mocks.database.getDescendants.mockResolvedValue(descendants);

      const result = await invokeHandler('folder:getChildInfo', mockEvent, sdId, folderId);

      expect(mocks.database.getFolder).toHaveBeenCalledWith(folderId);
      expect(mocks.database.getChildFolders).toHaveBeenCalledWith(folderId);
      expect(mocks.database.getDescendants).toHaveBeenCalledWith(folderId);
      expect(mocks.crdtManager.loadFolderTree).not.toHaveBeenCalled();
      expect(result).toEqual({
        hasChildren: true,
        childCount: 2,
        descendantCount: 3,
      });
    });

    it('should return hasChildren: false for a leaf folder', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'leaf-folder';
      const folder: FolderData = {
        id: folderId,
        name: 'Leaf',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.database.getFolder.mockResolvedValue(folder);
      mocks.database.getChildFolders.mockResolvedValue([]);
      mocks.database.getDescendants.mockResolvedValue([]);

      const result = await invokeHandler('folder:getChildInfo', mockEvent, sdId, folderId);

      expect(result).toEqual({ hasChildren: false, childCount: 0, descendantCount: 0 });
    });

    it('should throw if folder not found', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'nonexistent';

      mocks.database.getFolder.mockResolvedValue(null);

      await expect(invokeHandler('folder:getChildInfo', mockEvent, sdId, folderId)).rejects.toThrow(
        'not found'
      );
    });
  });

  describe('folder:move', () => {
    it('should move folder to new parent', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newParentId = 'parent-2';
      const folder: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: 'parent-1',
        sdId,
        order: 0,
        deleted: false,
      };

      const newParent: FolderData = {
        id: newParentId,
        name: 'Parent 2',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockImplementation((id: string) => {
        if (id === folderId) return folder;
        if (id === newParentId) return newParent;
        return null;
      });
      mocks.folderTree.getChildFolders.mockReturnValue([]);

      await invokeHandler('folder:move', mockEvent, sdId, folderId, newParentId);

      expect(mocks.folderTree.getFolder).toHaveBeenCalledWith(folderId);
      expect(mocks.folderTree.getChildFolders).toHaveBeenCalledWith(newParentId);

      expect(mocks.folderTree.updateFolder).toHaveBeenCalledWith(folderId, {
        parentId: newParentId,
        order: 0,
      });

      expect(mocks.database.upsertFolder).toHaveBeenCalledWith(
        expect.objectContaining({
          id: folderId,
          parentId: newParentId,
          order: 0,
        })
      );
    });

    it('should move folder to root level (null parent)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const folder: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: 'parent-1',
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockReturnValue(folder);
      mocks.folderTree.getRootFolders.mockReturnValue([
        { id: 'root-1', name: 'Root 1', order: 0 } as FolderData,
      ]);

      await invokeHandler('folder:move', mockEvent, sdId, folderId, null);

      expect(mocks.folderTree.getRootFolders).toHaveBeenCalled();

      expect(mocks.folderTree.updateFolder).toHaveBeenCalledWith(folderId, {
        parentId: null,
        order: 1,
      });
    });

    it('should calculate correct order when moving to folder with children', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newParentId = 'parent-2';
      const folder: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: 'parent-1',
        sdId,
        order: 0,
        deleted: false,
      };

      const newParent: FolderData = {
        id: newParentId,
        name: 'Parent 2',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockImplementation((id: string) => {
        if (id === folderId) return folder;
        if (id === newParentId) return newParent;
        return null;
      });
      mocks.folderTree.getChildFolders.mockReturnValue([
        { id: 'sibling-1', name: 'Sibling 1', order: 0 } as FolderData,
        { id: 'sibling-2', name: 'Sibling 2', order: 1 } as FolderData,
      ]);

      await invokeHandler('folder:move', mockEvent, sdId, folderId, newParentId);

      expect(mocks.folderTree.updateFolder).toHaveBeenCalledWith(folderId, {
        parentId: newParentId,
        order: 2,
      });
    });

    it('should reject move if folder not found', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'nonexistent';
      const newParentId = 'parent-2';

      mocks.folderTree.getFolder.mockReturnValue(null);

      await expect(
        invokeHandler('folder:move', mockEvent, sdId, folderId, newParentId)
      ).rejects.toThrow('Folder nonexistent not found');
    });

    it('should reject circular reference (folder to its own child)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newParentId = 'folder-1-child';

      const folder1: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      const folder1Child: FolderData = {
        id: 'folder-1-child',
        name: 'Child of Folder 1',
        parentId: folderId,
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockImplementation((id: string) => {
        if (id === folderId) return folder1;
        if (id === 'folder-1-child') return folder1Child;
        return null;
      });

      await expect(
        invokeHandler('folder:move', mockEvent, sdId, folderId, newParentId)
      ).rejects.toThrow('Cannot move folder to be its own descendant');
    });

    it('should reject circular reference (folder to its own grandchild)', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newParentId = 'folder-1-grandchild';

      const folder1: FolderData = {
        id: folderId,
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      };

      const folder1Child: FolderData = {
        id: 'folder-1-child',
        name: 'Child',
        parentId: folderId,
        sdId,
        order: 0,
        deleted: false,
      };

      const folder1Grandchild: FolderData = {
        id: 'folder-1-grandchild',
        name: 'Grandchild',
        parentId: 'folder-1-child',
        sdId,
        order: 0,
        deleted: false,
      };

      mocks.folderTree.getFolder.mockImplementation((id: string) => {
        if (id === folderId) return folder1;
        if (id === 'folder-1-child') return folder1Child;
        if (id === 'folder-1-grandchild') return folder1Grandchild;
        return null;
      });

      await expect(
        invokeHandler('folder:move', mockEvent, sdId, folderId, newParentId)
      ).rejects.toThrow('Cannot move folder to be its own descendant');
    });
  });

  describe('folder:reorder', () => {
    it('should reorder folder within same parent', async () => {
      const mockEvent = {} as any;
      const sdId = 'test-sd';
      const folderId = 'folder-1';
      const newOrder = 2;

      await invokeHandler('folder:reorder', mockEvent, sdId, folderId, newOrder);

      expect(mocks.crdtManager.loadFolderTree).toHaveBeenCalledWith(sdId);
      expect(mocks.folderTree.reorderFolder).toHaveBeenCalledWith(folderId, newOrder);
    });
  });

  describe('folder:emitSelected', () => {
    const folderId = 'folder-123';
    const mockFolder = {
      id: folderId,
      name: 'Test Folder',
      parentId: null,
      sdId: 'sd-1',
      order: 0,
      deleted: false,
    };

    function makeWindow() {
      const webContents = {
        id: Math.floor(Math.random() * 10000),
        send: jest.fn(),
        isDestroyed: jest.fn().mockReturnValue(false),
      };
      return {
        webContents,
        isDestroyed: jest.fn().mockReturnValue(false),
        show: jest.fn(),
        focus: jest.fn(),
      };
    }

    it('should be a no-op when the folder does not exist in DB (broken chip)', async () => {
      mocks.database.getFolder.mockResolvedValue(null);
      const callingWindow = makeWindow();
      const mockEvent = { sender: callingWindow.webContents } as any;
      const { BrowserWindow } = await import('electron');
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(callingWindow);

      await invokeHandler('folder:emitSelected', mockEvent, folderId);

      expect(callingWindow.webContents.send).not.toHaveBeenCalled();
    });

    it('should send folder:selected to calling window when it is the main window', async () => {
      mocks.database.getFolder.mockResolvedValue(mockFolder);
      const callingWindow = makeWindow();
      const otherWindow = makeWindow();
      const mockEvent = { sender: callingWindow.webContents } as any;

      const { BrowserWindow } = await import('electron');
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(callingWindow);
      (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([otherWindow]);

      // Simulate: calling window IS a main window
      const mockGetTarget = jest.fn().mockReturnValue(callingWindow);

      handlers.destroy();
      clearHandlerRegistry();
      const realMocks = castMocksToReal(mocks);
      handlers = new IPCHandlers(
        buildHandlerDeps(realMocks, { getTargetMainWindowForFolderNav: mockGetTarget })
      );

      await invokeHandler('folder:emitSelected', mockEvent, folderId);

      expect(callingWindow.webContents.send).toHaveBeenCalledWith('folder:selected', folderId);
      // Must NOT broadcast to other windows
      expect(otherWindow.webContents.send).not.toHaveBeenCalledWith('folder:selected', folderId);
    });

    it('should route folder:selected to the main window when calling window is non-main', async () => {
      mocks.database.getFolder.mockResolvedValue(mockFolder);
      const callingWindow = makeWindow();
      const mainWindow = makeWindow();
      const mockEvent = { sender: callingWindow.webContents } as any;

      const { BrowserWindow } = await import('electron');
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(callingWindow);

      // Simulate: calling window is NOT main, main window exists
      const mockGetTarget = jest.fn().mockReturnValue(mainWindow);

      handlers.destroy();
      clearHandlerRegistry();
      const realMocks = castMocksToReal(mocks);
      handlers = new IPCHandlers(
        buildHandlerDeps(realMocks, { getTargetMainWindowForFolderNav: mockGetTarget })
      );

      await invokeHandler('folder:emitSelected', mockEvent, folderId);

      expect(mainWindow.webContents.send).toHaveBeenCalledWith('folder:selected', folderId);
      expect(mainWindow.show).toHaveBeenCalled();
      expect(mainWindow.focus).toHaveBeenCalled();
      expect(callingWindow.webContents.send).not.toHaveBeenCalledWith('folder:selected', folderId);
    });

    it('does not show or focus the target window in a headless test run', async () => {
      mockHeadless = true;
      mocks.database.getFolder.mockResolvedValue(mockFolder);
      const callingWindow = makeWindow();
      const mainWindow = makeWindow();
      const mockEvent = { sender: callingWindow.webContents } as any;
      const { BrowserWindow } = await import('electron');
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(callingWindow);
      const mockGetTarget = jest.fn().mockReturnValue(mainWindow);

      handlers.destroy();
      clearHandlerRegistry();
      const realMocks = castMocksToReal(mocks);
      handlers = new IPCHandlers(
        buildHandlerDeps(realMocks, { getTargetMainWindowForFolderNav: mockGetTarget })
      );

      await invokeHandler('folder:emitSelected', mockEvent, folderId);

      expect(mainWindow.webContents.send).toHaveBeenCalledWith('folder:selected', folderId);
      expect(mainWindow.show).not.toHaveBeenCalled();
      expect(mainWindow.focus).not.toHaveBeenCalled();
    });

    it('should create a new main window with folderId when no main window exists', async () => {
      mocks.database.getFolder.mockResolvedValue(mockFolder);
      const callingWindow = makeWindow();
      const mockEvent = { sender: callingWindow.webContents } as any;
      const mockCreateWindow = jest.fn().mockReturnValue(makeWindow());

      const { BrowserWindow } = await import('electron');
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(callingWindow);

      // Simulate: no main window exists
      const mockGetTarget = jest.fn().mockReturnValue(null);

      handlers.destroy();
      clearHandlerRegistry();
      const realMocks = castMocksToReal(mocks);
      handlers = new IPCHandlers(
        buildHandlerDeps(realMocks, {
          getTargetMainWindowForFolderNav: mockGetTarget,
          createWindowFn: mockCreateWindow,
        })
      );

      await invokeHandler('folder:emitSelected', mockEvent, folderId);

      expect(mockCreateWindow).toHaveBeenCalledWith({ folderId });
    });
  });

  describe('folder:listAll', () => {
    it('should list all visible folders from all storage directories via DB', async () => {
      const mockEvent = {} as any;
      const sd1 = { id: 'sd-1', name: 'SD One', path: '/sd1', uuid: 'uuid-1' };
      const sd2 = { id: 'sd-2', name: 'SD Two', path: '/sd2', uuid: 'uuid-2' };
      const folders1: FolderData[] = [
        { id: 'f1', name: 'Folder 1', parentId: null, sdId: 'sd-1', order: 0, deleted: false },
      ];
      const folders2: FolderData[] = [
        { id: 'f2', name: 'Folder 2', parentId: null, sdId: 'sd-2', order: 0, deleted: false },
      ];

      mocks.database.getAllStorageDirs.mockResolvedValue([sd1, sd2]);
      mocks.database.getVisibleFoldersBySd
        .mockResolvedValueOnce(folders1)
        .mockResolvedValueOnce(folders2);

      const result = await invokeHandler('folder:listAll', mockEvent);

      expect(mocks.database.getVisibleFoldersBySd).toHaveBeenCalledWith('sd-1');
      expect(mocks.database.getVisibleFoldersBySd).toHaveBeenCalledWith('sd-2');
      expect(mocks.crdtManager.loadFolderTree).not.toHaveBeenCalled();
      expect(result).toEqual([
        { sdId: 'sd-1', sdName: 'SD One', folders: folders1 },
        { sdId: 'sd-2', sdName: 'SD Two', folders: folders2 },
      ]);
    });
  });
});
