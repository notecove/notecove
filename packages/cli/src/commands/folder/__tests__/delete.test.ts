import { createDeleteCommand } from '../delete';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';
import readline from 'readline';
import { createMockAPIClient, createMockReadlineInterface } from '../../../__tests__/test-utils';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

jest.mock('readline');

describe('folder delete command', () => {
  let deleteCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let mockRlInterface: jest.Mocked<readline.Interface>;

  beforeEach(() => {
    // Simulate TTY so interactive prompts are shown by default
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });

    deleteCommand = createDeleteCommand();

    mockClient = createMockAPIClient({
      getFolder: jest.fn(),
      deleteFolder: jest.fn(),
    });

    mockRlInterface = createMockReadlineInterface();

    (readline.createInterface as jest.Mock).mockReturnValue(mockRlInterface);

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
    Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  });

  it('should delete folder with confirmation (yes)', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-123',
        name: 'Delete Me',
        parentId: null,
        sdId: 'sd-1',
        path: 'Delete Me',
        noteCount: 2,
        taskCount: 1,
        childCount: 0,
        children: [],
      },
    });
    mockClient.deleteFolder.mockResolvedValue({ success: true });

    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('y');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'folder-123']);

    expect(mockClient.getFolder).toHaveBeenCalledWith('folder-123');
    expect(mockClient.deleteFolder).toHaveBeenCalledWith('folder-123', { recursive: undefined });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('deleted successfully'));
  });

  it('should cancel deletion when user says no', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-456',
        name: 'Safe Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'Safe Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });

    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('n');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'folder-456']);

    expect(mockClient.deleteFolder).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Deletion cancelled'));
  });

  it('should delete without confirmation when --force flag is used', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-force',
        name: 'Force Delete',
        parentId: null,
        sdId: 'sd-1',
        path: 'Force Delete',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });
    mockClient.deleteFolder.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'folder-force', '--force']);

    expect(mockRlInterface.question).not.toHaveBeenCalled();
    expect(mockClient.deleteFolder).toHaveBeenCalledWith('folder-force', {
      recursive: undefined,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('deleted successfully'));
  });

  it('should pass recursive flag when --recursive is used', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-recursive',
        name: 'Recursive Delete',
        parentId: null,
        sdId: 'sd-1',
        path: 'Recursive Delete',
        noteCount: 5,
        taskCount: 3,
        childCount: 4,
        children: [],
      },
    });
    mockClient.deleteFolder.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'folder-recursive', '--recursive', '--force']);

    expect(mockClient.deleteFolder).toHaveBeenCalledWith('folder-recursive', {
      recursive: true,
    });
  });

  it('should output JSON when --json flag is used (returns folder object)', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-json',
        name: 'JSON Delete',
        parentId: null,
        sdId: 'sd-1',
        path: 'JSON Delete',
        order: 0,
        deleted: false,
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });
    mockClient.deleteFolder.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'folder-json', '--force', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe('folder-json');
    expect(parsed.name).toBe('JSON Delete');
    // Must NOT just be a success flag — output the deleted object
    expect(parsed).not.toHaveProperty('success');
  });

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema including the children array (same shape as show)', async () => {
      await deleteCommand.parseAsync(['node', 'test', 'folder-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('children');
      expect(mockClient.getFolder).not.toHaveBeenCalled();
      expect(mockClient.deleteFolder).not.toHaveBeenCalled();
    });
  });

  it('should handle errors when getting folder', async () => {
    mockClient.getFolder.mockRejectedValue(new Error('Folder not found'));

    await expect(
      deleteCommand.parseAsync(['node', 'test', 'folder-404', '--force'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Folder not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle errors when deleting folder', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-err',
        name: 'Error Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'Error Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });
    mockClient.deleteFolder.mockRejectedValue(new Error('Delete failed'));

    await expect(
      deleteCommand.parseAsync(['node', 'test', 'folder-err', '--force'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Delete failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should delete without confirmation when stdin is not a TTY', async () => {
    mockClient.getFolder.mockResolvedValue({
      folder: {
        id: 'folder-nontty',
        name: 'Non-TTY Folder',
        parentId: null,
        sdId: 'sd-1',
        path: 'Non-TTY Folder',
        noteCount: 0,
        taskCount: 0,
        childCount: 0,
        children: [],
      },
    });
    mockClient.deleteFolder.mockResolvedValue({ success: true });

    Object.defineProperty(process.stdin, 'isTTY', { value: undefined, configurable: true });

    try {
      await deleteCommand.parseAsync(['node', 'test', 'folder-nontty']);

      expect(mockRlInterface.question).not.toHaveBeenCalled();
      expect(mockClient.deleteFolder).toHaveBeenCalledWith('folder-nontty', {
        recursive: undefined,
      });
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    }
  });
});
