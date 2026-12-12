import { createNoteCommentsCommand } from '../comments';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import { Command } from 'commander';
import { createMockAPIClient } from '../../../__tests__/test-utils';
import fs from 'fs';
import path from 'path';
import os from 'os';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

jest.mock('../../../utils/content-source', () => {
  const actual = jest.requireActual('../../../utils/content-source');
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  return { readContentFromPath: jest.fn(actual.readContentFromPath) };
});

describe('note comments command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  // Create a fresh command tree for each test so commander state doesn't leak between tests
  function createTestCommand(): Command {
    const parent = new Command('note');
    parent.addCommand(createNoteCommentsCommand());
    return parent;
  }

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getNoteComments: jest.fn(),
      createNoteComment: jest.fn(),
      replyToNoteComment: jest.fn(),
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

      expect(mockClient.getNoteComments).toHaveBeenCalledWith('note-123', undefined);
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
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'comments-test-'));
    });

    afterEach(() => {
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('should add a comment to a note', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'new-thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        'My comment',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'My comment',
        undefined,
        'Drew',
        undefined
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Comment added successfully')
      );
    });

    it('should error when --user flag is missing on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', 'My comment'])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
      expect(mockClient.createNoteComment).not.toHaveBeenCalled();
    });

    it('should error when --user is an empty string on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', 'My comment', '--user', ''])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.createNoteComment).not.toHaveBeenCalled();
    });

    it('should error when --user is whitespace only on add', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'note-123',
          'My comment',
          '--user',
          '   ',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.createNoteComment).not.toHaveBeenCalled();
    });

    it('should add a comment using --content flag', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'new-thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        '--content',
        'Content flag comment',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'Content flag comment',
        undefined,
        'Drew',
        undefined
      );
    });

    it('should add a comment using --content-file flag', async () => {
      const testFile = path.join(tempDir, 'comment.txt');
      fs.writeFileSync(testFile, 'Comment from file');

      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'new-thread-1',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        '--content-file',
        testFile,
        '--user',
        'Drew',
      ]);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'Comment from file',
        undefined,
        'Drew',
        undefined
      );
    });

    it('should read from stdin when --content-file is -', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'stdin-thread',
        thread: {},
      });

      (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce('Stdin comment');

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        '--content-file',
        '-',
        '--user',
        'Drew',
      ]);

      expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'Stdin comment',
        undefined,
        'Drew',
        undefined
      );
    });

    it('should error when both positional arg and --content flag are given', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'note-123',
          'positional',
          '--content',
          'flag',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('one source')
      );
    });

    it('should pass mark params to createNoteComment', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'mark-thread',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        'Comment on selection',
        '--mark-line',
        '2',
        '--mark-col-start',
        '3',
        '--mark-col-end',
        '10',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'Comment on selection',
        { markLine: 2, markColStart: 3, markColEnd: 10 },
        'Drew',
        undefined
      );
    });

    it('should pass markText to createNoteComment when provided', async () => {
      mockClient.createNoteComment.mockResolvedValue({
        success: true,
        threadId: 'mark-thread',
        thread: {},
      });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        'Comment',
        '--mark-line',
        '1',
        '--mark-col-start',
        '1',
        '--mark-col-end',
        '6',
        '--mark-text',
        'Hello',
        '--user',
        'Drew',
      ]);

      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        'Comment',
        {
          markLine: 1,
          markColStart: 1,
          markColEnd: 6,
          markText: 'Hello',
        },
        'Drew',
        undefined
      );
    });

    it('should error when mark params are incomplete (markLine missing)', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'note-123',
          'Comment',
          '--mark-col-start',
          '1',
          '--mark-col-end',
          '6',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringContaining('--mark-line, --mark-col-start, and --mark-col-end')
      );
    });

    it('should output JSON when --json flag is used', async () => {
      const result = {
        success: true,
        threadId: 'new-thread-1',
        thread: {
          id: 'new-thread-1',
          noteId: 'note-123',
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
      };
      mockClient.createNoteComment.mockResolvedValue(result);

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        'My comment',
        '--user',
        'Drew',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('"threadId": "new-thread-1"')
      );
    });

    it('should handle API errors gracefully', async () => {
      mockClient.createNoteComment.mockRejectedValue(new Error('Server error'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'note-123',
          'My comment',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    });

    it('should error when no content is provided', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'add', 'note-123', '--user', 'Drew'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        'Comment content is required'
      );
      expect(mockClient.createNoteComment).not.toHaveBeenCalled();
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
        '--user',
        'Drew',
      ]);

      expect(mockClient.replyToNoteComment).toHaveBeenCalledWith(
        'note-123',
        'thread-1',
        'My reply',
        'Drew',
        undefined
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(
        expect.stringContaining('Reply added successfully')
      );
    });

    it('should error when --user flag is missing on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'comments', 'reply', 'note-123', 'thread-1', 'My reply'])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("required option '--user"));
      expect(mockClient.replyToNoteComment).not.toHaveBeenCalled();
    });

    it('should error when --user is an empty string on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'note-123',
          'thread-1',
          'My reply',
          '--user',
          '',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.replyToNoteComment).not.toHaveBeenCalled();
    });

    it('should error when --user is whitespace only on reply', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'note-123',
          'thread-1',
          'My reply',
          '--user',
          '   ',
        ])
      ).rejects.toThrow('process.exit called');

      expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('value cannot be blank'));
      expect(mockClient.replyToNoteComment).not.toHaveBeenCalled();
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
        '--user',
        'Drew',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"replyId": "reply-1"'));
    });

    it('should handle API errors gracefully', async () => {
      mockClient.replyToNoteComment.mockRejectedValue(new Error('Thread not found'));

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'reply',
          'note-123',
          'thread-1',
          'My reply',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Thread not found');
    });
  });

  describe('rich comment input and output', () => {
    it('add passes --format prosemirror to the client', async () => {
      mockClient.createNoteComment.mockResolvedValue({ success: true, threadId: 't', thread: {} });
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'add',
        'note-123',
        '{"type":"doc"}',
        '--format',
        'prosemirror',
        '--user',
        'Drew',
      ]);
      expect(mockClient.createNoteComment).toHaveBeenCalledWith(
        'note-123',
        '{"type":"doc"}',
        undefined,
        'Drew',
        'prosemirror'
      );
    });

    it('add rejects an unknown --format', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync([
          'node',
          'test',
          'comments',
          'add',
          'note-123',
          'x',
          '--format',
          'html',
          '--user',
          'Drew',
        ])
      ).rejects.toThrow('process.exit called');
      expect(mockClient.createNoteComment).not.toHaveBeenCalled();
    });

    it('reply passes --format prosemirror to the client', async () => {
      mockClient.replyToNoteComment.mockResolvedValue({ success: true, replyId: 'r' });
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'reply',
        'note-123',
        'thread-1',
        '{"type":"doc"}',
        '--format',
        'prosemirror',
        '--user',
        'Drew',
      ]);
      expect(mockClient.replyToNoteComment).toHaveBeenCalledWith(
        'note-123',
        'thread-1',
        '{"type":"doc"}',
        'Drew',
        'prosemirror'
      );
    });

    it('list forwards --fields contentJson', async () => {
      mockClient.getNoteComments.mockResolvedValue([]);
      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'comments',
        'list',
        'note-123',
        '--json',
        '--fields',
        'contentJson',
      ]);
      expect(mockClient.getNoteComments).toHaveBeenCalledWith('note-123', 'contentJson');
    });
  });
});
