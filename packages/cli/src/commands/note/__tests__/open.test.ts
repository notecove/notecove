import { createOpenCommand } from '../open';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note open command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  // Create a fresh command instance per test to avoid Commander.js state leakage
  let openCommand: ReturnType<typeof createOpenCommand>;

  beforeEach(() => {
    openCommand = createOpenCommand();

    // Mock client
    mockClient = {
      openNote: jest
        .fn<ReturnType<APIClient['openNote']>, Parameters<APIClient['openNote']>>()
        .mockResolvedValue({ success: true }),
    };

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
  });

  it('should open note without heading', async () => {
    await openCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.openNote).toHaveBeenCalledWith('note-123', undefined, true);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('Opened note in desktop app')
    );
  });

  it('should open note with heading', async () => {
    await openCommand.parseAsync(['node', 'test', 'note-123', '--heading', 'heading-456']);

    expect(mockClient.openNote).toHaveBeenCalledWith('note-123', 'heading-456', true);
    expect(consoleLogSpy).toHaveBeenCalledWith(
      expect.stringContaining('Opened note in desktop app')
    );
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('heading-456'));
  });

  it('should handle errors gracefully', async () => {
    mockClient.openNote.mockRejectedValue(new Error('Note not found'));

    await expect(openCommand.parseAsync(['node', 'test', 'note-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to open note'),
      'Note not found'
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle API errors', async () => {
    mockClient.openNote.mockRejectedValue(new Error('Desktop app not running'));

    await expect(openCommand.parseAsync(['node', 'test', 'note-123'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Desktop app not running');
  });

  it('should pass noteOnly=true to ensure task IDs are rejected', async () => {
    await openCommand.parseAsync(['node', 'test', 'note-123']);

    // The third argument must be true so the backend rejects task IDs
    expect(mockClient.openNote).toHaveBeenCalledWith('note-123', undefined, true);
  });

  it('should show helpful error when given a task ID', async () => {
    mockClient.openNote.mockRejectedValue(
      new Error(
        'ID refers to a task, not a note. Use `notecove task open <id>` to open a task, or `notecove open <id>` to open any item.'
      )
    );

    await expect(openCommand.parseAsync(['node', 'test', 'task-abc123'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to open note'),
      expect.stringContaining('notecove task open')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
