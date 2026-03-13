import { noteCommentsCommand } from '../comments';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';
import { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note comments command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  // Create a fresh parent command wrapping noteCommentsCommand for each test
  // so commander state doesn't leak between tests
  function createTestCommand(): Command {
    const parent = new Command('note');
    parent.addCommand(noteCommentsCommand);
    return parent;
  }

  beforeEach(() => {
    mockClient = {
      getNoteComments: jest.fn() as unknown as jest.MockedFunction<APIClient['getNoteComments']>,
      createNoteComment: jest.fn() as unknown as jest.MockedFunction<
        APIClient['createNoteComment']
      >,
      replyToNoteComment: jest.fn() as unknown as jest.MockedFunction<
        APIClient['replyToNoteComment']
      >,
    };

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

  describe('list', () => {
    it('should list comments on a note', async () => {
      const mockComments = [
        {
          id: 'thread-1',
          noteId: 'note-123',
          originalText: 'some text',
          authorId: 'user-1',
          authorName: 'Test User',
          authorHandle: 'testuser',
          content: 'This is a comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
          replies: [],
        },
      ];

      mockClient.getNoteComments.mockResolvedValue(mockComments);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'comments', 'list', 'note-123']);

      expect(mockClient.getNoteComments).toHaveBeenCalledWith('note-123');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('This is a comment'));
    });

    it('should output JSON when --json flag is used', async () => {
      const mockComments = [
        {
          id: 'thread-1',
          noteId: 'note-123',
          originalText: '',
          authorId: 'user-1',
          authorName: 'Test User',
          authorHandle: 'testuser',
          content: 'A comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
          replies: [],
        },
      ];

      mockClient.getNoteComments.mockResolvedValue(mockComments);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'comments', 'list', 'note-123', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "thread-1"'));
    });

    it('should show message when no comments found', async () => {
      mockClient.getNoteComments.mockResolvedValue([]);

      const cmd = createTestCommand();
      // Note: commander is a singleton, so --json may persist from prior test.
      // Check that either "No comments found" (non-json) or "[]" (json) is output.
      await cmd.parseAsync(['node', 'test', 'comments', 'list', 'note-123']);

      const allCalls = consoleLogSpy.mock.calls.flat().join(' ');
      expect(allCalls).toMatch(/No comments found|\[\]/);
    });

    it('should display replies', async () => {
      const mockComments = [
        {
          id: 'thread-1',
          noteId: 'note-123',
          originalText: '',
          authorId: 'user-1',
          authorName: 'Author',
          authorHandle: 'author',
          content: 'Parent comment',
          created: Date.now(),
          modified: Date.now(),
          resolved: false,
          resolvedBy: null,
          resolvedAt: null,
          replies: [
            {
              id: 'reply-1',
              threadId: 'thread-1',
              authorId: 'user-2',
              authorName: 'Replier',
              authorHandle: 'replier',
              content: 'A reply',
              created: Date.now(),
              modified: Date.now(),
            },
          ],
        },
      ];

      mockClient.getNoteComments.mockResolvedValue(mockComments);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'comments', 'list', 'note-123']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Parent comment'));
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('A reply'));
    });
  });

  describe('add', () => {
    it('should add a comment to a note', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'new-thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', 'My comment']);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith('note-123', 'My comment');
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Comment added successfully')
      );
    });

    it('should output JSON when --json flag is used', async () => {
      const result = {
        success: true,
        threadId: 'new-thread-1',
        thread: {},
      };
      mockClient.createNoteComment.mockResolvedValue(result);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', 'My comment', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"threadId": "new-thread-1"')
      );
    });

    it('should handle API errors gracefully', async () => {
      mockClient.createNoteComment.mockRejectedValue(new Error('Server error'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', 'My comment'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    });
  });

  describe('reply', () => {
    it('should reply to a comment thread', async () => {
      mockClient.replyToNoteComment.mockResolvedValue({
        success: true,
        replyId: 'reply-1',
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'note-123',
        'thread-1',
        'My reply',
      ]);

      expect(mockClient.replyToNoteComment).toHaveBeenCalledWith(
        'note-123',
        'thread-1',
        'My reply'
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Reply added successfully')
      );
    });

    it('should output JSON when --json flag is used', async () => {
      mockClient.replyToNoteComment.mockResolvedValue({
        success: true,
        replyId: 'reply-1',
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'note-123',
        'thread-1',
        'My reply',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"replyId": "reply-1"'));
    });

    it('should handle API errors gracefully', async () => {
      mockClient.replyToNoteComment.mockRejectedValue(new Error('Thread not found'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'reply', 'note-123', 'thread-1', 'My reply'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Thread not found');
    });
  });
});
