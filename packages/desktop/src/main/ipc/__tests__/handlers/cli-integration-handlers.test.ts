/**
 * CLI Integration Handlers Tests
 *
 * Tests for CLI integration IPC handlers.
 * On macOS/Linux: symlink-based install to ~/.local/bin.
 * On Windows: shell-config-based install (not tested here as tests run on macOS/Linux).
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  createMockEvent,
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
    getPath: jest.fn((name: string) => `/mock/${name}`),
    getAppPath: jest.fn(() => '/mock/app'),
    getVersion: jest.fn(() => '1.2.3'),
    isPackaged: false,
  },
}));
/* eslint-enable @typescript-eslint/no-require-imports */

jest.mock('crypto', () => ({
  ...jest.requireActual('crypto'),
  randomUUID: jest.fn(() => {
    const { nextUuid } = require('./test-utils'); // eslint-disable-line @typescript-eslint/no-require-imports
    return nextUuid();
  }),
}));

jest.mock('uuid', () => ({
  v4: jest.fn(() => {
    const { nextUuid } = require('./test-utils'); // eslint-disable-line @typescript-eslint/no-require-imports
    return nextUuid();
  }),
}));

jest.mock('fs/promises', () => ({
  readdir: jest.fn().mockResolvedValue([]),
  readFile: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  writeFile: jest.fn().mockResolvedValue(undefined),
  unlink: jest.fn().mockResolvedValue(undefined),
  mkdir: jest.fn().mockResolvedValue(undefined),
  access: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  lstat: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  readlink: jest.fn().mockRejectedValue({ code: 'ENOENT' }),
  symlink: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(true),
}));

jest.mock('../../../storage/node-fs-adapter', () => ({
  NodeFileSystemAdapter: jest.fn().mockImplementation(() => ({
    exists: jest.fn().mockResolvedValue(false),
    mkdir: jest.fn().mockResolvedValue(undefined),
    readFile: jest.fn().mockRejectedValue(new Error('ENOENT')),
    writeFile: jest.fn().mockResolvedValue(undefined),
    deleteFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue([]),
    listDirectories: jest.fn().mockResolvedValue([]),
  })),
}));

// Mock symlink installer (used on macOS/Linux)
const mockIsSymlinkInstalled = jest.fn().mockResolvedValue(false);
const mockInstallSymlink = jest.fn().mockResolvedValue({ success: true, alreadyInstalled: false });
const mockUninstallSymlink = jest.fn().mockResolvedValue({ success: true, wasInstalled: true });
const mockIsLocalBinInPath = jest.fn().mockReturnValue(true);

jest.mock('../../../cli-integration/symlink-installer', () => ({
  isSymlinkInstalled: (...args: unknown[]) => mockIsSymlinkInstalled(...args),
  installSymlink: (...args: unknown[]) => mockInstallSymlink(...args),
  uninstallSymlink: (...args: unknown[]) => mockUninstallSymlink(...args),
  isLocalBinInPath: (...args: unknown[]) => mockIsLocalBinInPath(...args),
}));

// Mock os.homedir so we get a stable path
jest.mock('os', () => ({
  ...jest.requireActual('os'),
  homedir: jest.fn().mockReturnValue('/home/testuser'),
}));

import { IPCHandlers } from '../../handlers';

describe('CLI Integration Handlers (macOS/Linux — symlink path)', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();
    // Reset to defaults
    mockIsSymlinkInstalled.mockResolvedValue(false);
    mockInstallSymlink.mockResolvedValue({ success: true, alreadyInstalled: false });
    mockUninstallSymlink.mockResolvedValue({ success: true, wasInstalled: true });
    mockIsLocalBinInPath.mockReturnValue(true);

    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('cli:getStatus', () => {
    it('returns platform field', async () => {
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.platform).toBe(process.platform);
    });

    it('returns installed=false when symlink does not exist', async () => {
      mockIsSymlinkInstalled.mockResolvedValue(false);
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installed).toBe(false);
    });

    it('returns installed=true when symlink exists', async () => {
      mockIsSymlinkInstalled.mockResolvedValue(true);
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installed).toBe(true);
    });

    it('returns installPath pointing to ~/.local/bin/notecove', async () => {
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installPath).toBe('/home/testuser/.local/bin/notecove');
    });

    it('returns localBinInPath from isLocalBinInPath', async () => {
      mockIsLocalBinInPath.mockReturnValue(false);
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.localBinInPath).toBe(false);
    });

    it('returns version from app.getVersion()', async () => {
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.version).toBe('1.2.3');
    });

    it('returns cliExists=true when bundled CLI exists on disk', async () => {
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.cliExists).toBe(true); // fs.existsSync mocked to return true
    });
  });

  describe('cli:install', () => {
    it('calls installSymlink with the symlink path and bundled script path', async () => {
      await invokeHandler<any>('cli:install', mockEvent);
      expect(mockInstallSymlink).toHaveBeenCalledWith(
        '/home/testuser/.local/bin/notecove',
        expect.stringContaining('notecove') // bundled script path contains 'notecove'
      );
    });

    it('returns success=true on success', async () => {
      mockInstallSymlink.mockResolvedValue({ success: true });
      const result = await invokeHandler<any>('cli:install', mockEvent);
      expect(result.success).toBe(true);
    });

    it('returns success=false and error on failure', async () => {
      mockInstallSymlink.mockResolvedValue({ success: false, error: 'Permission denied' });
      const result = await invokeHandler<any>('cli:install', mockEvent);
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });
  });

  describe('cli:uninstall', () => {
    it('calls uninstallSymlink with the symlink path', async () => {
      await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(mockUninstallSymlink).toHaveBeenCalledWith('/home/testuser/.local/bin/notecove');
    });

    it('returns success=true on success', async () => {
      mockUninstallSymlink.mockResolvedValue({ success: true, wasInstalled: true });
      const result = await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(result.success).toBe(true);
    });

    it('returns success=false and error on failure', async () => {
      mockUninstallSymlink.mockResolvedValue({ success: false, error: 'Not a symlink' });
      const result = await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(result.success).toBe(false);
      expect(result.error).toBe('Not a symlink');
    });
  });
});
