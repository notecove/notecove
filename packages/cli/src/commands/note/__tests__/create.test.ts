import { createCreateCommand } from '../create';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';
import type { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import os from 'os';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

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
    mockClient = {
      createNote: jest.fn() as unknown as jest.MockedFunction<APIClient['createNote']>,
    };

    // Mock utils
    (utils.getConfigOrFail as jest.Mock).mockReturnValue({
      config: { projectSlugPrefix: 'TEST', sharedSecret: 'secret' },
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

  it('should create note with just title', async () => {
    const mockNote = {
      id: 'new-note-123',
      title: 'New Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', 'New Note']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      title: 'New Note',
      folderId: null,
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

    await createCommand.parseAsync([
      'node',
      'test',
      'Note with Content',
      '--content',
      'This is the content',
    ]);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      title: 'Note with Content',
      folderId: null,
      content: 'This is the content',
      contentFormat: 'markdown',
    });
  });

  it('should create note with content from file', async () => {
    const mockNote = {
      id: 'new-note-789',
      title: 'Note from File',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    // Write test file
    const testFile = path.join(tempDir, 'test-content.md');
    fs.writeFileSync(testFile, '# Test\n\nContent from file', 'utf-8');

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', 'Note from File', '--content-file', testFile]);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      title: 'Note from File',
      folderId: null,
      content: '# Test\n\nContent from file',
      contentFormat: 'markdown',
    });
  });

  it('should create note in specific folder', async () => {
    const mockNote = {
      id: 'new-note-abc',
      title: 'Folder Note',
      folderId: 'folder-123',
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', 'Folder Note', '--folder', 'folder-123']);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      title: 'Folder Note',
      folderId: 'folder-123',
      content: undefined,
      contentFormat: 'markdown',
    });
  });

  it('should create note with text format', async () => {
    const mockNote = {
      id: 'new-note-text',
      title: 'Text Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync([
      'node',
      'test',
      'Text Note',
      '--content',
      'Plain text',
      '--format',
      'text',
    ]);

    expect(mockClient.createNote).toHaveBeenCalledWith({
      title: 'Text Note',
      folderId: null,
      content: 'Plain text',
      contentFormat: 'text',
    });
  });

  it('should output JSON when --json flag is used', async () => {
    const mockNote = {
      id: 'new-note-json',
      title: 'JSON Output',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.createNote!.mockResolvedValue(mockNote);

    await createCommand.parseAsync(['node', 'test', 'JSON Output', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "new-note-json"'));
  });

  it('should error when both --content and --content-file are specified', async () => {
    const testFile = path.join(tempDir, 'test.md');
    fs.writeFileSync(testFile, 'Content', 'utf-8');

    await expect(
      createCommand.parseAsync([
        'node',
        'test',
        'Bad Note',
        '--content',
        'Inline',
        '--content-file',
        testFile,
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Cannot specify both --content and --content-file')
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should error when content file does not exist', async () => {
    await expect(
      createCommand.parseAsync([
        'node',
        'test',
        'Bad Note',
        '--content-file',
        '/nonexistent/file.md',
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read file'),
      expect.anything()
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle API errors gracefully', async () => {
    mockClient.createNote!.mockRejectedValue(new Error('Server error'));

    await expect(createCommand.parseAsync(['node', 'test', 'Error Note'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Server error');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });
});
