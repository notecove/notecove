/**
 * CLI Integration Handlers Tests
 *
 * Tests for CLI shell integration IPC handlers.
 * Uses HandlerContext via IPCHandlers, but the handlers mostly delegate
 * to shell-detection, shell-config, and shell-modifier modules.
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

// Mock shell detection
const mockGetAvailableShells = jest.fn();
const mockGetShellConfigPath = jest.fn();

jest.mock('../../../cli-integration/shell-detection', () => ({
  ShellType: {
    Bash: 'bash',
    Zsh: 'zsh',
    Fish: 'fish',
    PowerShell: 'powershell',
  },
  getAvailableShells: (...args: unknown[]) => mockGetAvailableShells(...args),
  getShellConfigPath: (...args: unknown[]) => mockGetShellConfigPath(...args),
}));

// Mock shell config generators
const mockGenerateBashZshConfig = jest.fn().mockReturnValue('# bash/zsh config');
const mockGenerateFishConfig = jest.fn().mockReturnValue('# fish config');
const mockGeneratePowerShellConfig = jest.fn().mockReturnValue('# powershell config');
const mockGetCliPathForPlatform = jest.fn().mockReturnValue('/mock/cli/cli.cjs');
const mockGetCliDirForPlatform = jest.fn().mockReturnValue('/mock/cli');
const mockGetElectronBinaryPathForPlatform = jest
  .fn()
  .mockReturnValue('/mock/NoteCove.app/Contents/MacOS/NoteCove');

jest.mock('../../../cli-integration/shell-config', () => ({
  generateBashZshConfig: (...args: unknown[]) => mockGenerateBashZshConfig(...args),
  generateFishConfig: (...args: unknown[]) => mockGenerateFishConfig(...args),
  generatePowerShellConfig: (...args: unknown[]) => mockGeneratePowerShellConfig(...args),
  getCliPathForPlatform: (...args: unknown[]) => mockGetCliPathForPlatform(...args),
  getCliDirForPlatform: (...args: unknown[]) => mockGetCliDirForPlatform(...args),
  getElectronBinaryPathForPlatform: (...args: unknown[]) =>
    mockGetElectronBinaryPathForPlatform(...args),
}));

// Mock shell modifier
const mockInstallCliConfig = jest.fn();
const mockUninstallCliConfig = jest.fn();

jest.mock('../../../cli-integration/shell-modifier', () => ({
  installCliConfig: (...args: unknown[]) => mockInstallCliConfig(...args),
  uninstallCliConfig: (...args: unknown[]) => mockUninstallCliConfig(...args),
}));

import { IPCHandlers } from '../../handlers';

describe('CLI Integration Handlers', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  const mockEvent = createMockEvent();

  beforeEach(async () => {
    resetUuidCounter();
    jest.clearAllMocks();

    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  describe('cli:getStatus', () => {
    it('returns CLI status with shell info', async () => {
      mockGetAvailableShells.mockResolvedValue([
        { shell: 'bash', available: true, installed: true, configPath: '/home/.bashrc' },
        { shell: 'zsh', available: true, installed: false, configPath: '/home/.zshrc' },
      ]);

      const result = await invokeHandler<any>('cli:getStatus', mockEvent);

      expect(result.installed).toBe(true);
      expect(result.shells).toHaveLength(2);
      expect(result.cliPath).toBe('/mock/cli/cli.cjs');
      expect(result.cliExists).toBe(true);
      expect(result.version).toBe('1.2.3');
    });

    it('returns installed=false when no shell has CLI installed', async () => {
      mockGetAvailableShells.mockResolvedValue([
        { shell: 'bash', available: true, installed: false, configPath: '/home/.bashrc' },
      ]);

      const result = await invokeHandler<any>('cli:getStatus', mockEvent);

      expect(result.installed).toBe(false);
    });
  });

  describe('cli:getShells', () => {
    it('returns available shells', async () => {
      const shells = [
        { shell: 'bash', available: true, installed: false, configPath: '/home/.bashrc' },
      ];
      mockGetAvailableShells.mockResolvedValue(shells);

      const result = await invokeHandler('cli:getShells', mockEvent);

      expect(result).toEqual(shells);
    });
  });

  describe('cli:install', () => {
    it('installs CLI in specified shells', async () => {
      mockGetShellConfigPath.mockReturnValue('/home/.bashrc');
      mockInstallCliConfig.mockResolvedValue({
        success: true,
        backupPath: '/home/.bashrc.bak',
      });

      const result = await invokeHandler<any>('cli:install', mockEvent, ['bash']);

      expect(result.success).toBe(true);
      expect(result.results).toHaveLength(1);
      expect(result.results[0].shell).toBe('bash');
      expect(result.results[0].success).toBe(true);
      expect(result.results[0].backupPath).toBe('/home/.bashrc.bak');
    });

    it('handles per-shell errors independently', async () => {
      mockGetShellConfigPath.mockReturnValueOnce('/home/.bashrc').mockReturnValueOnce(null);

      mockInstallCliConfig.mockResolvedValue({ success: true });

      const result = await invokeHandler<any>('cli:install', mockEvent, ['bash', 'fish']);

      expect(result.success).toBe(true); // At least one succeeded
      expect(result.results).toHaveLength(2);
      expect(result.results[0].success).toBe(true);
      expect(result.results[1].success).toBe(false);
      expect(result.results[1].error).toContain('not available');
    });

    it('returns success=false when all shells fail', async () => {
      mockGetShellConfigPath.mockReturnValue(null);

      const result = await invokeHandler<any>('cli:install', mockEvent, ['bash']);

      expect(result.success).toBe(false);
    });
  });

  describe('cli:uninstall', () => {
    it('uninstalls CLI from specified shells', async () => {
      mockGetShellConfigPath.mockReturnValue('/home/.bashrc');
      mockUninstallCliConfig.mockResolvedValue({
        success: true,
        wasInstalled: true,
      });

      const result = await invokeHandler<any>('cli:uninstall', mockEvent, ['bash']);

      expect(result.success).toBe(true);
      expect(result.results[0].shell).toBe('bash');
      expect(result.results[0].wasInstalled).toBe(true);
    });

    it('handles unavailable shells', async () => {
      mockGetShellConfigPath.mockReturnValue(null);

      const result = await invokeHandler<any>('cli:uninstall', mockEvent, ['powershell']);

      expect(result.success).toBe(false);
      expect(result.results[0].error).toContain('not available');
    });
  });

  describe('cli:getConfig', () => {
    it('returns config preview for bash/zsh', async () => {
      const result = await invokeHandler<any>('cli:getConfig', mockEvent, 'bash');

      expect(result.config).toBe('# bash/zsh config');
      expect(result.cliPath).toBe('/mock/cli/cli.cjs');
      expect(mockGenerateBashZshConfig).toHaveBeenCalledWith('/mock/cli');
    });

    it('returns config preview for fish', async () => {
      const result = await invokeHandler<any>('cli:getConfig', mockEvent, 'fish');

      expect(result.config).toBe('# fish config');
      expect(mockGenerateFishConfig).toHaveBeenCalledWith('/mock/cli');
    });

    it('returns config preview for powershell', async () => {
      const result = await invokeHandler<any>('cli:getConfig', mockEvent, 'powershell');

      expect(result.config).toBe('# powershell config');
      expect(mockGeneratePowerShellConfig).toHaveBeenCalledWith(
        '/mock/cli/cli.cjs',
        '/mock/NoteCove.app/Contents/MacOS/NoteCove'
      );
    });
  });
});
