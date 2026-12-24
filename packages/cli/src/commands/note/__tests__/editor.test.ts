import { createEditorCommand } from '../editor';
import * as utils from '../../../utils/index';
import type { APIClient } from '../../../client/api-client';
import fs from 'fs/promises';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

jest.mock('fs/promises');
jest.mock('child_process');

describe('note editor command', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;
  let editorCommand: ReturnType<typeof createEditorCommand>;

  beforeEach(() => {
    // Create fresh command instance
    editorCommand = createEditorCommand();

    // Mock client
    mockClient = {
      getNote: jest
        .fn<ReturnType<APIClient['getNote']>, Parameters<APIClient['getNote']>>()
        .mockResolvedValue({
          id: 'note-123',
          title: 'Test Note',
          content: 'Original content',
        }),
      updateNote: jest
        .fn<ReturnType<APIClient['updateNote']>, Parameters<APIClient['updateNote']>>()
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

    // Mock file system
    (fs.writeFile as jest.Mock).mockResolvedValue(undefined);
    (fs.readFile as jest.Mock).mockResolvedValue('Modified content');
    (fs.unlink as jest.Mock).mockResolvedValue(undefined);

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

  const mockEditorProcess = (exitCode: number | null = 0) => {
    const mockProcess = new EventEmitter() as EventEmitter & { pid?: number };
    mockProcess.on = jest.fn(
      (event: string, handler: (code: number | null, signal: string | null) => void) => {
        if (event === 'exit') {
          // Simulate editor closing
          setTimeout(() => handler(exitCode, null), 0);
        }
        return mockProcess;
      }
    );
    (spawn as jest.Mock).mockReturnValue(mockProcess);
    return mockProcess;
  };

  it('should open note in editor and update on changes', async () => {
    mockEditorProcess(0);

    await editorCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.getNote).toHaveBeenCalledWith('note-123', 'markdown');
    expect(fs.writeFile).toHaveBeenCalledWith(
      expect.stringContaining('notecove-note-123.md'),
      'Original content',
      'utf8'
    );
    expect(spawn).toHaveBeenCalled();
    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', {
      content: 'Modified content',
      contentFormat: 'markdown',
    });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('updated successfully'));
  });

  it('should not update note if content unchanged', async () => {
    mockEditorProcess(0);
    (fs.readFile as jest.Mock).mockResolvedValue('Original content');

    await editorCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.updateNote).not.toHaveBeenCalled();
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('No changes detected'));
  });

  it('should clean up temp file after completion', async () => {
    mockEditorProcess(0);

    await editorCommand.parseAsync(['node', 'test', 'note-123']);

    expect(fs.unlink).toHaveBeenCalledWith(expect.stringContaining('notecove-note-123.md'));
  });

  it('should handle editor errors', async () => {
    const mockProcess = new EventEmitter() as EventEmitter & { pid?: number };
    mockProcess.on = jest.fn((event: string, handler: (error: Error) => void) => {
      if (event === 'error') {
        setTimeout(() => handler(new Error('Editor not found')), 0);
      }
      return mockProcess;
    });
    (spawn as jest.Mock).mockReturnValue(mockProcess);

    await expect(editorCommand.parseAsync(['node', 'test', 'note-123'])).rejects.toThrow();
  });

  it('should handle non-zero exit codes', async () => {
    mockEditorProcess(1);

    await expect(editorCommand.parseAsync(['node', 'test', 'note-123'])).rejects.toThrow();
  });

  it('should respect EDITOR environment variable', async () => {
    const originalEditor = process.env.EDITOR;
    process.env.EDITOR = 'nano';
    mockEditorProcess(0);

    await editorCommand.parseAsync(['node', 'test', 'note-123']);

    expect(spawn).toHaveBeenCalledWith(
      'nano',
      expect.arrayContaining([expect.stringContaining('notecove-note-123.md')]),
      expect.any(Object)
    );

    process.env.EDITOR = originalEditor;
  });

  it('should add --wait flag for non-blocking editors when flag is set', async () => {
    const originalEditor = process.env.EDITOR;
    process.env.EDITOR = 'code';
    mockEditorProcess(0);

    await editorCommand.parseAsync(['node', 'test', 'note-123', '--wait']);

    expect(spawn).toHaveBeenCalledWith(
      'code',
      expect.arrayContaining(['--wait']),
      expect.any(Object)
    );

    process.env.EDITOR = originalEditor;
  });

  it('should handle note fetch errors', async () => {
    mockClient.getNote.mockRejectedValue(new Error('Note not found'));

    await expect(editorCommand.parseAsync(['node', 'test', 'note-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Note not found'));
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should handle update errors', async () => {
    mockEditorProcess(0);
    mockClient.updateNote.mockRejectedValue(new Error('Update failed'));

    await expect(editorCommand.parseAsync(['node', 'test', 'note-123'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.stringContaining('Update failed'));
  });
});
