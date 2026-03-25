import { Command } from 'commander';
import { createTaskCommentsCommand } from '../comments';
import * as utils from '../../../utils/index';
import { createMockAPIClient } from '../../../__tests__/test-utils';

jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
  getProjectSlug: jest.fn(),
  resolveSlugOrExit: jest.fn(),
}));

const TASK_ID = 'task-id-abc123';

describe('task comments command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  function createTestCommand(): Command {
    const parent = new Command('task');
    parent.addCommand(createTaskCommentsCommand());
    return parent;
  }

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getTaskComments: jest.fn(),
      createComment: jest.fn(),
      replyToComment: jest.fn(),
    });

    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: {
        version: 2,
        profileId: 'test',
        scope: {
          projects: { mode: 'all', allowedSlugs: [] },
          storage: { mode: 'all' },
        },
        sharedSecret: 'secret',
      },
      path: '/path/to/.notecove',
    });
    (utils.getClient as jest.Mock).mockResolvedValue(mockClient);
    (utils.getProjectSlug as jest.Mock).mockReturnValue('TEST');
    (utils.resolveSlugOrExit as jest.Mock).mockResolvedValue(TASK_ID);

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

  describe('add', () => {
    it('should add a comment to a task with --user flag', async () => {
      mockClient.createComment.mockResolvedValue({
        success: true,
        threadId: 'thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'TEST-abc',
        'My comment',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createComment).toHaveBeenCalledWith(TASK_ID, 'My comment', 'Drew');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Comment added'));
    });

    it('should error when --user flag is missing on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'TEST-abc', 'My comment'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('--user')
      );
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.createComment.mockResolvedValue({
        success: true,
        threadId: 'thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'TEST-abc',
        'My comment',
        '--user',
        'Drew',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"threadId": "thread-1"'));
    });

    it('should handle API errors gracefully', async () => {
      mockClient.createComment.mockRejectedValue(new Error('Server error'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'TEST-abc',
          'My comment',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    });
  });

  describe('reply', () => {
    it('should reply to a comment thread with --user flag', async () => {
      mockClient.replyToComment.mockResolvedValue({
        success: true,
        replyId: 'reply-1',
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'TEST-abc',
        'thread-1',
        'My reply',
        '--user',
        'Drew',
      ]);

      expect(mockClient.replyToComment).toHaveBeenCalledWith(
        TASK_ID,
        'thread-1',
        'My reply',
        'Drew'
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Reply added'));
    });

    it('should error when --user flag is missing on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'reply', 'TEST-abc', 'thread-1', 'My reply'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('--user')
      );
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.replyToComment.mockResolvedValue({
        success: true,
        replyId: 'reply-1',
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'TEST-abc',
        'thread-1',
        'My reply',
        '--user',
        'Drew',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"replyId": "reply-1"'));
    });

    it('should handle API errors gracefully', async () => {
      mockClient.replyToComment.mockRejectedValue(new Error('Thread not found'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'TEST-abc',
          'thread-1',
          'My reply',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Thread not found');
    });
  });
});
