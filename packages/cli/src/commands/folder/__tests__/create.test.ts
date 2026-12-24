import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('folder create command', () => {
  let createCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    createCommand = createCreateCommand();

    mockClient = {
      createFolder: jest.fn(),
      listFolders: jest.fn(),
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

  it('should create folder with explicit --sd', async () => {
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'new-folder-id',
        name: 'New Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'New Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync(['node', 'test', 'New Folder', '--sd', 'sd-1']);

    expect(mockClient.createFolder).toHaveBeenCalledWith({
      name: 'New Folder',
      parentId: null,
      sdId: 'sd-1',
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('created successfully'));
  });

  it('should auto-detect SD when only one exists', async () => {
    mockClient.listFolders.mockResolvedValue({
      folders: [{ sdId: 'auto-sd', sdName: 'Auto SD', folders: [] }],
    });
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'auto-folder',
        name: 'Auto Folder',
        parentId: null,
        sdId: 'auto-sd',
        path: 'Auto Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync(['node', 'test', 'Auto Folder']);

    expect(mockClient.createFolder).toHaveBeenCalledWith({
      name: 'Auto Folder',
      parentId: null,
      sdId: 'auto-sd',
    });
  });

  it('should error when multiple SDs and no --sd specified', async () => {
    mockClient.listFolders.mockResolvedValue({
      folders: [
        { sdId: 'sd-1', sdName: 'SD 1', folders: [] },
        { sdId: 'sd-2', sdName: 'SD 2', folders: [] },
      ],
    });

    await expect(createCommand.parseAsync(['node', 'test', 'My Folder'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything());
  });

  it('should create folder with parent', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'parent-id',
        name: 'Parent',
        parentId: null,
        sdId: 'sd-1',
        path: 'Parent',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        order: 0,
        deleted: false,
        children: [],
      },
    });
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'child-folder',
        name: 'Child',
        parentId: 'parent-id',
        sdId: 'sd-1',
        path: 'Parent/Child',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync([
      'node',
      'test',
      'Child',
      '--parent',
      'parent-id',
      '--sd',
      'sd-1',
    ]);

    expect(mockClient.createFolder).toHaveBeenCalledWith({
      name: 'Child',
      parentId: 'parent-id',
      sdId: 'sd-1',
    });
  });

  it('should output JSON when --json flag is used', async () => {
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'json-folder',
        name: 'JSON Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'JSON Folder',
        order: 0,
        deleted: false,
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync(['node', 'test', 'JSON Folder', '--sd', 'sd-1', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "json-folder"'));
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for a single folder, no children field', async () => {
      await createCommand.parseAsync(['node', 'test', 'Unused', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('noteCount');
      expect(printed.properties).not.toHaveProperty('children');
      expect(mockClient.createFolder).not.toHaveBeenCalled();
    });
  });

  it('should handle creation errors', async () => {
    mockClient.createFolder.mockRejectedValue(
      new Error('A folder named "Existing" already exists in this location')
    );

    await expect(
      createCommand.parseAsync(['node', 'test', 'Existing', '--sd', 'sd-1'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.stringContaining('already exists')
    );
  });

  it('should derive sdId from parent folder when --parent given without --sd', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'parent-id',
        name: 'Parent',
        parentId: null,
        sdId: 'parent-sd',
        path: 'Parent',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        order: 0,
        deleted: false,
        children: [],
      },
    });
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'child-id',
        name: 'Child',
        parentId: 'parent-id',
        sdId: 'parent-sd',
        path: 'Parent/Child',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync(['node', 'test', 'Child', '--parent', 'parent-id']);

    expect(mockClient.getFolder).toHaveBeenCalledWith('parent-id');
    expect(mockClient.createFolder).toHaveBeenCalledWith({
      name: 'Child',
      parentId: 'parent-id',
      sdId: 'parent-sd',
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('created successfully'));
  });

  it('should succeed when --parent and matching --sd are both given', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'parent-id',
        name: 'Parent',
        parentId: null,
        sdId: 'sd-1',
        path: 'Parent',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        order: 0,
        deleted: false,
        children: [],
      },
    });
    mockClient.createFolder.mockResolvedValue({
      folder: {
        id: 'child-id',
        name: 'Child',
        parentId: 'parent-id',
        sdId: 'sd-1',
        path: 'Parent/Child',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
      },
    });

    await createCommand.parseAsync([
      'node',
      'test',
      'Child',
      '--parent',
      'parent-id',
      '--sd',
      'sd-1',
    ]);

    expect(mockClient.getFolder).toHaveBeenCalledWith('parent-id');
    expect(mockClient.createFolder).toHaveBeenCalledWith({
      name: 'Child',
      parentId: 'parent-id',
      sdId: 'sd-1',
    });
  });

  it('should error when --sd does not match parent folder sdId', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'parent-id',
        name: 'Parent',
        parentId: null,
        sdId: 'sd-1',
        path: 'Parent',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        order: 0,
        deleted: false,
        children: [],
      },
    });

    await expect(
      createCommand.parseAsync([
        'node',
        'test',
        'Child',
        '--parent',
        'parent-id',
        '--sd',
        'sd-wrong',
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('sd-1'));
    expect(mockClient.createFolder).not.toHaveBeenCalled();
  });

  it('should error when getFolder fails during parent lookup', async () => {
    mockClient.getFolder.mockRejectedValue(new Error('Folder not found'));

    await expect(
      createCommand.parseAsync(['node', 'test', 'Child', '--parent', 'nonexistent-id'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalled();
    expect(mockClient.createFolder).not.toHaveBeenCalled();
  });
});
