import { showCommand } from '../show';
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
    // Mock client
    mockClient = {
      getNote: jest
        .fn<ReturnType<APIClient['getNote']>, Parameters<APIClient['getNote']>>()
        .mockResolvedValue({}),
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
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
      pinned: true,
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

  it('should force format=json when --json is used and strip redundant content field', async () => {
    // Reset commander state from previous tests
    showCommand.setOptionValue('json', undefined);
    showCommand.setOptionValue('format', 'markdown');

    const mockNote = {
      id: 'note-json-fix',
      title: 'JSON Fix Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
      pinned: false,
      content: '{"type":"doc","content":[]}', // stringified duplicate
      contentJson: { type: 'doc', content: [] }, // actual structured data
    };

    mockClient.getNote!.mockResolvedValue(mockNote);

    await showCommand.parseAsync(['node', 'test', 'note-json-fix', '--json']);

    // Should request json format to get contentJson
    expect(mockClient.getNote).toHaveBeenCalledWith('note-json-fix', 'json');

    // The JSON output should include contentJson but NOT the redundant content field
    const jsonOutput = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(jsonOutput) as Record<string, unknown>;
    expect(parsed.contentJson).toEqual({ type: 'doc', content: [] });
    expect(parsed.content).toBeUndefined();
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
    showCommand.setOptionValue('json', undefined);
    showCommand.setOptionValue('format', 'markdown');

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
    showCommand.setOptionValue('json', undefined);
    showCommand.setOptionValue('format', 'markdown');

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
});
