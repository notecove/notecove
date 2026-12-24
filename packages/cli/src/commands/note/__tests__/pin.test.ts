import { createPinCommand, createUnpinCommand } from '../pin';
import * as utils from '../../../utils/index';
import type { Command } from 'commander';

// Mock dependencies
jest.mock('../../../utils/index', () => ({
  getConfigOrFail: jest.fn(),
  getClient: jest.fn(),
}));

const mockConfig = {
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
};

const mockNote = {
  id: 'note-123',
  title: 'My Note',
  sdId: 'sd-1',
  folderId: 'folder-1',
  pinned: true,
  created: 1000,
  modified: 2000,
  deleted: false,
  contentPreview: '',
  contentText: '',
  listPosition: null,
  folderListPosition: null,
  headingsJson: null,
};

describe('note pin command', () => {
  let pinCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    pinCommand = createPinCommand();

    mockClient = {
      updateNote: jest.fn().mockResolvedValue(mockNote),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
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

  it('should pin a note with human-readable output', async () => {
    await pinCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', { pinned: true });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('pinned'));
  });

  it('should output the updated note as JSON when --json is used', async () => {
    await pinCommand.parseAsync(['node', 'test', 'note-123', '--json']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', { pinned: true });

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe('note-123');
    expect(parsed.title).toBe('My Note');
  });

  it('should handle errors gracefully', async () => {
    mockClient.updateNote.mockRejectedValue(new Error('Note not found'));

    await expect(pinCommand.parseAsync(['node', 'test', 'note-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Note not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createPinCommand();
    await cmd.parseAsync(['node', 'test', 'note-123', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('pinned');
  });

  it('should print --json output validated through printJson() for a full realistic NoteCache-shaped fixture', async () => {
    const fullNote = {
      id: 'note-123',
      title: 'My Note',
      sdId: 'sd-1',
      folderId: 'folder-1',
      created: 1000,
      modified: 2000,
      deleted: false,
      pinned: true,
      contentPreview: '',
      contentText: '',
      listPosition: null,
      folderListPosition: null,
      headingsJson: null,
    };
    mockClient.updateNote.mockResolvedValue(fullNote);

    await pinCommand.parseAsync(['node', 'test', 'note-123', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNote);
  });
});

describe('note unpin command', () => {
  let unpinCommand: Command;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let mockClient: any;
  let consoleLogSpy: jest.SpyInstance;
  let consoleErrorSpy: jest.SpyInstance;
  let processExitSpy: jest.SpyInstance;

  beforeEach(() => {
    unpinCommand = createUnpinCommand();

    mockClient = {
      updateNote: jest.fn().mockResolvedValue({ ...mockNote, pinned: false }),
    };

    (utils.getConfigOrFail as jest.Mock).mockReturnValue(mockConfig);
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

  it('should unpin a note with human-readable output', async () => {
    await unpinCommand.parseAsync(['node', 'test', 'note-123']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', { pinned: false });
    expect(consoleLogSpy).toHaveBeenCalledWith(expect.stringContaining('unpinned'));
  });

  it('should output the updated note as JSON when --json is used', async () => {
    await unpinCommand.parseAsync(['node', 'test', 'note-123', '--json']);

    expect(mockClient.updateNote).toHaveBeenCalledWith('note-123', { pinned: false });

    const output = consoleLogSpy.mock.calls[0][0] as string;
    const parsed = JSON.parse(output);
    expect(parsed.id).toBe('note-123');
    expect(parsed.pinned).toBe(false);
  });

  it('should handle errors gracefully', async () => {
    mockClient.updateNote.mockRejectedValue(new Error('Note not found'));

    await expect(unpinCommand.parseAsync(['node', 'test', 'note-404'])).rejects.toThrow(
      'process.exit called'
    );

    expect(consoleErrorSpy).toHaveBeenCalledWith(expect.anything(), 'Note not found');
    expect(processExitSpy).toHaveBeenCalledWith(1);
  });

  it('should emit a valid JSON Schema when --json-schema flag is used', async () => {
    const cmd = createUnpinCommand();
    await cmd.parseAsync(['node', 'test', 'note-123', '--json-schema']);

    expect(consoleLogSpy).toHaveBeenCalledTimes(1);
    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed.$schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(printed.additionalProperties).toBe(false);
    expect(printed.properties).toHaveProperty('pinned');
  });

  it('should print --json output validated through printJson() for a full realistic NoteCache-shaped fixture', async () => {
    const fullNote = {
      id: 'note-123',
      title: 'My Note',
      sdId: 'sd-1',
      folderId: 'folder-1',
      created: 1000,
      modified: 2000,
      deleted: false,
      pinned: false,
      contentPreview: '',
      contentText: '',
      listPosition: null,
      folderListPosition: null,
      headingsJson: null,
    };
    mockClient.updateNote.mockResolvedValue(fullNote);

    await unpinCommand.parseAsync(['node', 'test', 'note-123', '--json']);

    const printed = JSON.parse((consoleLogSpy.mock.calls[0] as string[])[0]);
    expect(printed).toEqual(fullNote);
  });
});
