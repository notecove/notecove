import { createListCommand } from '../list';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

describe('note list command', () => {
  let listCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    // Create fresh command instance for each test
    listCommand = createListCommand();

    // Mock client
    mockClient = {
      listNotes: jest
        .fn<ReturnType<APIClient['listNotes']>, Parameters<APIClient['listNotes']>>()
        .mockResolvedValue({ notes: [] }),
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

  it('should list notes with default options', async () => {
    const mockNotes = [
      {
        id: '12345678-1234-1234-1234-123456789012',
        title: 'Test Note 1',
        modified: Date.now(),
        contentPreview: 'This is a preview of the note content',
      },
      {
        id: '87654321-4321-4321-4321-210987654321',
        title: 'Test Note 2',
        modified: Date.now() - 86400000,
        contentPreview: 'Another note preview',
      },
    ];

    mockClient.listNotes!.mockResolvedValue({ notes: mockNotes });

    await listCommand.parseAsync(['node', 'test']);

    expect(mockClient.listNotes).toHaveBeenCalledWith({
      folderId: undefined,
      limit: 50,
      offset: 0,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Notes (2)'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Note 1'));
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('Test Note 2'));
  });

  it('should list notes with folder filter', async () => {
    mockClient.listNotes!.mockResolvedValue({ notes: [] });

    await listCommand.parseAsync(['node', 'test', '--folder', 'folder-123']);

    expect(mockClient.listNotes).toHaveBeenCalledWith({
      folderId: 'folder-123',
      limit: 50,
      offset: 0,
    });
  });

  it('should list notes with custom limit and offset', async () => {
    mockClient.listNotes!.mockResolvedValue({ notes: [] });

    await listCommand.parseAsync(['node', 'test', '--limit', '10', '--offset', '5']);

    expect(mockClient.listNotes).toHaveBeenCalledWith({
      folderId: undefined,
      limit: 10,
      offset: 5,
    });
  });

  it('should output JSON when --json flag is used', async () => {
    const mockNotes = [
      {
        id: 'note-1',
        title: 'Note 1',
        sdId: 'sd-1',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
        deleted: false,
        pinned: false,
        contentPreview: '',
        listPosition: null,
        folderListPosition: null,
      },
    ];

    mockClient.listNotes!.mockResolvedValue({ notes: mockNotes });

    await listCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "note-1"'));
  });

  it('should print --json output validated through printJson() for a full realistic default-fields fixture', async () => {
    const fullNotes = [
      {
        id: 'note-full',
        title: 'Full Note',
        sdId: 'sd-1',
        folderId: null,
        created: 1700000000000,
        modified: 1700000000000,
        deleted: false,
        pinned: false,
        contentPreview: 'preview',
        listPosition: null,
        folderListPosition: null,
      },
    ];
    mockClient.listNotes!.mockResolvedValue({ notes: fullNotes });

    await listCommand.parseAsync(['node', 'test', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNotes);
  });

  it('should display message when no notes found', async () => {
    mockClient.listNotes!.mockResolvedValue({ notes: [] });

    await listCommand.parseAsync(['node', 'test']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No notes found'));
  });

  it('should handle errors gracefully', async () => {
    mockClient.listNotes!.mockRejectedValue(new Error('Network error'));

    await expect(listCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Network error');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should include pagination note in --json-format output', async () => {
    await listCommand.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/paginate|--offset/i);
  });

  it('command description should mention default limit', () => {
    expect(listCommand.description()).toMatch(/limit.*50|50.*limit/i);
  });

  it('should show truncation warning when results equal the limit', async () => {
    const fiftyNotes = Array.from({ length: 50 }, (_, i) => ({
      id: `note-${i}`,
      title: `Note ${i}`,
      modified: Date.now(),
      contentPreview: 'preview',
    }));
    mockClient.listNotes!.mockResolvedValue({ notes: fiftyNotes });

    await listCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).toMatch(/limit reached|--offset/i);
  });

  it('should not show truncation warning when results are fewer than the limit', async () => {
    const fewNotes = Array.from({ length: 5 }, (_, i) => ({
      id: `note-${i}`,
      title: `Note ${i}`,
      modified: Date.now(),
      contentPreview: 'preview',
    }));
    mockClient.listNotes!.mockResolvedValue({ notes: fewNotes });

    await listCommand.parseAsync(['node', 'test']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).not.toMatch(/limit reached/i);
  });

  it('should pass --fields through to the client call', async () => {
    mockClient.listNotes!.mockResolvedValue({ notes: [] });

    await listCommand.parseAsync(['node', 'test', '--fields', 'id,title,contentText']);

    expect(mockClient.listNotes).toHaveBeenCalledWith({
      folderId: undefined,
      limit: 50,
      offset: 0,
      fields: 'id,title,contentText',
    });
  });

  it('--json output only contains the fields the server returned', async () => {
    const mockNotes = [{ id: 'note-1', title: 'Note 1', contentText: 'Full text' }];
    mockClient.listNotes!.mockResolvedValue({ notes: mockNotes });

    await listCommand.parseAsync(['node', 'test', '--fields', 'id,title,contentText', '--json']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    const printed = JSON.parse(output) as Record<string, unknown>[];
    expect(printed).toEqual(mockNotes);
    expect(Object.keys(printed[0])).toEqual(['id', 'title', 'contentText']);
  });

  it('human-readable output degrades gracefully when --fields omits modified/contentPreview', async () => {
    const mockNotes = [{ id: 'note-1', title: 'Note 1' }];
    mockClient.listNotes!.mockResolvedValue({ notes: mockNotes });

    await listCommand.parseAsync(['node', 'test', '--fields', 'id,title']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    expect(output).not.toMatch(/Invalid Date/);
    expect(output).toContain('Note 1');
  });

  it('should emit a valid JSON Schema scoped to the default fields when --json-schema is used with no --fields', async () => {
    const cmd = createListCommand();
    await cmd.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    const itemSchema = printed.items;
    expect(itemSchema.additionalProperties).toBe(false);
    expect(itemSchema.properties).toHaveProperty('contentPreview');
    expect(itemSchema.properties).not.toHaveProperty('contentText');
    expect(itemSchema.properties).not.toHaveProperty('headingsJson');
  });

  it('should emit a JSON Schema scoped to exactly the requested --fields', async () => {
    const cmd = createListCommand();
    await cmd.parseAsync(['node', 'test', '--fields', 'id,title,contentText', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    const itemSchema = printed.items;
    expect(itemSchema.additionalProperties).toBe(false);
    expect(Object.keys(itemSchema.properties as object)).toEqual(['id', 'title', 'contentText']);
  });
});
