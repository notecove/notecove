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

describe('note delete command', () => {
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

    // Create fresh command instance for each test
    deleteCommand = createDeleteCommand();

    // Mock client
    mockClient = createMockAPIClient({
      getNote: jest.fn(),
      deleteNote: jest.fn(),
    });

    // Mock readline interface
    mockRlInterface = createMockReadlineInterface();

    (readline.createInterface as jest.Mock).mockReturnValue(mockRlInterface);

    // Mock utils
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

    // Spy on console methods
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

  it('should delete note with confirmation (yes)', async () => {
    const mockNote = {
      id: 'note-123',
      title: 'Note to Delete',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    // Mock user confirming with 'y'
    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('y');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-123', 'text');
    expect(mockRlInterface.question).toHaveBeenCalled();
    expect(mockClient.deleteNote).toHaveBeenCalledWith('note-123');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('deleted successfully'));
  });

  it('should delete note with confirmation (yes uppercase)', async () => {
    const mockNote = {
      id: 'note-456',
      title: 'Another Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    // Mock user confirming with 'YES'
    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('YES');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'note-456']);

    expect(mockClient.deleteNote).toHaveBeenCalledWith('note-456');
  });

  it('should cancel deletion when user says no', async () => {
    const mockNote = {
      id: 'note-789',
      title: 'Safe Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    // Mock user declining with 'n'
    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('n');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'note-789']);

    expect(mockClient.deleteNote).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Deletion cancelled'));
  });

  it('should cancel deletion on empty response', async () => {
    const mockNote = {
      id: 'note-abc',
      title: 'Protected Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    // Mock user pressing enter (empty response)
    (mockRlInterface.question as jest.Mock).mockImplementation(
      (_question: string, callback: (answer: string) => void) => {
        callback('');
      }
    );

    await deleteCommand.parseAsync(['node', 'test', 'note-abc']);

    expect(mockClient.deleteNote).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Deletion cancelled'));
  });

  it('should delete without confirmation when --force flag is used', async () => {
    const mockNote = {
      id: 'note-force',
      title: 'Force Delete Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'note-force', '--force']);

    expect(mockRlInterface.question).not.toHaveBeenCalled();
    expect(mockClient.deleteNote).toHaveBeenCalledWith('note-force');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('deleted successfully'));
  });

  it('should output JSON when --json flag is used (returns note object)', async () => {
    const mockNote = {
      id: 'note-json',
      title: 'JSON Delete',
      sdId: 'sd-1',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      listPosition: null,
      folderListPosition: null,
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'note-json', '--force', '--json']);

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe('note-json');
    expect(parsed.title).toBe('JSON Delete');
    // Must NOT just be a success flag — output the deleted object
    expect(parsed).not.toHaveProperty('success');
  });

  it('should show Recently Deleted message on success', async () => {
    const mockNote = {
      id: 'note-deleted',
      title: 'Recoverable Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'note-deleted', '--force']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Recently Deleted'));
  });

  it('should handle errors when getting note', async () => {
    mockClient.getNote!.mockRejectedValue(new Error('Note not found'));

    await expect(deleteCommand.parseAsync(['node', 'test', 'note-404', '--force'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Note not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle errors when deleting note', async () => {
    const mockNote = {
      id: 'note-err',
      title: 'Error Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockRejectedValue(new Error('Delete failed'));

    await expect(deleteCommand.parseAsync(['node', 'test', 'note-err', '--force'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Delete failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should delete without confirmation when stdin is not a TTY', async () => {
    const mockNote = {
      id: 'note-nontty',
      title: 'Non-TTY Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      content: '',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    // Simulate non-TTY stdin (piped input)
    Object.defineProperty(process.stdin, 'isTTY', { value: undefined, configurable: true });

    try {
      await deleteCommand.parseAsync(['node', 'test', 'note-nontty']);

      // Should proceed without any readline prompt
      expect(mockRlInterface.question).not.toHaveBeenCalled();
      expect(mockClient.deleteNote).toHaveBeenCalledWith('note-nontty');
    } finally {
      Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
    }
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createDeleteCommand();
    await cmd.parseAsync(['node', 'test', 'note-123', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    // note delete --json reuses the single-GET fetch (note show's shape), not plain
    // NoteCache: headingsJson is never present, content/contentJson/historicalAt may be.
    expect(printed.properties).not.toHaveProperty('headingsJson');
    expect(printed.properties).toHaveProperty('content');
  });

  it('should validate --json output (note show shape, including optional content) through printJson()', async () => {
    const mockNote = {
      id: 'note-del-full',
      title: 'To Delete',
      sdId: 'sd-1',
      folderId: null,
      created: 1700000000000,
      modified: 1700000000000,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      listPosition: null,
      folderListPosition: null,
      content: 'body text',
    };
    mockClient.getNote!.mockResolvedValue(mockNote);
    mockClient.deleteNote!.mockResolvedValue({ success: true });

    await deleteCommand.parseAsync(['node', 'test', 'note-del-full', '--force', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(mockNote);
  });
});
