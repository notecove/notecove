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
  let stderrSpy: jest.SpyInstance;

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
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
    stderrSpy.mockRestore();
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
        'TEST-8gv',
        'My comment',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createComment).toHaveBeenCalledWith(
        TASK_ID,
        'My comment',
        'Drew',
        undefined
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Comment added'));
    });

    it('should error when --user flag is missing on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'TEST-8gv', 'My comment'])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
      expect(mockClient.createComment).not.toHaveBeenCalled();
    });

    it('should error when --user is an empty string on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'TEST-8gv', 'My comment', '--user', ''])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.createComment).not.toHaveBeenCalled();
    });

    it('should error when --user is whitespace only on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'TEST-8gv',
          'My comment',
          '--user',
          '   ',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.createComment).not.toHaveBeenCalled();
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.createComment.mockResolvedValue({
        success: true,
        threadId: 'thread-1',
        thread: {
          id: 'thread-1',
          noteId: 'task-1',
          originalText: 'some text',
          authorId: 'user-1',
          authorName: 'Drew',
          authorHandle: 'drew',
          content: 'My comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
          replies: [],
        },
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'TEST-8gv',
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
          'TEST-8gv',
          'My comment',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    });

    it('should error when project slug cannot be determined', async () => {
      (utils.getProjectSlug as jest.Mock).mockReturnValue(null);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'TEST-8gv',
          'My comment',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Could not determine project')
      );
      expect(mockClient.createComment).not.toHaveBeenCalled();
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
        'TEST-8gv',
        'thread-1',
        'My reply',
        '--user',
        'Drew',
      ]);

      expect(mockClient.replyToComment).toHaveBeenCalledWith(
        TASK_ID,
        'thread-1',
        'My reply',
        'Drew',
        undefined
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Reply added'));
    });

    it('should error when --user flag is missing on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'reply', 'TEST-8gv', 'thread-1', 'My reply'])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
      expect(mockClient.replyToComment).not.toHaveBeenCalled();
    });

    it('should error when --user is an empty string on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'TEST-8gv',
          'thread-1',
          'My reply',
          '--user',
          '',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.replyToComment).not.toHaveBeenCalled();
    });

    it('should error when --user is whitespace only on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'TEST-8gv',
          'thread-1',
          'My reply',
          '--user',
          '   ',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.replyToComment).not.toHaveBeenCalled();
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
        'TEST-8gv',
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
          'TEST-8gv',
          'thread-1',
          'My reply',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Thread not found');
    });

    it('should error when project slug cannot be determined', async () => {
      (utils.getProjectSlug as jest.Mock).mockReturnValue(null);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'TEST-8gv',
          'thread-1',
          'My reply',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Could not determine project')
      );
      expect(mockClient.replyToComment).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // Regression: with the REAL getProjectSlug (not mocked), comments add/reply must
  // still reject a bare full task ID (no project prefix) — these subcommands
  // deliberately discard --project and require a full project-prefixed slug.
  // See packages/cli/src/utils/index.ts getProjectSlug() and the Plan note's
  // Risk Assessment section for CLAU (task-show-id-no-project feature).
  // ---------------------------------------------------------------------------

  describe('real getProjectSlug regression (bare ID still rejected)', () => {
    const actualUtils =
      jest.requireActual<typeof import('../../../utils/index')>('../../../utils/index');

    beforeEach(() => {
      (utils.getProjectSlug as jest.Mock).mockImplementation(actualUtils.getProjectSlug);
    });

    it('add: rejects a bare full task ID with "Could not determine project"', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          '01ARZ3NDEKTSV4RRFFQ69G5FAV',
          'My comment',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Could not determine project')
      );
      expect(mockClient.createComment).not.toHaveBeenCalled();
    });

    it('reply: rejects a bare full task ID with "Could not determine project"', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          '01ARZ3NDEKTSV4RRFFQ69G5FAV',
          'thread-1',
          'My reply',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('Could not determine project')
      );
      expect(mockClient.replyToComment).not.toHaveBeenCalled();
    });
  });

  describe('rich comment input and output', () => {
    it('add passes --format prosemirror to the client', async () => {
      mockClient.createComment.mockResolvedValue({ success: true, threadId: 't', thread: {} });
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'TEST-8gv',
        '{"type":"doc"}',
        '--format',
        'prosemirror',
        '--user',
        'Drew',
      ]);
      expect(mockClient.createComment).toHaveBeenCalledWith(
        TASK_ID,
        '{"type":"doc"}',
        'Drew',
        'prosemirror'
      );
    });

    it('reply passes --format prosemirror to the client', async () => {
      mockClient.replyToComment.mockResolvedValue({ success: true, replyId: 'r' });
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'TEST-8gv',
        'thread-1',
        '{"type":"doc"}',
        '--format',
        'prosemirror',
        '--user',
        'Drew',
      ]);
      expect(mockClient.replyToComment).toHaveBeenCalledWith(
        TASK_ID,
        'thread-1',
        '{"type":"doc"}',
        'Drew',
        'prosemirror'
      );
    });

    it('list forwards --fields contentJson', async () => {
      mockClient.getTask = jest.fn().mockResolvedValue({ id: TASK_ID, slug: { full: 'TEST-8gv' } });
      mockClient.getTaskComments.mockResolvedValue([]);
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'list',
        'TEST-8gv',
        '--json',
        '--fields',
        'contentJson',
      ]);
      expect(mockClient.getTaskComments).toHaveBeenCalledWith(TASK_ID, 'contentJson');
    });
  });
});
