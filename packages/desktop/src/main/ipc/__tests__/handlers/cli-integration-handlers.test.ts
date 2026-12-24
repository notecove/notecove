/**
 * CLI Integration Handlers Tests
 *
 * Tests for CLI integration IPC handlers.
 * On macOS/Linux: wrapper-script-based install to ~/.local/bin.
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

// Mock wrapper script installer (used on macOS/Linux)
const mockIsWrapperInstalled = jest.fn().mockResolvedValue(false);
const mockInstallWrapper = jest.fn().mockResolvedValue({ success: true, alreadyInstalled: false });
const mockUninstallWrapper = jest.fn().mockResolvedValue({ success: true, wasInstalled: true });
const mockIsLocalBinInPath = jest.fn().mockReturnValue(true);

jest.mock('../../../cli-integration/symlink-installer', () => ({
  isWrapperInstalled: (...args: unknown[]) => mockIsWrapperInstalled(...args),
  installWrapper: (...args: unknown[]) => mockInstallWrapper(...args),
  uninstallWrapper: (...args: unknown[]) => mockUninstallWrapper(...args),
  isLocalBinInPath: (...args: unknown[]) => mockIsLocalBinInPath(...args),
}));

// Mock os.homedir so we get a stable path
jest.mock('os', () => ({
  ...jest.requireActual('os'),
  homedir: jest.fn().mockReturnValue('/home/testuser'),
}));

import { IPCHandlers } from '../../handlers';
import * as nodePath from 'path';

/** Converts a POSIX-style literal to the host path format (a no-op on macOS/Linux). */
const nativePath = (p: string): string => nodePath.normalize(p);

describe('CLI Integration Handlers (macOS/Linux — wrapper script path)', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  // These tests cover the macOS/Linux wrapper-script path, so pin the platform: the handler
  // branches on process.platform at call time and would take the Windows path on a Windows host.
  const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!;
  beforeAll(() => {
    Object.defineProperty(process, 'platform', { ...realPlatform, value: 'darwin' });
  });
  afterAll(() => {
    Object.defineProperty(process, 'platform', realPlatform);
  });

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();
    // Reset to defaults
    mockIsWrapperInstalled.mockResolvedValue(false);
    mockInstallWrapper.mockResolvedValue({ success: true, alreadyInstalled: false });
    mockUninstallWrapper.mockResolvedValue({ success: true, wasInstalled: true });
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

    it('returns installed=false when wrapper does not exist', async () => {
      mockIsWrapperInstalled.mockResolvedValue(false);
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installed).toBe(false);
    });

    it('returns installed=true when wrapper exists', async () => {
      mockIsWrapperInstalled.mockResolvedValue(true);
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installed).toBe(true);
    });

    it('returns installPath pointing to ~/.local/bin/notecove', async () => {
      const result = await invokeHandler<any>('cli:getStatus', mockEvent);
      expect(result.installPath).toBe(nativePath('/home/testuser/.local/bin/notecove'));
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
    it('calls installWrapper with the wrapper path and bundled script path', async () => {
      await invokeHandler<any>('cli:install', mockEvent);
      expect(mockInstallWrapper).toHaveBeenCalledWith(
        nativePath('/home/testuser/.local/bin/notecove'),
        expect.stringContaining('notecove') // bundled script path contains 'notecove'
      );
    });

    it('returns success=true on success', async () => {
      mockInstallWrapper.mockResolvedValue({ success: true });
      const result = await invokeHandler<any>('cli:install', mockEvent);
      expect(result.success).toBe(true);
    });

    it('returns success=false and error on failure', async () => {
      mockInstallWrapper.mockResolvedValue({ success: false, error: 'Permission denied' });
      const result = await invokeHandler<any>('cli:install', mockEvent);
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });
  });

  describe('cli:reinstall', () => {
    it('calls installWrapper with the wrapper path and bundled script path', async () => {
      await invokeHandler<any>('cli:reinstall', mockEvent);
      expect(mockInstallWrapper).toHaveBeenCalledWith(
        nativePath('/home/testuser/.local/bin/notecove'),
        expect.stringContaining('notecove') // bundled script path contains 'notecove'
      );
    });

    it('returns success=true on success, even when already installed', async () => {
      mockIsWrapperInstalled.mockResolvedValue(true);
      mockInstallWrapper.mockResolvedValue({ success: true });
      const result = await invokeHandler<any>('cli:reinstall', mockEvent);
      expect(result.success).toBe(true);
    });

    it('returns success=false and error on failure', async () => {
      mockInstallWrapper.mockResolvedValue({ success: false, error: 'Permission denied' });
      const result = await invokeHandler<any>('cli:reinstall', mockEvent);
      expect(result.success).toBe(false);
      expect(result.error).toBe('Permission denied');
    });
  });

  describe('cli:uninstall', () => {
    it('calls uninstallWrapper with the wrapper path', async () => {
      await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(mockUninstallWrapper).toHaveBeenCalledWith(
        nativePath('/home/testuser/.local/bin/notecove')
      );
    });

    it('returns success=true on success', async () => {
      mockUninstallWrapper.mockResolvedValue({ success: true, wasInstalled: true });
      const result = await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(result.success).toBe(true);
    });

    it('returns success=false and error on failure', async () => {
      mockUninstallWrapper.mockResolvedValue({ success: false, error: 'Not managed by NoteCove' });
      const result = await invokeHandler<any>('cli:uninstall', mockEvent);
      expect(result.success).toBe(false);
      expect(result.error).toBe('Not managed by NoteCove');
    });
  });
});
