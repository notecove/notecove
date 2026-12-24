import { createMoveCommand } from '../move';
import * as utils from '../../../utils/index';
import { ApiError } from '../../../client/api-client';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('folder move command', () => {
  let moveCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    moveCommand = createMoveCommand();

    mockClient = {
      moveFolder: jest.fn(),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'allowlist', allowedSlugs: ['TEST'] },
          storage: { mode: 'none' },
        },
        sharedSecret: 'secret',
        projectSlugPrefix: 'TEST',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);

    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    processExitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  it('should move folder to a new parent successfully', async () => {
    mockClient.moveFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'My Folder',
        parentId: 'parent-456',
        sdId: 'sd-1',
        path: 'Parent/My Folder',
      },
    });

    await moveCommand.parseAsync(['node', 'test', 'folder-123', 'parent-456']);

    expect(mockClient.moveFolder).toHaveBeenCalledWith('folder-123', 'parent-456');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Folder moved'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Parent/My Folder'));
  });

  it('should move folder to root when parent-id is "root"', async () => {
    mockClient.moveFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'My Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'My Folder',
      },
    });

    await moveCommand.parseAsync(['node', 'test', 'folder-123', 'root']);

    expect(mockClient.moveFolder).toHaveBeenCalledWith('folder-123', null);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Folder moved'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('My Folder'));
  });

  it('should output JSON when --json flag is used', async () => {
    mockClient.moveFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'My Folder',
        parentId: 'parent-456',
        sdId: 'sd-1',
        order: 0,
        deleted: false,
        path: 'Parent/My Folder',
      },
    });

    await moveCommand.parseAsync(['node', 'test', 'folder-123', 'parent-456', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"name": "My Folder"'));
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('"path": "Parent/My Folder"')
    );
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema without note/task/child counts', async () => {
      await moveCommand.parseAsync(['node', 'test', 'folder-123', 'parent-456', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('order');
      expect(printed.properties).toHaveProperty('deleted');
      expect(printed.properties).not.toHaveProperty('noteCount');
      expect(printed.properties).not.toHaveProperty('children');
      expect(mockClient.moveFolder).not.toHaveBeenCalled();
    });
  });

  it('should handle folder not found error', async () => {
    mockClient.moveFolder.mockRejectedValue(new Error('Folder not-found not found'));

    await expect(
      moveCommand.parseAsync(['node', 'test', 'not-found', 'parent-456'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('not found')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle cross-SD error with SD names in context', async () => {
    const context =
      '  Source SD: notecove-20260409\n  Target SD: Desktop Only\n' +
      "Use 'folder create' + 'note edit --folder' to migrate contents manually.";
    mockClient.moveFolder.mockRejectedValue(
      new ApiError('Cannot move folder across storage directory boundaries.', context)
    );

    await expect(
      moveCommand.parseAsync(['node', 'test', 'folder-123', 'other-sd-folder'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('storage directory boundaries')
    );
    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Source SD'));
  });

  it('should handle cross-SD ApiError without context', async () => {
    mockClient.moveFolder.mockRejectedValue(
      new ApiError('Cannot move folder across storage directory boundaries.')
    );

    await expect(
      moveCommand.parseAsync(['node', 'test', 'folder-123', 'other-sd-folder'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('storage directory boundaries')
    );
  });

  it('should handle circular reference error', async () => {
    mockClient.moveFolder.mockRejectedValue(
      new Error('Cannot move folder to be its own descendant')
    );

    await expect(
      moveCommand.parseAsync(['node', 'test', 'folder-123', 'child-of-123'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('descendant')
    );
  });

  it('should handle name conflict error', async () => {
    mockClient.moveFolder.mockRejectedValue(
      new Error('A folder named "My Folder" already exists in the target location')
    );

    await expect(
      moveCommand.parseAsync(['node', 'test', 'folder-123', 'parent-456'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('already exists')
    );
  });
});
