import { createEditCommand } from '../edit';
import * as utils from '../../../utils/index';
import * as contentSource from '../../../utils/content-source';
import { ApiError } from '../../../client/api-client';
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

describe('note edit command', () => {
  let editCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let tempDir: string;

  beforeEach(() => {
    // Create fresh command instance for each test
    editCommand = createEditCommand();

    // Create temp directory for file tests
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'note-edit-test-'));

    // Mock client
    mockClient = createMockAPIClient({
      updateNote: jest.fn(),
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

  it('should update note title only', async () => {
    const mockNote = {
      id: 'note-123',
      title: 'Updated Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-123', '--title', 'Updated Title']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', {
      title: 'Updated Title',
      content: undefined,
      appendContent: undefined,
      contentFormat: 'markdown',
      replace: undefined,
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('updated successfully'));
  });

  it('should pass confirmPlaintext when --allow-plaintext is set', async () => {
    mockClient.updateNote!.mockResolvedValue({
      id: 'note-123',
      title: 'T',
      folderId: 'f',
      created: Date.now(),
      modified: Date.now(),
    });

    await editCommand.parseAsync([
      'node',
      'test',
      'note-123',
      '--folder',
      'f',
      '--allow-plaintext',
    ]);

    expect(mockClient.updateNote).toHaveBeenCalledWith(
      'note-123',
      expect.objectContaining({ folderId: 'f', confirmPlaintext: true })
    );
  });

  it('should replace note content', async () => {
    const mockNote = {
      id: 'note-456',
      title: 'Note Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-456', '--content', 'New content']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-456', {
      title: undefined,
      content: 'New content',
      appendContent: undefined,
      contentFormat: 'markdown',
      replace: undefined,
    });
  });

  it('should pass replace:true when --replace flag is set', async () => {
    const mockNote = {
      id: 'note-replace',
      title: 'Note Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync([
      'node',
      'test',
      'note-replace',
      '--content',
      'New content',
      '--replace',
    ]);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-replace', {
      title: undefined,
      content: 'New content',
      appendContent: undefined,
      contentFormat: 'markdown',
      replace: true,
    });
  });

  it('should replace note content from file', async () => {
    const mockNote = {
      id: 'note-789',
      title: 'Note Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    // Write test file
    const testFile = path.join(tempDir, 'new-content.md');
    fs.writeFileSync(testFile, '# New Content\n\nReplacement text', 'utf-8');

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-789', '--content-file', testFile]);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-789', {
      title: undefined,
      content: '# New Content\n\nReplacement text',
      appendContent: undefined,
      contentFormat: 'markdown',
      replace: undefined,
    });
  });

  it('should append content to note', async () => {
    const mockNote = {
      id: 'note-abc',
      title: 'Note Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-abc', '--append', 'Additional content']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-abc', {
      title: undefined,
      content: undefined,
      appendContent: 'Additional content',
      contentFormat: 'markdown',
      replace: undefined,
    });
  });

  it('should append content from file', async () => {
    const mockNote = {
      id: 'note-def',
      title: 'Note Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    // Write test file
    const testFile = path.join(tempDir, 'append-content.md');
    fs.writeFileSync(testFile, 'Content to append', 'utf-8');

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-def', '--append-file', testFile]);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-def', {
      title: undefined,
      content: undefined,
      appendContent: 'Content to append',
      contentFormat: 'markdown',
      replace: undefined,
    });
  });

  it('should update with text format', async () => {
    const mockNote = {
      id: 'note-text',
      title: 'Text Note',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync([
      'node',
      'test',
      'note-text',
      '--content',
      'Plain text',
      '--format',
      'text',
    ]);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-text', {
      title: undefined,
      content: 'Plain text',
      appendContent: undefined,
      contentFormat: 'text',
      replace: undefined,
    });
  });

  it('should update both title and content', async () => {
    const mockNote = {
      id: 'note-both',
      title: 'New Title',
      folderId: null,
      created: Date.now(),
      modified: Date.now(),
    };

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync([
      'node',
      'test',
      'note-both',
      '--title',
      'New Title',
      '--content',
      'New content',
    ]);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-both', {
      title: 'New Title',
      content: 'New content',
      appendContent: undefined,
      contentFormat: 'markdown',
      replace: undefined,
    });
  });

  it('should output JSON when --json flag is used', async () => {
    const mockNote = {
      id: 'note-json',
      title: 'JSON Output',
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

    mockClient.updateNote!.mockResolvedValue(mockNote);

    await editCommand.parseAsync(['node', 'test', 'note-json', '--title', 'New', '--json']);

    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('"id": "note-json"'));
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createEditCommand();
    await cmd.parseAsync(['node', 'test', 'note-123', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('headingsJson');
  });

  it('should print --json output validated through printJson() for a full realistic NoteCache-shaped fixture', async () => {
    const fullNote = {
      id: 'note-edited',
      title: 'Edited',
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
    mockClient.updateNote!.mockResolvedValue(fullNote);

    await editCommand.parseAsync(['node', 'test', 'note-edited', '--title', 'Edited', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNote);
  });

  it('should error when multiple content sources are specified', async () => {
    await expect(
      editCommand.parseAsync(['node', 'test', 'note-err', '--content', 'Text', '--append', 'More'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('--diff'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should error when content file does not exist', async () => {
    await expect(
      editCommand.parseAsync(['node', 'test', 'note-err', '--content-file', '/nonexistent/file.md'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read file'),
      expect.anything()
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should error when append file does not exist', async () => {
    await expect(
      editCommand.parseAsync([
        'node',
        'test',
        'note-err',
        '--append-file',
        '/nonexistent/append.md',
      ])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read file'),
      expect.anything()
    );
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle API errors gracefully', async () => {
    mockClient.updateNote!.mockRejectedValue(new Error('Update failed'));

    await expect(
      editCommand.parseAsync(['node', 'test', 'note-err', '--title', 'New'])
    ).rejects.toThrow('process.exit called');

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Update failed');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  describe('stdin via --content-file -', () => {
    it('should replace note content from stdin', async () => {
      const mockNote = {
        id: 'note-stdin',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce(
        '# Stdin Content\n\nPiped in'
      );
      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-stdin', '--content-file', '-']);

      expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
      expect(mockClient.updateNote).toHaveBeenCalledWith(
        'note-stdin',
        expect.objectContaining({ content: '# Stdin Content\n\nPiped in' })
      );
    });

    it('should append content from stdin via --append-file -', async () => {
      const mockNote = {
        id: 'note-stdin-append',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce('Appended from stdin');
      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-stdin-append', '--append-file', '-']);

      expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
      expect(mockClient.updateNote).toHaveBeenCalledWith(
        'note-stdin-append',
        expect.objectContaining({ appendContent: 'Appended from stdin' })
      );
    });

    it('should apply diff from stdin via --diff-file -', async () => {
      const mockNote = {
        id: 'note-stdin-diff',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      const diffContent = '--- a/note\n+++ b/note\n@@ -1 +1 @@\n-old\n+new\n';
      (contentSource.readContentFromPath as jest.Mock).mockResolvedValueOnce(diffContent);
      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-stdin-diff', '--diff-file', '-']);

      expect(contentSource.readContentFromPath).toHaveBeenCalledWith('-');
      expect(mockClient.updateNote).toHaveBeenCalledWith(
        'note-stdin-diff',
        expect.objectContaining({ diffContent })
      );
    });
  });

  describe('--diff-file', () => {
    it('should read diff from file and pass as diffContent', async () => {
      const mockNote = {
        id: 'note-diff',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      const diffContent =
        ['--- a/note', '+++ b/note', '@@ -1,1 +1,1 @@', '-old line', '+new line'].join('\n') + '\n';

      const testFile = path.join(tempDir, 'patch.diff');
      fs.writeFileSync(testFile, diffContent, 'utf-8');

      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-diff', '--diff-file', testFile]);

      expect(mockClient.updateNote).toHaveBeenCalledWith('note-diff', {
        title: undefined,
        content: undefined,
        appendContent: undefined,
        diffContent,
        contentFormat: 'markdown',
        replace: undefined,
      });
    });

    it('should error when --diff-file is combined with --content', async () => {
      const testFile = path.join(tempDir, 'patch.diff');
      fs.writeFileSync(testFile, '--- a\n+++ b\n', 'utf-8');

      await expect(
        editCommand.parseAsync([
          'node',
          'test',
          'note-err',
          '--diff-file',
          testFile,
          '--content',
          'text',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Can only specify one of')
      );
    });

    it('should error when --diff-file is combined with --append', async () => {
      const testFile = path.join(tempDir, 'patch.diff');
      fs.writeFileSync(testFile, '--- a\n+++ b\n', 'utf-8');

      await expect(
        editCommand.parseAsync([
          'node',
          'test',
          'note-err',
          '--diff-file',
          testFile,
          '--append',
          'text',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Can only specify one of')
      );
    });

    it('should error when diff file does not exist', async () => {
      await expect(
        editCommand.parseAsync([
          'node',
          'test',
          'note-err',
          '--diff-file',
          '/nonexistent/patch.diff',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Failed to read file'),
        expect.anything()
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('should show success message after applying diff', async () => {
      const mockNote = {
        id: 'note-diff-ok',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      const testFile = path.join(tempDir, 'patch2.diff');
      fs.writeFileSync(testFile, '--- a\n+++ b\n@@ -1 +1 @@\n-x\n+y\n', 'utf-8');

      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-diff-ok', '--diff-file', testFile]);

      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('updated successfully'));
    });
  });

  describe('--diff', () => {
    it('should pass inline diff as diffContent to updateNote', async () => {
      const mockNote = {
        id: 'note-diff-inline',
        title: 'Note Title',
        folderId: null,
        created: Date.now(),
        modified: Date.now(),
      };

      const diffText = '--- a/note\n+++ b/note\n@@ -1 +1 @@\n-old\n+new\n';
      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-diff-inline', '--diff', diffText]);

      expect(mockClient.updateNote).toHaveBeenCalledWith(
        'note-diff-inline',
        expect.objectContaining({ diffContent: diffText })
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('updated successfully'));
    });

    it('should error when --diff is combined with --content', async () => {
      await expect(
        editCommand.parseAsync([
          'node',
          'test',
          'note-err',
          '--diff',
          '--- a\n+++ b\n',
          '--content',
          'text',
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Can only specify one of')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });

    it('should error when --diff is combined with --diff-file', async () => {
      const testFile = path.join(tempDir, 'patch.diff');
      fs.writeFileSync(testFile, '--- a\n+++ b\n', 'utf-8');

      await expect(
        editCommand.parseAsync([
          'node',
          'test',
          'note-err',
          '--diff',
          '--- a\n+++ b\n',
          '--diff-file',
          testFile,
        ])
      ).rejects.toThrow('process.exit called');

      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Can only specify one of')
      );
      expect(processExitSpy).toHaveBeenCalledWith(1);
    });
  });

  describe('--folder', () => {
    it('should pass folderId to updateNote', async () => {
      const mockNote = {
        id: 'note-fold',
        title: 'Folder Note',
        folderId: 'folder-abc',
        created: Date.now(),
        modified: Date.now(),
      };
      mockClient.updateNote!.mockResolvedValue(mockNote);

      await editCommand.parseAsync(['node', 'test', 'note-fold', '--folder', 'folder-abc']);

      expect(mockClient.updateNote).toHaveBeenCalledWith(
        'note-fold',
        expect.objectContaining({ folderId: 'folder-abc' })
      );
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('updated successfully'));
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    });

    it('should print cross-SD warning to stderr when server returns a new note ID', async () => {
      const newNote = {
        id: 'note-new-id',
        title: 'Moved Note',
        folderId: 'cross-sd-folder',
        created: Date.now(),
        modified: Date.now(),
      };
      mockClient.updateNote!.mockResolvedValue(newNote);

      await editCommand.parseAsync(['node', 'test', 'note-old-id', '--folder', 'cross-sd-folder']);

      const stderrOutput = consoleErrorSpy.mock.calls.flat().join(' ');
      expect(stderrOutput).toContain('note-new-id');
      expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('note-new-id'));
    });

    it('should include new note ID in --json output for cross-SD move', async () => {
      const newNote = {
        id: 'note-new-json',
        title: 'Moved Note JSON',
        sdId: 'sd-1',
        folderId: 'cross-sd-folder',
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
      mockClient.updateNote!.mockResolvedValue(newNote);

      await editCommand.parseAsync([
        'node',
        'test',
        'note-old-json',
        '--folder',
        'cross-sd-folder',
        '--json',
      ]);

      const jsonOutput = consoleLogSpy.mock.calls.flat().join('');
      expect(jsonOutput).toContain('"id": "note-new-json"');
      const stderrOutput = consoleErrorSpy.mock.calls.flat().join(' ');
      expect(stderrOutput).toContain('note-new-json');
    });
  });

  describe('--diff/--diff-file help text (gh#119)', () => {
    it('describes --diff as requiring --raw-fetched content', () => {
      const option = editCommand.options.find((o) => o.long === '--diff');
      expect(option?.description).toContain('--raw');
    });

    it('describes --diff-file as requiring --raw-fetched content', () => {
      const option = editCommand.options.find((o) => o.long === '--diff-file');
      expect(option?.description).toContain('--raw');
    });
  });

  describe('ApiError error formatting', () => {
    it('should print clean error message when ApiError is thrown (no JSON wrapper)', async () => {
      mockClient.updateNote!.mockRejectedValue(
        new ApiError('Failed to apply diff: Context mismatch at line 5: expected "foo", got "bar"')
      );

      await expect(
        editCommand.parseAsync(['node', 'test', 'note-err', '--diff', '--- a\n+++ b\n'])
      ).rejects.toThrow('process.exit called');

      // Should show the clean message without "Request failed: 400 {..." wrapper
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.anything(),
        'Failed to apply diff: Context mismatch at line 5: expected "foo", got "bar"'
      );
      // Should NOT contain raw JSON wrapper
      const allCalls = consoleErrorSpy.mock.calls.flat().join(' ');
      expect(allCalls).not.toContain('Request failed: 400');
      expect(allCalls).not.toContain('"error":');
    });

    it('should print context block when ApiError has context', async () => {
      const ctx = '  3: before line\n→ 4: mismatched line  <-- here\n  5: after line';
      mockClient.updateNote!.mockRejectedValue(
        new ApiError('Failed to apply diff: Context mismatch at line 4', ctx)
      );

      await expect(
        editCommand.parseAsync(['node', 'test', 'note-err', '--diff', '--- a\n+++ b\n'])
      ).rejects.toThrow('process.exit called');

      const allCalls = consoleErrorSpy.mock.calls.flat().join(' ');
      expect(allCalls).toContain(ctx);
    });

    it('should print hint to re-fetch note when diff error occurs', async () => {
      mockClient.updateNote!.mockRejectedValue(
        new ApiError('Failed to apply diff: Hunk starts at line 10 but file only has 5 lines')
      );

      await expect(
        editCommand.parseAsync(['node', 'test', 'note-hint', '--diff', '--- a\n+++ b\n'])
      ).rejects.toThrow('process.exit called');

      const allCalls = [...consoleErrorSpy.mock.calls, ...consoleLogSpy.mock.calls]
        .flat()
        .join(' ');
      expect(allCalls).toContain('notecove note show');
      expect(allCalls).toContain('--format markdown');
      // gh#119: the hint must tell the agent to use --raw, since plain
      // `--format markdown` output includes a metadata header that breaks
      // diff application.
      expect(allCalls).toContain('--raw');
    });

    it('should not print hint for non-diff ApiErrors', async () => {
      mockClient.updateNote!.mockRejectedValue(new ApiError('Note not found'));

      await expect(
        editCommand.parseAsync(['node', 'test', 'note-missing', '--title', 'New'])
      ).rejects.toThrow('process.exit called');

      const allCalls = [...consoleErrorSpy.mock.calls, ...consoleLogSpy.mock.calls]
        .flat()
        .join(' ');
      expect(allCalls).not.toContain('notecove note show');
    });
  });
});
