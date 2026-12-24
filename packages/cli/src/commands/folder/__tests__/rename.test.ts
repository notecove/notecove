import { createRenameCommand } from '../rename';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('folder rename command', () => {
  let renameCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    renameCommand = createRenameCommand();

    mockClient = {
      renameFolder: jest.fn(),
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

  it('should rename folder successfully', async () => {
    mockClient.renameFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'New Name',
        parentId: null,
        sdId: 'sd-1',
        path: 'New Name',
      },
    });

    await renameCommand.parseAsync(['node', 'test', 'folder-123', 'New Name']);

    expect(mockClient.renameFolder).toHaveBeenCalledWith('folder-123', 'New Name');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('renamed successfully'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('New Name'));
  });

  it('should output JSON when --json flag is used', async () => {
    mockClient.renameFolder.mockResolvedValue({
      folder: {
        id: 'folder-456',
        name: 'Renamed',
        parentId: null,
        sdId: 'sd-1',
        order: 0,
        deleted: false,
        path: 'Renamed',
      },
    });

    await renameCommand.parseAsync(['node', 'test', 'folder-456', 'Renamed', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"name": "Renamed"'));
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema without note/task/child counts', async () => {
      await renameCommand.parseAsync(['node', 'test', 'folder-456', 'Renamed', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('order');
      expect(printed.properties).toHaveProperty('deleted');
      expect(printed.properties).not.toHaveProperty('noteCount');
      expect(printed.properties).not.toHaveProperty('children');
      expect(mockClient.renameFolder).not.toHaveBeenCalled();
    });
  });

  it('should handle name conflict errors', async () => {
    mockClient.renameFolder.mockRejectedValue(
      new Error('A folder named "Existing" already exists in this location')
    );

    await expect(
      renameCommand.parseAsync(['node', 'test', 'folder-789', 'Existing'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('already exists')
    );
  });

  it('should handle not found errors', async () => {
    mockClient.renameFolder.mockRejectedValue(new Error('Folder not found'));

    await expect(
      renameCommand.parseAsync(['node', 'test', 'folder-404', 'New Name'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Folder not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
