/**
 * SD (Storage Directory) Handlers Tests
 *
 * Tests for storage directory management via IPC handlers.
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
import * as sdFileSystem from '../../../storage/sd-file-system';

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
    getAppPath: jest.fn(() => '/mock/app/path'),
  },
}));

// Mock child_process
const mockExecFile = jest.fn();
jest.mock('child_process', () => ({
  execFile: (...args: unknown[]) => {
    const callback = args[args.length - 1];
    mockExecFile(...args);
    if (typeof callback === 'function') callback(null, '', '');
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

// Mock fs/promises — exported so tests can reconfigure per-case
const mockFsAccess = jest.fn().mockRejectedValue({ code: 'ENOENT' });
const mockFsMkdir = jest.fn().mockResolvedValue(undefined);
jest.mock('fs/promises', () => ({
  ...jest.requireActual('fs/promises'),
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: (...args: unknown[]) => mockFsMkdir(...args),
  access: (...args: unknown[]) => mockFsAccess(...args),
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
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('SD Handlers', () => {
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
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('sd:list', () => {
    it('should return all storage directories', async () => {
      const mockEvent = {} as any;
      const sds = [
        { id: 'sd1', name: 'Work', path: '/path/work', created: 1000, isActive: true },
        { id: 'sd2', name: 'Personal', path: '/path/personal', created: 2000, isActive: false },
      ];

      mocks.database.getAllStorageDirs.mockResolvedValue(sds);

      const result = await invokeHandler('sd:list', mockEvent);

      expect(mocks.database.getAllStorageDirs).toHaveBeenCalled();
      expect(result).toEqual(sds);
    });

    it('should return empty array when no SDs exist', async () => {
      const mockEvent = {} as any;
      mocks.database.getAllStorageDirs.mockResolvedValue([]);

      const result = await invokeHandler('sd:list', mockEvent);

      expect(result).toEqual([]);
    });
  });

  describe('sd:create', () => {
    it('should create a new storage directory', async () => {
      const mockEvent = {} as any;
      const name = 'Work';
      const path = '/path/to/work';

      // Capture the ID that was generated
      let capturedId = '';
      mocks.database.createStorageDir.mockImplementation(async (id: string) => {
        capturedId = id;
        return {
          id,
          name,
          path,
          created: Date.now(),
          isActive: false,
          uuid: 'target-uuid-5678',
        };
      });

      const result = await invokeHandler('sd:create', mockEvent, name, path);

      // Verify createStorageDir was called with a compact EntityId (22 chars)
      expect(mocks.database.createStorageDir).toHaveBeenCalledWith(
        expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
        name,
        path
      );
      // Result should match the generated ID
      expect(result).toBe(capturedId);
      expect(result).toMatch(/^[A-Za-z0-9_-]{22}$/);
    });

    it('refuses an encrypted directory (it needs a passphrase)', async () => {
      const files: Record<string, string> = { '/enc/SD_ID': 'abc', '/enc/SD_VERSION': '2' };
      const spy = jest.spyOn(sdFileSystem, 'getSdFileSystem').mockReturnValue({
        joinPath: (...p: string[]) => p.join('/'),
        readFile: (p: string) =>
          p in files
            ? Promise.resolve(new TextEncoder().encode(files[p]))
            : Promise.reject(new Error('ENOENT')),
      } as never);
      try {
        await expect(invokeHandler('sd:create', {} as any, 'Work', '/enc')).rejects.toThrow(
          /encrypted/
        );
        expect(mocks.database.createStorageDir).not.toHaveBeenCalled();
      } finally {
        spy.mockRestore();
      }
    });

    it('should create first SD as active', async () => {
      const mockEvent = {} as any;
      const name = 'Work';
      const path = '/path/to/work';

      mocks.database.createStorageDir.mockImplementation(async (id: string) => ({
        id,
        name,
        path,
        created: Date.now(),
        isActive: true,
        uuid: 'source-uuid-1234',
      }));

      await invokeHandler('sd:create', mockEvent, name, path);

      expect(mocks.database.createStorageDir).toHaveBeenCalled();
    });
  });

  describe('sd:setActive', () => {
    it('should set the active storage directory', async () => {
      const mockEvent = {} as any;
      const sdId = 'sd2';

      await invokeHandler('sd:setActive', mockEvent, sdId);

      expect(mocks.database.setActiveStorageDir).toHaveBeenCalledWith(sdId);
    });
  });

  describe('sd:getActive', () => {
    it('should return the active storage directory ID', async () => {
      const mockEvent = {} as any;
      const activeSd = {
        id: 'sd1',
        name: 'Work',
        path: '/path/work',
        created: 1000,
        isActive: true,
        uuid: 'source-uuid-1234',
      };

      mocks.database.getActiveStorageDir.mockResolvedValue(activeSd);

      const result = await invokeHandler('sd:getActive', mockEvent);

      expect(mocks.database.getActiveStorageDir).toHaveBeenCalled();
      expect(result).toEqual('sd1');
    });

    it('should return null when no active SD exists', async () => {
      const mockEvent = {} as any;
      mocks.database.getActiveStorageDir.mockResolvedValue(null);

      const result = await invokeHandler('sd:getActive', mockEvent);

      expect(result).toBeNull();
    });
  });

  describe('sd:delete', () => {
    it('should delete storage directory', async () => {
      const mockEvent = {} as any;

      mocks.database.deleteStorageDir.mockResolvedValue(undefined);

      await invokeHandler('sd:delete', mockEvent, 'test-sd');

      expect(mocks.database.deleteStorageDir).toHaveBeenCalledWith('test-sd');
    });

    it('should call onStorageDirDeleted callback before deleting from database', async () => {
      const mockEvent = {} as any;
      const onStorageDirDeleted = jest.fn().mockResolvedValue(undefined);
      const callOrder: string[] = [];

      // Clean up default handlers first
      handlers.destroy();
      clearHandlerRegistry();

      // Track call order
      onStorageDirDeleted.mockImplementation(async () => {
        callOrder.push('onStorageDirDeleted');
      });
      mocks.database.deleteStorageDir.mockImplementation(async () => {
        callOrder.push('deleteStorageDir');
      });

      // Create handlers with the callback
      const realMocks = castMocksToReal(mocks);
      const handlersWithCallback = new IPCHandlers(
        buildHandlerDeps(realMocks, { onStorageDirDeleted })
      );

      await invokeHandler('sd:delete', mockEvent, 'test-sd');

      // Callback now receives (sdId, projects) — projects is the pre-fetched list
      expect(onStorageDirDeleted).toHaveBeenCalledWith('test-sd', expect.any(Array));
      expect(mocks.database.deleteStorageDir).toHaveBeenCalledWith('test-sd');
      // Verify callback is called BEFORE database delete
      expect(callOrder).toEqual(['onStorageDirDeleted', 'deleteStorageDir']);

      handlersWithCallback.destroy();
      clearHandlerRegistry();
    });

    it('should broadcast project:deleted for each project in the SD when SD is deleted', async () => {
      const mockEvent = {} as any;
      const mockSend = jest.fn();
      const mockWindow = {
        isDestroyed: jest.fn().mockReturnValue(false),
        webContents: { send: mockSend },
      };
      const { BrowserWindow } = await import('electron');
      (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([mockWindow]);

      const projects = [
        { id: 'proj-1', name: 'Project One' },
        { id: 'proj-2', name: 'Project Two' },
      ];
      mocks.database.getProjectRepository.mockReturnValue({
        getProject: jest.fn().mockResolvedValue({ id: 'test-project-id', sdId: 'test-sd-id' }),
        listProjects: jest.fn().mockResolvedValue(projects),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        syncStatesFromCrdt: jest.fn().mockResolvedValue(undefined),
        syncTypesFromCrdt: jest.fn().mockResolvedValue(undefined),
      });

      await invokeHandler('sd:delete', mockEvent, 'test-sd');

      expect(mockSend).toHaveBeenCalledWith('project.deleted', {
        projectId: 'proj-1',
        sdId: 'test-sd',
      });
      expect(mockSend).toHaveBeenCalledWith('project.deleted', {
        projectId: 'proj-2',
        sdId: 'test-sd',
      });
    });

    it('should pass pre-fetched projects to onStorageDirDeleted callback', async () => {
      const mockEvent = {} as any;
      const projects = [{ id: 'proj-1', name: 'My Project' }];
      mocks.database.getProjectRepository.mockReturnValue({
        getProject: jest.fn().mockResolvedValue({ id: 'test-project-id', sdId: 'test-sd-id' }),
        listProjects: jest.fn().mockResolvedValue(projects),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        syncStatesFromCrdt: jest.fn().mockResolvedValue(undefined),
        syncTypesFromCrdt: jest.fn().mockResolvedValue(undefined),
      });

      handlers.destroy();
      clearHandlerRegistry();

      const onStorageDirDeleted = jest.fn().mockResolvedValue(undefined);
      const realMocks = castMocksToReal(mocks);
      const handlersWithCallback = new IPCHandlers(
        buildHandlerDeps(realMocks, { onStorageDirDeleted })
      );

      await invokeHandler('sd:delete', mockEvent, 'test-sd');

      expect(onStorageDirDeleted).toHaveBeenCalledWith('test-sd', projects);

      handlersWithCallback.destroy();
      clearHandlerRegistry();
    });

    it('should broadcast smart-folder:updated for each smart folder in the SD when SD is deleted', async () => {
      const mockEvent = {} as any;
      const mockSend = jest.fn();
      const mockWindow = {
        isDestroyed: jest.fn().mockReturnValue(false),
        webContents: { send: mockSend },
      };
      const { BrowserWindow } = await import('electron');
      (BrowserWindow.getAllWindows as jest.Mock).mockReturnValue([mockWindow]);

      const projects = [{ id: 'proj-1', name: 'Project One' }];
      mocks.database.getProjectRepository.mockReturnValue({
        getProject: jest.fn().mockResolvedValue({ id: 'test-project-id', sdId: 'test-sd-id' }),
        listProjects: jest.fn().mockResolvedValue(projects),
        getStates: jest.fn().mockResolvedValue([]),
        getTypes: jest.fn().mockResolvedValue([]),
        syncStatesFromCrdt: jest.fn().mockResolvedValue(undefined),
        syncTypesFromCrdt: jest.fn().mockResolvedValue(undefined),
      });

      const smartFolders = [
        { id: 'sf-1', name: 'Smart Folder 1' },
        { id: 'sf-2', name: 'Smart Folder 2' },
      ];
      mocks.database.getSmartFolderRepository.mockReturnValue({
        getSmartFolder: jest.fn().mockResolvedValue(null),
        getSmartFoldersBySd: jest.fn().mockResolvedValue(smartFolders),
        upsertSmartFolder: jest.fn().mockResolvedValue(undefined),
        deleteSmartFolder: jest.fn().mockResolvedValue(undefined),
        executeQuery: jest.fn().mockResolvedValue([]),
        getQueryCount: jest.fn().mockResolvedValue(0),
        upsertItemPosition: jest.fn().mockResolvedValue(undefined),
        deleteItemPosition: jest.fn().mockResolvedValue(undefined),
        deleteAllItemPositions: jest.fn().mockResolvedValue(undefined),
        getItemPositions: jest.fn().mockResolvedValue([]),
      });

      await invokeHandler('sd:delete', mockEvent, 'test-sd');

      expect(mockSend).toHaveBeenCalledWith('smart_folder.updated', {
        sdId: 'test-sd',
        operation: 'delete',
        smartFolderId: 'sf-1',
      });
      expect(mockSend).toHaveBeenCalledWith('smart_folder.updated', {
        sdId: 'test-sd',
        operation: 'delete',
        smartFolderId: 'sf-2',
      });
    });
  });

  describe('sd:getCloudStoragePaths', () => {
    it('should return cloud storage paths object', async () => {
      const mockEvent = {} as any;
      const result = await invokeHandler('sd:getCloudStoragePaths', mockEvent);

      expect(result).toBeDefined();
      expect(typeof result).toBe('object');
      expect(Array.isArray(result)).toBe(false);
    });
  });

  describe('sd:setFolderIcon', () => {
    beforeEach(() => {
      mockExecFile.mockClear();
    });

    it('should invoke the set-folder-icon binary with folder and icon paths on macOS', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });

      // Binary found, then icon found
      mockFsAccess.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined);

      const mockEvent = {} as any;
      await invokeHandler('sd:setFolderIcon', mockEvent, nativePath('/path/to/sd'));

      expect(mockExecFile).toHaveBeenCalledWith(
        expect.stringContaining('set-folder-icon'),
        expect.arrayContaining([
          nativePath('/path/to/sd'),
          expect.stringContaining('sd-folder-icon'),
        ]),
        expect.any(Function)
      );

      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    });

    it('should skip gracefully on non-macOS (linux/windows handled separately)', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });

      const mockEvent = {} as any;
      // Should not throw
      await expect(
        invokeHandler('sd:setFolderIcon', mockEvent, nativePath('/path/to/sd'))
      ).resolves.not.toThrow();
      // execFile should NOT be called for macOS-specific path
      expect(mockExecFile).not.toHaveBeenCalledWith(
        expect.stringContaining('set-folder-icon'),
        expect.anything(),
        expect.anything()
      );

      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    });

    it('should skip gracefully when binary is not found', async () => {
      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });

      // Binary not found in either path
      mockFsAccess.mockRejectedValue({ code: 'ENOENT' });

      const mockEvent = {} as any;
      await expect(
        invokeHandler('sd:setFolderIcon', mockEvent, nativePath('/path/to/sd'))
      ).resolves.not.toThrow();
      expect(mockExecFile).not.toHaveBeenCalled();

      Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
    });
  });

  describe('sd:checkExistingSd', () => {
    beforeEach(() => {
      mockFsAccess.mockClear();
      mockFsAccess.mockRejectedValue({ code: 'ENOENT' });
    });

    it('should return true when folder has an SD_ID file', async () => {
      const mockEvent = {} as any;
      // SD_ID file exists
      mockFsAccess.mockResolvedValueOnce(undefined);

      const result = await invokeHandler('sd:checkExistingSd', mockEvent, '/some/folder');

      expect(result).toBe(true);
    });

    it('should return false when folder has no SD_ID or .sd-id file', async () => {
      const mockEvent = {} as any;
      // Both SD_ID and .sd-id missing
      mockFsAccess.mockRejectedValue({ code: 'ENOENT' });

      const result = await invokeHandler('sd:checkExistingSd', mockEvent, '/some/folder');

      expect(result).toBe(false);
    });
  });

  describe('sd:createNew', () => {
    beforeEach(() => {
      mockFsMkdir.mockClear();
      mockFsMkdir.mockResolvedValue(undefined);
    });

    it('should create a subdirectory and initialize it as an SD', async () => {
      const mockEvent = {} as any;
      mocks.database.createStorageDir.mockResolvedValue(undefined);

      await invokeHandler('sd:createNew', mockEvent, 'MyNotes', nativePath('/parent/dir'));

      expect(mockFsMkdir).toHaveBeenCalledWith(nativePath('/parent/dir/MyNotes'), {
        recursive: false,
      });
      expect(mocks.database.createStorageDir).toHaveBeenCalledWith(
        expect.any(String),
        'MyNotes',
        nativePath('/parent/dir/MyNotes')
      );
    });

    it('should reject names containing path separators', async () => {
      const mockEvent = {} as any;

      await expect(
        invokeHandler('sd:createNew', mockEvent, 'My/Notes', nativePath('/parent/dir'))
      ).rejects.toThrow(/invalid/i);

      expect(mockFsMkdir).not.toHaveBeenCalled();
    });

    it('should reject empty names', async () => {
      const mockEvent = {} as any;

      await expect(
        invokeHandler('sd:createNew', mockEvent, '  ', nativePath('/parent/dir'))
      ).rejects.toThrow(/invalid/i);

      expect(mockFsMkdir).not.toHaveBeenCalled();
    });

    it('should register existing directory when EEXIST occurs', async () => {
      const mockEvent = {} as any;
      const err = Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      mockFsMkdir.mockRejectedValueOnce(err);

      // Should succeed by registering the existing directory instead of throwing
      const result = await invokeHandler(
        'sd:createNew',
        mockEvent,
        'MyNotes',
        nativePath('/parent/dir')
      );
      expect(result).toBeTruthy();
    });

    it('should use parentPath directly when it is already an existing SD', async () => {
      const mockEvent = {} as any;
      mocks.database.getAllStorageDirs.mockResolvedValue([]);
      mocks.database.createStorageDir.mockResolvedValue(undefined);

      // Make fs.access resolve for SD_ID check (parentPath is an existing SD)
      mockFsAccess.mockResolvedValueOnce(undefined);

      await invokeHandler('sd:createNew', mockEvent, 'Work', nativePath('/existing/sd'));

      // Should NOT create a subdirectory
      expect(mockFsMkdir).not.toHaveBeenCalled();
      // Should register the parentPath directly, with the user's chosen name
      expect(mocks.database.createStorageDir).toHaveBeenCalledWith(
        expect.any(String),
        'Work',
        nativePath('/existing/sd')
      );
    });

    it('should throw a friendly error when parentPath SD is already registered in DB', async () => {
      const mockEvent = {} as any;
      const existingSdUuid = 'a1b2c3d4-e5f6-4a7b-8c9d-e0f1a2b3c4d5';

      // Write SD_ID file so migrateAndGetSdId reads the same EntityId
      const nodeFs = await import('../../../storage/node-fs-adapter');
      const adapter = new nodeFs.NodeFileSystemAdapter();
      await adapter.writeFile(
        nativePath('/existing/sd/SD_ID'),
        new TextEncoder().encode(existingSdUuid)
      );

      mocks.database.getAllStorageDirs.mockResolvedValue([
        {
          id: existingSdUuid,
          name: 'Old Name',
          path: nativePath('/existing/sd'),
          created: 1000,
          isActive: true,
        },
      ]);

      // Make fs.access resolve for SD_ID check (parentPath is an existing SD)
      mockFsAccess.mockResolvedValueOnce(undefined);

      await expect(
        invokeHandler('sd:createNew', mockEvent, 'Work', nativePath('/existing/sd'))
      ).rejects.toThrow('This Storage Space is already added');
    });

    it('should use combined path directly when parent+name is an existing SD', async () => {
      const mockEvent = {} as any;
      mocks.database.getAllStorageDirs.mockResolvedValue([]);
      mocks.database.createStorageDir.mockResolvedValue(undefined);

      // Parent is NOT an existing SD (SD_ID and .sd-id both missing)
      mockFsAccess
        .mockRejectedValueOnce({ code: 'ENOENT' }) // /parent/dir/SD_ID
        .mockRejectedValueOnce({ code: 'ENOENT' }) // /parent/dir/.sd-id
        // Combined path IS an existing SD
        .mockResolvedValueOnce(undefined); // /parent/dir/MyNotes/SD_ID

      await invokeHandler('sd:createNew', mockEvent, 'MyNotes', nativePath('/parent/dir'));

      // Should NOT create a subdirectory
      expect(mockFsMkdir).not.toHaveBeenCalled();
      // Should register the combined path directly
      expect(mocks.database.createStorageDir).toHaveBeenCalledWith(
        expect.any(String),
        'MyNotes',
        nativePath('/parent/dir/MyNotes')
      );
    });

    it('should throw when parent+name is an existing SD already registered by SD_ID', async () => {
      const mockEvent = {} as any;
      const existingSdUuid = 'b2c3d4e5-f6a7-4b8c-9d0e-f1a2b3c4d5e6';

      // Write SD_ID file so migrateAndGetSdId reads the matching EntityId
      const nodeFs = await import('../../../storage/node-fs-adapter');
      const adapter = new nodeFs.NodeFileSystemAdapter();
      await adapter.writeFile(
        nativePath('/parent/dir/MyNotes/SD_ID'),
        new TextEncoder().encode(existingSdUuid)
      );

      mocks.database.getAllStorageDirs.mockResolvedValue([
        {
          id: existingSdUuid,
          name: 'Old Name',
          path: '/other/path/to/same/sd',
          created: 1000,
          isActive: true,
        },
      ]);

      // Parent is NOT an existing SD
      mockFsAccess
        .mockRejectedValueOnce({ code: 'ENOENT' }) // /parent/dir/SD_ID
        .mockRejectedValueOnce({ code: 'ENOENT' }) // /parent/dir/.sd-id
        // Combined path IS an existing SD
        .mockResolvedValueOnce(undefined); // /parent/dir/MyNotes/SD_ID

      await expect(
        invokeHandler('sd:createNew', mockEvent, 'MyNotes', nativePath('/parent/dir'))
      ).rejects.toThrow('This Storage Space is already added');
    });

    it('should check SD_ID for duplicates in EEXIST case', async () => {
      const mockEvent = {} as any;
      const existingSdUuid = 'c3d4e5f6-a7b8-4c9d-0e1f-a2b3c4d5e6f7';
      const err = Object.assign(new Error('EEXIST'), { code: 'EEXIST' });
      mockFsMkdir.mockRejectedValueOnce(err);

      // Write SD_ID file so migrateAndGetSdId reads the matching EntityId
      const nodeFs = await import('../../../storage/node-fs-adapter');
      const adapter = new nodeFs.NodeFileSystemAdapter();
      await adapter.writeFile(
        nativePath('/parent/dir/MyNotes/SD_ID'),
        new TextEncoder().encode(existingSdUuid)
      );

      mocks.database.getAllStorageDirs.mockResolvedValue([
        {
          id: existingSdUuid,
          name: 'Existing',
          path: '/other/path',
          created: 1000,
          isActive: true,
        },
      ]);

      await expect(
        invokeHandler('sd:createNew', mockEvent, 'MyNotes', nativePath('/parent/dir'))
      ).rejects.toThrow('This Storage Space is already added');
    });
  });
});
