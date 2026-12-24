import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import type { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createMockAPIClient } from '../../../__tests__/test-utils';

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

describe('note create command', () => {
  let createCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    // Create fresh command instance for each test
    createCommand = createCreateCommand();

    // Create temp directory for file tests
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-create-test-'));

    // Mock client
    mockClient = createMockAPIClient({
      createNote: jest.fn(),
    });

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

    // Clean up temp directory
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('should create note with no content', async () => {
    const mockNote = {
      id: 'new-note-123',
      title: 'Untitled',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: undefined,
      content: undefined,
      contentFormat: 'markdown',
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('created successfully'));
  });

  it('should create note with inline content', async () => {
    const mockNote = {
      id: 'new-note-456',
      title: 'Note with Content',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--content', 'This is the content']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: undefined,
      content: 'This is the content',
      contentFormat: 'markdown',
    });
  });

  it('should create note with content from file', async () => {
    const mockNote = {
      id: 'new-note-789',
      title: 'Test',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    // Write test file
    const testFile = path.join(tempDir, 'test-content.md');
    fs.writeFileSync(testFile, '# Test\n\nContent from file', 'utf-8');

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--content-file', testFile]);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: undefined,
      content: '# Test\n\nContent from file',
      contentFormat: 'markdown',
    });
  });

  it('should create note in specific folder', async () => {
    const mockNote = {
      id: 'new-note-abc',
      title: 'Untitled',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--folder', 'folder-123']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: 'folder-123',
      sdId: undefined,
      content: undefined,
      contentFormat: 'markdown',
    });
  });

  it('should create note with text format', async () => {
    const mockNote = {
      id: 'new-note-text',
      title: 'Plain text',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--content', 'Plain text', '--format', 'text']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: undefined,
      content: 'Plain text',
      contentFormat: 'text',
    });
  });

  it('should pass title when --title flag is used', async () => {
    const mockNote = {
      id: 'new-note-titled',
      title: 'My Explicit Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync([
      'node',
      'test',
      '--title',
      'My Explicit Title',
      '--content',
      'Some body text',
    ]);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: undefined,
      content: 'Some body text',
      contentFormat: 'markdown',
      title: 'My Explicit Title',
    });
  });

  it('should output JSON when --json flag is used', async () => {
    const mockNote = {
      id: 'new-note-json',
      title: 'Untitled',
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
      headingsJson: null,
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "new-note-json"'));
  });

  it('should pass sdId when --sd flag is used', async () => {
    const mockNote = {
      id: 'new-note-sd',
      title: 'Untitled',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--sd', 'sd-123']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      folderId: null,
      sdId: 'sd-123',
      content: undefined,
      contentFormat: 'markdown',
    });
  });

  it('should error when both --content and --content-file are specified', async () => {
    const testFile = path.join(tempDir, 'test.md');
    fs.writeFileSync(testFile, 'Content', 'utf-8');

    await expect(
      createCommand.parseAsync(['node', 'test', '--content', 'Inline', '--content-file', testFile])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Cannot specify both --content and --content-file')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should error when content file does not exist', async () => {
    await expect(
      createCommand.parseAsync(['node', 'test', '--content-file', '/nonexistent/file.md'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read file'),
      expect.anything()
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle API errors gracefully', async () => {
    mockClient.createNote!.mockRejectedValue(new Error('Server error'));

    await expect(createCommand.parseAsync(['node', 'test'])).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should create note with stdin content when --content-file is -', async () => {
    const mockNote = {
      id: 'new-note-stdin',
      title: 'From Stdin',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce(
      '# From Stdin\n\nContent piped in'
    );
    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--content-file', '-']);

    expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
    expect(mockClient.createNote).toHaveBeenCalledWith(
      expect.objectContaining({ content: '# From Stdin\n\nContent piped in' })
    );
  });

  it('should validate --sd matches folder sdId when both --folder and --sd are given', async () => {
    const clientWithGetFolder = createMockAPIClient({
      createNote: jest.fn(),
      getFolder: jest.fn().mockResolvedValue({
        folder: {
          id: 'folder-123',
          name: 'My Folder',
          parentId: null,
          sdId: 'sd-abc',
          path: 'My Folder',
          noteCount: 0,
          taskCount: 0,
          childCount: 0,
          order: 0,
          deleted: false,
          children: [],
        },
      }),
    });
    (utils.getClient as jest.Mock).mockResolvedValue(clientWithGetFolder);

    const mockNote = {
      id: 'note-validated',
      title: 'Test',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
    };
    (clientWithGetFolder.createNote as jest.Mock).mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', '--folder', 'folder-123', '--sd', 'sd-abc']);

    expect(clientWithGetFolder.getFolder).toHaveBeenCalledWith('folder-123');
    expect(clientWithGetFolder.createNote).toHaveBeenCalledWith({
      folderId: 'folder-123',
      sdId: 'sd-abc',
      content: undefined,
      contentFormat: 'markdown',
    });
  });

  it('should error when --sd does not match folder sdId', async () => {
    const clientWithGetFolder = createMockAPIClient({
      createNote: jest.fn(),
      getFolder: jest.fn().mockResolvedValue({
        folder: {
          id: 'folder-123',
          name: 'My Folder',
          parentId: null,
          sdId: 'sd-abc',
          path: 'My Folder',
          noteCount: 0,
          taskCount: 0,
          childCount: 0,
          order: 0,
          deleted: false,
          children: [],
        },
      }),
    });
    (utils.getClient as jest.Mock).mockResolvedValue(clientWithGetFolder);

    await expect(
      createCommand.parseAsync(['node', 'test', '--folder', 'folder-123', '--sd', 'sd-wrong'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('sd-abc'));
    expect(clientWithGetFolder.createNote).not.toHaveBeenCalled();
  });

  it('should document the real field set in --json-format output', async () => {
    const cmd = createCreateCommand();
    await cmd.parseAsync(['node', 'test', '--json-format']);

    const output = (consoleLogSpy.mock.calls as string[][])
      .map((args) => args.join(' '))
      .join('\n');
    // note create returns the full NoteCache shape (unlike note show, which strips
    // headingsJson and adds content/contentJson/historicalAt) — the doc must list
    // headingsJson here rather than delegate to note show's field list.
    for (const field of ['contentText', 'pinned', 'deleted', 'listPosition', 'headingsJson']) {
      expect(output).toMatch(new RegExp(field));
    }
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createCreateCommand();
    await cmd.parseAsync(['node', 'test', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('headingsJson');
  });

  it('should print --json output validated through printJson() for a full realistic NoteCache-shaped fixture', async () => {
    const fullNote = {
      id: 'note-full',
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
      headingsJson: null,
    };
    mockClient.createNote!.mockResolvedValue(fullNote);

    await createCommand.parseAsync(['node', 'test', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNote);
  });
});
