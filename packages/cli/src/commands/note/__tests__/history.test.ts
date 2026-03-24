import { createNoteHistoryCommand } from '../history';
import * as utils from '../../../utils/index';
import { Command } from 'commander';
import { createMockAPIClient } from '../../../__tests__/test-utils';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note history command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  function createTestCommand(): Command {
    const parent = new Command('note');
    parent.addCommand(createNoteHistoryCommand());
    return parent;
  }

  beforeEach(() => {
    mockClient = createMockAPIClient({
      getNoteHistorySessions: jest.fn(),
      getNoteHistoryDiff: jest.fn(),
      getNoteHistoryTags: jest.fn(),
      createNoteHistoryTag: jest.fn(),
      deleteNoteHistoryTag: jest.fn(),
      restoreNoteAtTimestamp: jest.fn(),
      duplicateNoteAtTimestamp: jest.fn(),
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
  });

  afterEach(() => {
    jest.clearAllMocks();
    consoleLogSpy.mockRestore();
    consoleErrorSpy.mockRestore();
    processExitSpy.mockRestore();
  });

  // ---------------------------------------------------------------------------
  // list
  // ---------------------------------------------------------------------------

  describe('list', () => {
    it('should list history sessions for a note', async () => {
      const mockSessions = [
        {
          id: 'session-1',
          startTime: 1000000,
          endTime: 1001000,
          updateCount: 5,
          instanceIds: ['inst-A'],
          tags: [],
        },
        {
          id: 'session-2',
          startTime: 2000000,
          endTime: 2001000,
          updateCount: 3,
          instanceIds: ['inst-B'],
          tags: [{ id: 'tag-1', name: 'v1.0', createdAt: 2000500 }],
        },
      ];

      mockClient.getNoteHistorySessions.mockResolvedValue(mockSessions);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'note-123']);

      expect(mockClient.getNoteHistorySessions).toHaveBeenCalledWith('note-123');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('session-1'));
    });

    it('should output JSON when --json flag is used', async () => {
      const mockSessions = [
        {
          id: 'session-1',
          startTime: 1000000,
          endTime: 1001000,
          updateCount: 5,
          instanceIds: ['inst-A'],
          tags: [],
        },
      ];

      mockClient.getNoteHistorySessions.mockResolvedValue(mockSessions);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'note-123', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "session-1"'));
    });

    it('should show message when no sessions found', async () => {
      mockClient.getNoteHistorySessions.mockResolvedValue([]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'note-123']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No history'));
    });
  });

  // ---------------------------------------------------------------------------
  // diff
  // ---------------------------------------------------------------------------

  describe('diff', () => {
    it('should compute and display diff between two timestamps', async () => {
      const mockDiff = {
        textA: 'Hello world',
        textB: 'Hello beautiful world',
        hunks: [
          { type: 'equal', text: 'Hello ' },
          { type: 'insert', text: 'beautiful ' },
          { type: 'equal', text: 'world' },
        ],
      };

      mockClient.getNoteHistoryDiff.mockResolvedValue(mockDiff);

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'diff',
        'note-123',
        '--from',
        '1000',
        '--to',
        '2000',
      ]);

      expect(mockClient.getNoteHistoryDiff).toHaveBeenCalledWith('note-123', 1000, 2000);
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('beautiful'));
    });

    it('should output JSON diff when --json flag is used', async () => {
      const mockDiff = {
        textA: 'old',
        textB: 'new',
        hunks: [
          { type: 'delete', text: 'old' },
          { type: 'insert', text: 'new' },
        ],
      };

      mockClient.getNoteHistoryDiff.mockResolvedValue(mockDiff);

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'diff',
        'note-123',
        '--from',
        '1000',
        '--to',
        '2000',
        '--json',
      ]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"textA"'));
    });
  });

  // ---------------------------------------------------------------------------
  // tag list
  // ---------------------------------------------------------------------------

  describe('tag list', () => {
    it('should list revision tags for a note', async () => {
      const mockTags = [
        { id: 'tag-1', name: 'v1.0', createdAt: 1000000 },
        { id: 'tag-2', name: 'v2.0', createdAt: 2000000 },
      ];

      mockClient.getNoteHistoryTags.mockResolvedValue(mockTags);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'note-123']);

      expect(mockClient.getNoteHistoryTags).toHaveBeenCalledWith('note-123');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('v1.0'));
    });

    it('should output JSON when --json flag is used', async () => {
      const mockTags = [{ id: 'tag-1', name: 'v1.0', createdAt: 1000000 }];

      mockClient.getNoteHistoryTags.mockResolvedValue(mockTags);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'note-123', '--json']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "tag-1"'));
    });

    it('should show message when no tags found', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([]);

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'note-123']);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No tags'));
    });
  });

  // ---------------------------------------------------------------------------
  // tag create
  // ---------------------------------------------------------------------------

  describe('tag create', () => {
    it('should create a revision tag at the current state', async () => {
      mockClient.createNoteHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'create', 'note-123', 'v3.0']);

      expect(mockClient.createNoteHistoryTag).toHaveBeenCalledWith('note-123', 'v3.0');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('tag-new'));
    });

    it('should create a tag at a specific timestamp', async () => {
      mockClient.createNoteHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'tag',
        'create',
        'note-123',
        'v3.0',
        '--at',
        '1500000',
      ]);

      expect(mockClient.createNoteHistoryTag).toHaveBeenCalledWith('note-123', 'v3.0', 1500000);
    });
  });

  // ---------------------------------------------------------------------------
  // tag delete
  // ---------------------------------------------------------------------------

  describe('tag delete', () => {
    it('should delete a revision tag', async () => {
      mockClient.deleteNoteHistoryTag.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'delete', 'note-123', 'tag-1']);

      expect(mockClient.deleteNoteHistoryTag).toHaveBeenCalledWith('note-123', 'tag-1');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Deleted'));
    });
  });

  // ---------------------------------------------------------------------------
  // restore
  // ---------------------------------------------------------------------------

  describe('restore', () => {
    it('should restore a note to a given timestamp with --force flag', async () => {
      mockClient.restoreNoteAtTimestamp.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'restore',
        'note-123',
        '--at',
        '1000000',
        '--force',
      ]);

      expect(mockClient.restoreNoteAtTimestamp).toHaveBeenCalledWith('note-123', 1000000);
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Restored'));
    });

    it('should require --at flag', async () => {
      const cmd = createTestCommand();

      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'restore', 'note-123', '--force'])
      ).rejects.toThrow();
    });
  });

  // ---------------------------------------------------------------------------
  // duplicate
  // ---------------------------------------------------------------------------

  describe('duplicate', () => {
    it('should duplicate a note at a given timestamp', async () => {
      mockClient.duplicateNoteAtTimestamp.mockResolvedValue({ id: 'new-note-id' });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'duplicate', 'note-123', '--at', '1000000']);

      expect(mockClient.duplicateNoteAtTimestamp).toHaveBeenCalledWith(
        'note-123',
        1000000,
        expect.any(String)
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('new-note-id'));
    });

    it('should use provided suffix', async () => {
      mockClient.duplicateNoteAtTimestamp.mockResolvedValue({ id: 'new-note-id' });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'duplicate',
        'note-123',
        '--at',
        '1000000',
        '--suffix',
        ' (archived)',
      ]);

      expect(mockClient.duplicateNoteAtTimestamp).toHaveBeenCalledWith(
        'note-123',
        1000000,
        ' (archived)'
      );
    });
  });
});
