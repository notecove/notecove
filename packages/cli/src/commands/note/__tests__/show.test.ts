import { showCommand, createShowCommand } from '../show';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note show command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    // Reset Commander option state so flags from a previous parseAsync() call
    // on this shared Command instance don't leak into the next test.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (showCommand as any)._optionValues = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (showCommand as any)._optionValueSources = {};

    // Mock client
    mockClient = {
      getNote: jest
        .fn<ReturnType<APIClient['getNote']>, Parameters<APIClient['getNote']>>()
        .mockResolvedValue({}),
      getNoteHistoryTags: jest.fn().mockResolvedValue([]),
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

  it('should show note with markdown content by default', async () => {
    const mockNote = {
      id: '12345678-1234-1234-1234-123456789012',
      title: 'Test Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content: '# Heading\n\nThis is some content.',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-123', 'markdown');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Note'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('# Heading'));
  });

  it('should show note with text format', async () => {
    const mockNote = {
      id: 'note-456',
      title: 'Plain Text Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content: 'Plain text content',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-456', '--format', 'text']);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-456', 'text');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Plain text content'));
    // No header bits
    const allOutput = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(allOutput).not.toMatch(/ID:/);
    expect(allOutput).not.toMatch(/Created:/);
    expect(allOutput).not.toMatch(/Content:/);
    expect(allOutput).not.toMatch(/Plain Text Note/);
  });

  it('should output ONLY plain text with --format text (no metadata headers)', async () => {
    const mockNote = {
      id: 'note-text-only',
      title: 'My Title',
      folderId: 'folder-xyz',
      created: new Date('2026-01-01').getTime(),
      modified: new Date('2026-01-02').getTime(),
      pinned: false,
      content: 'Just the text.',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-text-only', '--format', 'text']);

    // Must have been called exactly once with the content
    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    expect(consoleLogSpy).toHaveBeenCalledWith('Just the text.');
  });

  it('should show note with JSON format', async () => {
    const mockNote = {
      id: 'note-789',
      title: 'JSON Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      contentJson: { type: 'doc', content: [] },
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-789', '--format', 'json']);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-789', 'json');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Content (JSON)'));
  });

  it('should output full JSON when --json flag is used', async () => {
    const mockNote = {
      id: 'note-111',
      title: 'Full JSON Output',
      sdId: 'sd-1',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
      deleted: false,
      pinned: true,
      contentPreview: '',
      contentText: '',
      listPosition: null,
      folderListPosition: null,
      content: 'Content here',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-111', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "note-111"'));
  });

  it('should display pinned indicator for pinned notes', async () => {
    const mockNote = {
      id: 'note-222',
      title: 'Pinned Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: true,
      content: 'Pinned content',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-222']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Pinned'));
  });

  it('should display folder ID when present', async () => {
    const mockNote = {
      id: 'note-333',
      title: 'Note in Folder',
      folderId: 'folder-abc',
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content: 'Content',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-333']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('folder-abc'));
  });

  it('should default to format=json when bare --json is used (no --format) and strip redundant content field', async () => {
    const mockNote = {
      id: 'note-json-fix',
      title: 'JSON Fix Note',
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
      content: '{"type":"doc","content":[]}', // stringified duplicate
      contentJson: { type: 'doc', content: [] }, // actual structured data
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-json-fix', '--json']);

    // Bare --json (no explicit --format) should still default to requesting json format
    expect(mockClient.getNote).toHaveBeenCalledWith('note-json-fix', 'json');

    // The JSON output should include contentJson but NOT the redundant content field
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.contentJson).toEqual({ type: 'doc', content: [] });
    expect(parsed.content).toBeUndefined();
  });

  it('should honor an explicit --format when combined with --json and NOT strip content', async () => {
    const mockNote = {
      id: 'note-format-markdown-json',
      title: 'Markdown Plus JSON Note',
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
      content: '# Heading\n\nBody text.',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync([
      'node',
      'test',
      'note-format-markdown-json',
      '--format',
      'markdown',
      '--json',
    ]);

    // Explicit --format markdown must be honored, not overridden to 'json'
    expect(mockClient.getNote).toHaveBeenCalledWith('note-format-markdown-json', 'markdown');

    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.content).toBe('# Heading\n\nBody text.');
    expect(parsed.contentJson).toBeUndefined();
  });

  it('should strip content when --format json is explicitly combined with --json', async () => {
    const mockNote = {
      id: 'note-format-json-json',
      title: 'Explicit JSON Format Note',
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
      content: '{"type":"doc","content":[]}',
      contentJson: { type: 'doc', content: [] },
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync([
      'node',
      'test',
      'note-format-json-json',
      '--format',
      'json',
      '--json',
    ]);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-format-json-json', 'json');

    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.contentJson).toEqual({ type: 'doc', content: [] });
    expect(parsed.content).toBeUndefined();
  });

  describe('--raw', () => {
    it('mentions diff editing in its own description so agents discover it from that direction (gh#119)', () => {
      const option = showCommand.options.find((o) => o.long === '--raw');
      expect(option?.description).toMatch(/diff/i);
    });

    it('should output only the markdown body with no metadata header', async () => {
      const mockNote = {
        id: 'note-raw-1',
        title: 'Raw Note',
        folderId: 'folder-xyz',
        created: Date.now(),
        modified: Date.now(),
        pinned: true,
        content: '# Heading\n\nBody text.',
      };

      mockClient.getNote!.mockResolvedValue(mockNote);

      await showCommand.parseAsync(['node', 'test', 'note-raw-1', '--raw']);

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      expect(consoleLogSpy).toHaveBeenCalledWith('# Heading\n\nBody text.');
      const allOutput = consoleLogSpy.mock.calls.map((c) => String(c[0])).join('\n');
      expect(allOutput).not.toMatch(/ID:/);
      expect(allOutput).not.toMatch(/Created:/);
      expect(allOutput).not.toMatch(/Content:/);
      expect(allOutput).not.toMatch(/Raw Note/);
      expect(allOutput).not.toMatch(/Pinned/);
    });

    it('should output only the raw text body when combined with --format text', async () => {
      const mockNote = {
        id: 'note-raw-2',
        title: 'Raw Text Note',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        pinned: false,
        content: 'Just plain text.',
      };

      mockClient.getNote!.mockResolvedValue(mockNote);

      await showCommand.parseAsync(['node', 'test', 'note-raw-2', '--format', 'text', '--raw']);

      expect(mockClient.getNote).toHaveBeenCalledWith('note-raw-2', 'text');
      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      expect(consoleLogSpy).toHaveBeenCalledWith('Just plain text.');
    });

    it('should output only contentJson when combined with --format json', async () => {
      const mockNote = {
        id: 'note-raw-3',
        title: 'Raw JSON Note',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        pinned: false,
        contentJson: { type: 'doc', content: [] },
      };

      mockClient.getNote!.mockResolvedValue(mockNote);

      await showCommand.parseAsync(['node', 'test', 'note-raw-3', '--format', 'json', '--raw']);

      expect(consoleLogSpy).toHaveBeenCalledTimes(1);
      expect(consoleLogSpy).toHaveBeenCalledWith(
        JSON.stringify({ type: 'doc', content: [] }, null, 2)
      );
    });

    it('should error when combined with --json', async () => {
      await expect(
        showCommand.parseAsync(['node', 'test', 'note-raw-4', '--raw', '--json'])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('--raw and --json cannot be used together')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
      expect(mockClient.getNote).not.toHaveBeenCalled();
    });
  });

  it('should handle errors gracefully', async () => {
    mockClient.getNote!.mockRejectedValue(new Error('Note not found'));

    await expect(showCommand.parseAsync(['node', 'test', 'note-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Note not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should call getNote with markdown-with-comments format', async () => {
    const mockNote = {
      id: 'note-mwc-1',
      title: 'Note With Comments',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content:
        '# Note With Comments\n\nSome content.\n\n---\n## Comments\n\n**Thread abc123** (on: "Some content")\n- Drew: Great point\n',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync([
      'node',
      'test',
      'note-mwc-1',
      '--format',
      'markdown-with-comments',
    ]);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-mwc-1', 'markdown-with-comments');
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Note With Comments'));
  });

  it('should display comment block content from markdown-with-comments response', async () => {
    const mockNote = {
      id: 'note-mwc-2',
      title: 'Reviewed Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content:
        'Note body here.\n\n---\n## Comments\n\n**Thread abc123** (line 1, chars 1-4: "Note")\n- Drew: This needs work\n',
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync([
      'node',
      'test',
      'note-mwc-2',
      '--format',
      'markdown-with-comments',
    ]);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('## Comments'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Drew: This needs work'));
  });

  // ---------------------------------------------------------------------------
  // Historical view: --timestamp and --tag
  // ---------------------------------------------------------------------------

  describe('--timestamp', () => {
    it('should pass timestamp to getNote and show historical header', async () => {
      const mockNote = {
        id: 'note-ts-1',
        title: 'Historical Note',
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        content: 'Old content',
        historicalAt: 1500000,
      };
      mockClient.getNote.mockResolvedValue(mockNote);

      await showCommand.parseAsync(['node', 'test', 'note-ts-1', '--timestamp', '1500000']);

      expect(mockClient.getNote).toHaveBeenCalledWith('note-ts-1', 'markdown', '1500000');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('historical'));
    });
  });

  describe('--tag', () => {
    it('should resolve tag by name and pass historyTimestamp to getNote', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000000, historyTimestamp: 900000 },
      ]);
      mockClient.getNote.mockResolvedValue({
        id: 'note-tag-1',
        title: 'Tagged Note',
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        content: 'Content at v1.0',
        historicalAt: 900000,
      });

      await showCommand.parseAsync(['node', 'test', 'note-tag-1', '--tag', 'v1.0']);

      expect(mockClient.getNoteHistoryTags).toHaveBeenCalledWith('note-tag-1');
      expect(mockClient.getNote).toHaveBeenCalledWith('note-tag-1', 'markdown', 900000);
    });

    it('should use createdAt when tag has no historyTimestamp', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-2', name: 'current', createdAt: 2000000 },
      ]);
      mockClient.getNote.mockResolvedValue({
        id: 'note-tag-2',
        title: 'Note',
        folderId: null,
        created: 1000,
        modified: 2000,
        pinned: false,
        historicalAt: 2000000,
      });

      await showCommand.parseAsync(['node', 'test', 'note-tag-2', '--tag', 'current']);

      expect(mockClient.getNote).toHaveBeenCalledWith('note-tag-2', 'markdown', 2000000);
    });

    it('should error when tag name is not found', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v2.0', createdAt: 1000 },
      ]);

      await expect(
        showCommand.parseAsync(['node', 'test', 'note-notag', '--tag', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('No tag'));
    });

    it('should error when tag name is ambiguous', async () => {
      mockClient.getNoteHistoryTags.mockResolvedValue([
        { id: 'tag-1', name: 'v1.0', createdAt: 1000 },
        { id: 'tag-2', name: 'v1.0', createdAt: 2000 },
      ]);

      await expect(
        showCommand.parseAsync(['node', 'test', 'note-ambig', '--tag', 'v1.0'])
      ).rejects.toThrow();

      expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('ambiguous'));
    });
  });

  it('should document the real NoteCache field set in --json-format output', async () => {
    await showCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // getNote() (single-note query) returns full NoteCache fields, unlike note list
    // which only returns a partial set — these were missing from the doc.
    for (const field of [
      'deleted',
      'contentPreview',
      'contentText',
      'listPosition',
      'folderListPosition',
      'historicalAt',
    ]) {
      expect(output).toMatch(new RegExp(field));
    }
    // attachmentText doesn't exist on the real response (mapNoteRow drops it even
    // though SELECT * fetches the column) — must NOT be documented as present.
    expect(output).not.toMatch(/attachmentText/);
    // headingsJson is explicitly stripped by the GET /cli/notes/:noteId handler
    // (an internal DB cache field; callers should use the /headings endpoint
    // instead) — the real note show --json response never contains it, so the
    // doc must not document it as a present field (gh#123 drift fix). It may
    // still be mentioned prose-wise to explain the omission.
    expect(output).not.toMatch(/headingsJson\s+string/);
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createShowCommand();
    await cmd.parseAsync(['node', 'test', 'note-123', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).not.toHaveProperty('headingsJson');
    expect(printed.properties).toHaveProperty('content');
  });

  it('should print --json output validated through printJson() for a full realistic fixture', async () => {
    const fullNote = {
      id: 'note-show-full',
      title: 'Full Note',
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
    mockClient.getNote!.mockResolvedValue(fullNote);

    await showCommand.parseAsync(['node', 'test', 'note-show-full', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNote);
  });
});
