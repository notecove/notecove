import { createShowCommand } from '../show';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('folder show command', () => {
  let showCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    showCommand = createShowCommand();

    mockClient = {
      getFolder: jest.fn(),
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

  it('should show folder details', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'My Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'My Folder',
        noteCount: 5,
        taskCount: 3,
        childCount: 2,
        children: [
          { id: 'child-1', name: 'Child 1', order: 0 },
          { id: 'child-2', name: 'Child 2', order: 1 },
        ],
      },
    });

    await showCommand.parseAsync(['node', 'test', 'folder-123']);

    expect(mockClient.getFolder).toHaveBeenCalledWith('folder-123');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('My Folder'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('5'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('3'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Child 1'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Child 2'));
  });

  it('should output JSON when --json flag is used', async () => {
    const folderData = {
      id: 'folder-456',
      name: 'JSON Folder',
      parentId: null,
      sdId: 'sd-1',
      path: 'JSON Folder',
      order: 0,
      deleted: false,
      noteCount: 0,
      taskCount: 0,
      childCount: 0,
      children: [],
    };

    mockClient.getFolder.mockResolvedValue({ folder: folderData });

    await showCommand.parseAsync(['node', 'test', 'folder-456', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "folder-456"'));
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema including the children array', async () => {
      await showCommand.parseAsync(['node', 'test', 'folder-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('noteCount');
      expect(printed.properties).toHaveProperty('children');
      expect(printed.properties.children.items.additionalProperties).toBe(false);
    });
  });

  it('should show parent ID when present', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-789',
        name: 'Child Folder',
        parentId: 'parent-123',
        sdId: 'sd-1',
        path: 'Parent/Child Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });

    await showCommand.parseAsync(['node', 'test', 'folder-789']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('parent-123'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Parent/Child Folder'));
  });

  it('should handle errors gracefully', async () => {
    mockClient.getFolder.mockRejectedValue(new Error('Folder not found'));

    await expect(showCommand.parseAsync(['node', 'test', 'folder-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Folder not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
