/**
 * Tests for `notecove init` command, focused on --config option behavior.
 */
import fs from 'fs';
import path from 'path';
import os from 'os';
import { Readable } from 'stream';
import { createInitCommand } from '../init';
import type { Command } from 'commander';
import { setExplicitConfigPath, resetExplicitConfigPath } from '../../config/notecove-file';

jest.mock('../../config/notecove-file', () => {
  const actual = jest.requireActual<typeof import('../../config/notecove-file')>(
    '../../config/notecove-file'
  );
  return {
    ...actual,
    findNotecoveConfig: jest.fn().mockReturnValue(null),
    writeNotecoveConfig: jest.fn().mockReturnValue('/mocked/path/.notecove'),
  };
});

jest.mock('@notecove/shared/constants/instance-registry', () => ({
  listInstances: jest.fn(),
  isInstanceAlive: jest.fn(),
}));

const requestCLIAccessMock = jest.fn().mockResolvedValue({
  approved: true,
  sharedSecret: 'test-secret',
  resolvedScope: undefined,
});

jest.mock('../../client/api-client', () => ({
  APIClient: jest.fn().mockImplementation(() => ({
    requestCLIAccess: requestCLIAccessMock,
  })),
}));

import * as instanceRegistry from '@notecove/shared/constants/instance-registry';
import * as notecoveFile from '../../config/notecove-file';

const mockInstance = {
  instanceId: 'abc123',
  profileId: 'test-profile',
  profileName: 'Test Profile',
  pid: 1234,
  socketPath: '/tmp/test.sock',
  startedAt: Date.now(),
  version: '1.0.0',
};

describe('init command --config option', () => {
  let initCommand: Command;
  let tempDir: string;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    initCommand = createInitCommand();
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'notecove-init-test-'));
    tempDir = fs.realpathSync(tempDir);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });

    (instanceRegistry.listInstances as jest.Mock).mockResolvedValue([mockInstance]);
    (instanceRegistry.isInstanceAlive as jest.Mock).mockReturnValue(true);
    (notecoveFile.writeNotecoveConfig as jest.Mock).mockReturnValue('/mocked/path/.notecove');
    (notecoveFile.findNotecoveConfig as jest.Mock).mockReturnValue(null);
  });

  afterEach(() => {
    resetExplicitConfigPath();
    jest.clearAllMocks();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('should error when both --config and --global are passed', async () => {
    setExplicitConfigPath(path.join(tempDir, '.notecove'));

    await expect(
      initCommand.parseAsync(['--profile', 'test-profile', '--tasks-project', 'TEST', '--global'], {
        from: 'user',
      })
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('--config and --global'));
  });

  it('should write config to dirname of --config path', async () => {
    const configDir = path.join(tempDir, 'custom', 'config');
    const configPath = path.join(configDir, '.notecove');
    setExplicitConfigPath(configPath);

    await initCommand.parseAsync(['--profile', 'test-profile', '--tasks-project', 'TEST'], {
      from: 'user',
    });

    expect(notecoveFile.writeNotecoveConfig).toHaveBeenCalledWith(
      configDir,
      expect.objectContaining({ version: 2, profileId: 'test-profile' })
    );
  });

  it('should create parent directories when writing to --config path', async () => {
    const configDir = path.join(tempDir, 'nested', 'dir', 'config');
    const configPath = path.join(configDir, '.notecove');
    // configDir does NOT exist yet
    expect(fs.existsSync(configDir)).toBe(false);
    setExplicitConfigPath(configPath);

    await initCommand.parseAsync(['--profile', 'test-profile', '--tasks-project', 'TEST'], {
      from: 'user',
    });

    // Parent dirs should have been created
    expect(fs.existsSync(configDir)).toBe(true);
  });

  it('should forward --token to requestCLIAccess (headless pre-shared-token auth)', async () => {
    await initCommand.parseAsync(
      ['--profile', 'test-profile', '--tasks-project', 'TEST', '--token', 'preshared-abc'],
      { from: 'user' }
    );

    expect(requestCLIAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'preshared-abc' })
    );
  });

  it('should omit token from requestCLIAccess when --token is not passed', async () => {
    await initCommand.parseAsync(['--profile', 'test-profile', '--tasks-project', 'TEST'], {
      from: 'user',
    });

    const call = requestCLIAccessMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(call.token).toBeUndefined();
  });

  it('should forward the contents of --token-file to requestCLIAccess', async () => {
    const tokenFilePath = path.join(tempDir, 'cli-auth-token');
    fs.writeFileSync(tokenFilePath, 'preshared-from-file\n');

    await initCommand.parseAsync(
      ['--profile', 'test-profile', '--tasks-project', 'TEST', '--token-file', tokenFilePath],
      { from: 'user' }
    );

    expect(requestCLIAccessMock).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'preshared-from-file' })
    );
  });

  it('should error when both --token and --token-file are passed', async () => {
    const tokenFilePath = path.join(tempDir, 'cli-auth-token');
    fs.writeFileSync(tokenFilePath, 'preshared-from-file');

    await expect(
      initCommand.parseAsync(
        [
          '--profile',
          'test-profile',
          '--tasks-project',
          'TEST',
          '--token',
          'preshared-abc',
          '--token-file',
          tokenFilePath,
        ],
        { from: 'user' }
      )
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('--token and --token-file')
    );
  });

  it('should error with a helpful message when --token-file does not exist', async () => {
    const missingPath = path.join(tempDir, 'does-not-exist');

    await expect(
      initCommand.parseAsync(
        ['--profile', 'test-profile', '--tasks-project', 'TEST', '--token-file', missingPath],
        { from: 'user' }
      )
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining(missingPath));
  });

  it('should forward the contents of --token-file - (stdin) to requestCLIAccess', async () => {
    const originalStdin = process.stdin;
    const fakeStdin = Readable.from(['preshared-from-stdin\n']);
    Object.defineProperty(process, 'stdin', { value: fakeStdin, configurable: true });

    try {
      await initCommand.parseAsync(
        ['--profile', 'test-profile', '--tasks-project', 'TEST', '--token-file', '-'],
        { from: 'user' }
      );

      expect(requestCLIAccessMock).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'preshared-from-stdin' })
      );
    } finally {
      Object.defineProperty(process, 'stdin', { value: originalStdin, configurable: true });
    }
  });

  it('should write to CWD when no --config or --global', async () => {
    // No explicit config path set
    const originalCwd = process.cwd();
    process.chdir(tempDir);
    try {
      await initCommand.parseAsync(['--profile', 'test-profile', '--tasks-project', 'TEST'], {
        from: 'user',
      });

      expect(notecoveFile.writeNotecoveConfig).toHaveBeenCalledWith(
        tempDir,
        expect.objectContaining({ version: 2 })
      );
    } finally {
      process.chdir(originalCwd);
    }
  });
});
