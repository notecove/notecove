/**
 * Tests for root-level `notecove open` command.
 *
 * Verifies that:
 * - It calls openNote WITHOUT noteOnly (so the backend smart-routes tasks to task detail)
 * - It works for both note IDs and task IDs
 */
import { openCommand } from '../open';
import * as utils from '../../utils/index';

jest.mock('../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('root open command', () => {
  let mockClient: { openNote: jest.Mock };
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    mockClient = {
      openNote: jest.fn().mockResolvedValue({ success: true }),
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

  it('calls openNote without noteOnly so backend can smart-route task IDs', async () => {
    await openCommand.parseAsync(['node', 'test', 'task-xyz789']);

    // Must NOT pass noteOnly: true — the root open command allows task IDs
    expect(mockClient.openNote).toHaveBeenCalledWith('task-xyz789', undefined);
    // Verify noteOnly is not set (only 2 args, not 3 with true)
    const callArgs = mockClient.openNote.mock.calls[0] as unknown[];
    expect(callArgs[2]).not.toBe(true);
  });

  it('opens a note ID', async () => {
    await openCommand.parseAsync(['node', 'test', 'note-abc123']);

    expect(mockClient.openNote).toHaveBeenCalledWith('note-abc123', undefined);
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Opened'));
  });

  it('handles errors', async () => {
    mockClient.openNote.mockRejectedValue(new Error('Not found'));

    await expect(openCommand.parseAsync(['node', 'test', 'bad-id'])).rejects.toThrow(
      'process.exit called'
    );

    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
