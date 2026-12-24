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
      addNoteHistoryTag: jest.fn(),
      removeNoteHistoryTag: jest.fn(),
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
    it('should output unified diff format with --- and +++ headers', async () => {
      const mockDiff = {
        textA: 'Hello world',
        textB: 'Hello beautiful world',
        markdownA: 'Hello world\n',
        markdownB: 'Hello beautiful world\n',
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
      const output = consoleLogSpy.mock.calls.map((c) => c[0] as string).join('\n');
      expect(output).toMatch(/^---/m);
      expect(output).toMatch(/^\+\+\+/m);
      expect(output).toMatch(/^@@/m);
    });

    it('should accept ISO 8601 timestamps in --from and --to', async () => {
      const mockDiff = {
        textA: 'old',
        textB: 'new',
        markdownA: 'old\n',
        markdownB: 'new\n',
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
        '2024-01-01T10:00:00.000Z',
        '--to',
        '2024-01-01T11:00:00.000Z',
      ]);

      expect(mockClient.getNoteHistoryDiff).toHaveBeenCalledWith(
        'note-123',
        '2024-01-01T10:00:00.000Z',
        '2024-01-01T11:00:00.000Z'
      );
    });

    it('should output JSON diff when --json flag is used', async () => {
      const mockDiff = {
        textA: 'old',
        textB: 'new',
        markdownA: 'old\n',
        markdownB: 'new\n',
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

    describe('tag name resolution in --from / --to', () => {
      const mockDiff = {
        textA: 'v1 content',
        textB: 'v2 content',
        markdownA: 'v1 content\n',
        markdownB: 'v2 content\n',
        hunks: [],
      };

      it('should resolve a tag name in --from and --to to its historyTimestamp', async () => {
        mockClient.getNoteHistoryTags.mockResolvedValue([
          { id: 'tag-1', name: 'v1.0', createdAt: 1000000, historyTimestamp: 900000 },
          { id: 'tag-2', name: 'v2.0', createdAt: 2000000, historyTimestamp: 1900000 },
        ]);
        mockClient.getNoteHistoryDiff.mockResolvedValue(mockDiff);

        const cmd = createTestCommand();
        await cmd.parseAsync([
          'node',
          'test',
          'history',
          'diff',
          'note-123',
          '--from',
          'v1.0',
          '--to',
          'v2.0',
        ]);

        expect(mockClient.getNoteHistoryTags).toHaveBeenCalledWith('note-123');
        expect(mockClient.getNoteHistoryDiff).toHaveBeenCalledWith('note-123', 900000, 1900000);
      });

      it('should fall back to createdAt when tag has no historyTimestamp', async () => {
        mockClient.getNoteHistoryTags.mockResolvedValue([
          { id: 'tag-1', name: 'baseline', createdAt: 5000000 },
        ]);
        mockClient.getNoteHistoryDiff.mockResolvedValue(mockDiff);

        const cmd = createTestCommand();
        await cmd.parseAsync([
          'node',
          'test',
          'history',
          'diff',
          'note-123',
          '--from',
          'baseline',
          '--to',
          '9000000',
        ]);

        expect(mockClient.getNoteHistoryDiff).toHaveBeenCalledWith('note-123', 5000000, 9000000);
      });

      it('should error when a tag name is not found', async () => {
        mockClient.getNoteHistoryTags.mockResolvedValue([
          { id: 'tag-1', name: 'v2.0', createdAt: 2000000 },
        ]);

        await expect(
          createTestCommand().parseAsync([
            'node',
            'test',
            'history',
            'diff',
            'note-123',
            '--from',
            'v1.0',
            '--to',
            '2000000',
          ])
        ).rejects.toThrow();

        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('No tag'));
      });

      it('should error when a tag name is ambiguous', async () => {
        mockClient.getNoteHistoryTags.mockResolvedValue([
          { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
          { id: 'tag-2', name: 'v1.0', createdAt: 2000 },
        ]);

        await expect(
          createTestCommand().parseAsync([
            'node',
            'test',
            'history',
            'diff',
            'note-123',
            '--from',
            'v1.0',
            '--to',
            '2000000',
          ])
        ).rejects.toThrow();

        expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
      });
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
  // tag add
  // ---------------------------------------------------------------------------

  describe('tag add', () => {
    it('should add a revision tag at the current state', async () => {
      mockClient.addNoteHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'add', 'note-123', 'v3.0']);

      expect(mockClient.addNoteHistoryTag).toHaveBeenCalledWith('note-123', 'v3.0');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('tag-new'));
    });

    it('should add a tag at a specific timestamp', async () => {
      mockClient.addNoteHistoryTag.mockResolvedValue({ id: 'tag-new', name: 'v3.0' });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'tag',
        'add',
        'note-123',
        'v3.0',
        '--at',
        '1500000',
      ]);

      expect(mockClient.addNoteHistoryTag).toHaveBeenCalledWith('note-123', 'v3.0', 1500000);
    });
  });

  // ---------------------------------------------------------------------------
  // tag remove
  // ---------------------------------------------------------------------------

  describe('tag remove', () => {
    it('should remove a revision tag by ID', async () => {
      mockClient.removeNoteHistoryTag.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'note-123', 'tag-1']);

      expect(mockClient.removeNoteHistoryTag).toHaveBeenCalledWith('note-123', 'tag-1');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Removed'));
    });

    it('should remove a revision tag by --name when unambiguous', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v2.0', createdAt: 2000 },
      ]);
      mockClient.removeNoteHistoryTag.mockResolvedValue({ success: true });

      const cmd = createTestCommand();
      await cmd.parseAsync([
        'node',
        'test',
        'history',
        'tag',
        'remove',
        'note-123',
        '--name',
        'v1.0',
      ]);

      expect(mockClient.removeNoteHistoryTag).toHaveBeenCalledWith('note-123', 'tag-1');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Removed'));
    });

    it('should error when --name matches multiple tags', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v1.0', createdAt: 2000 },
      ]);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'note-123', '--name', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
    });

    it('should error when --name matches no tags', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v2.0', createdAt: 1000 },
      ]);

      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'note-123', '--name', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('No tag'));
    });

    it('should error when neither tag-id nor --name is provided', async () => {
      const cmd = createTestCommand();
      await expect(
        cmd.parseAsync(['node', 'test', 'history', 'tag', 'remove', 'note-123'])
      ).rejects.toThrow();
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

  // ---------------------------------------------------------------------------
  // --json-schema output
  // ---------------------------------------------------------------------------

  describe('--json-schema output', () => {
    it('emits a valid JSON Schema for history list', async () => {
      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'list', 'note-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.items.additionalProperties).toBe(false);
      expect(printed.items.properties).toHaveProperty('updateCount');
      expect(printed.items.properties).not.toHaveProperty('updates');
      expect(printed.items.properties).not.toHaveProperty('parallelBranches');
      expect(mockClient.getNoteHistorySessions).not.toHaveBeenCalled();
    });

    it('emits a valid JSON Schema for history diff', async () => {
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
        '--json-schema',
      ]);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.additionalProperties).toBe(false);
      expect(printed.properties).toHaveProperty('hunks');
      expect(mockClient.getNoteHistoryDiff).not.toHaveBeenCalled();
    });

    it('emits a valid JSON Schema for history tag list', async () => {
      const cmd = createTestCommand();
      await cmd.parseAsync(['node', 'test', 'history', 'tag', 'list', 'note-123', '--json-schema']);

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c.join('')).join('');
      const printed = JSON.parse(output);
      expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
      expect(printed.items.additionalProperties).toBe(false);
      expect(printed.items.properties).toHaveProperty('createdAt');
      expect(printed.items.properties).not.toHaveProperty('stateVector');
      expect(mockClient.getNoteHistoryTags).not.toHaveBeenCalled();
    });
  });
});
