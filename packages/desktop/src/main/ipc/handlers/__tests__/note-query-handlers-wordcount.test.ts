/**
 * Tests for note.getFolderWordCount IPC handler
 */

import { ipcMain } from 'electron';
import { registerNoteQueryHandlers, unregisterNoteQueryHandlers } from '../note-query-handlers';
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

function getHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const call = calls.find(([ch]: [string]) => ch === channel);
  if (!call) throw new Error(`Handler for ${channel} not registered`);
  return call[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext() {
  const noteRepo = {
    getNoteContentTextsByFolder: jest.fn(),
    findByIdPrefix: jest.fn(),
  };

  const database = {
    getChildFolders: jest.fn().mockResolvedValue([]),
    getNoteRepository: jest.fn().mockReturnValue(noteRepo),
  };

  const ctx = {
    database,
    crdtManager: {},
    sdManager: {},
  } as unknown as HandlerContext;

  return { ctx, database, noteRepo };
}

describe('note.getFolderWordCount', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    unregisterNoteQueryHandlers();
  });

  it('should register the getFolderWordCount handler', () => {
    const { ctx } = createMockContext();
    registerNoteQueryHandlers(ctx);

    const channels = (ipcMain.handle as jest.Mock).mock.calls.map(([ch]: [string]) => ch);
    expect(channels).toContain('note:getFolderWordCount');
  });

  it('should return total word count for notes in a folder (no subfolders)', async () => {
    const { ctx, noteRepo } = createMockContext();
    noteRepo.getNoteContentTextsByFolder.mockResolvedValue([
      'hello world foo bar',
      'one two three',
    ]);

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:getFolderWordCount');

    const result = await handler({} as Event, 'sd1', 'folder1', false);
    expect(result).toBe(7); // 4 + 3
    expect(noteRepo.getNoteContentTextsByFolder).toHaveBeenCalledWith('folder1', 'sd1');
  });

  it('should include sub-folder notes when includeSubfolders is true', async () => {
    const { ctx, database, noteRepo } = createMockContext();

    // folder1 has child folder2; folder2 has child folder3
    database.getChildFolders.mockImplementation((folderId: string) => {
      if (folderId === 'folder1') return Promise.resolve([{ id: 'folder2' }]);
      if (folderId === 'folder2') return Promise.resolve([{ id: 'folder3' }]);
      return Promise.resolve([]);
    });

    noteRepo.getNoteContentTextsByFolder.mockImplementation(
      (folderId: string) => {
        if (folderId === 'folder1') return Promise.resolve(['one two']);
        if (folderId === 'folder2') return Promise.resolve(['three four five']);
        if (folderId === 'folder3') return Promise.resolve(['six']);
        return Promise.resolve([]);
      }
    );

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:getFolderWordCount');

    const result = await handler({} as Event, 'sd1', 'folder1', true);
    expect(result).toBe(6); // 2 + 3 + 1
  });

  it('should return 0 for empty folder', async () => {
    const { ctx, noteRepo } = createMockContext();
    noteRepo.getNoteContentTextsByFolder.mockResolvedValue([]);

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:getFolderWordCount');

    const result = await handler({} as Event, 'sd1', 'folder1', false);
    expect(result).toBe(0);
  });

  it('should handle notes with empty content', async () => {
    const { ctx, noteRepo } = createMockContext();
    noteRepo.getNoteContentTextsByFolder.mockResolvedValue(['', '   ', 'hello']);

    registerNoteQueryHandlers(ctx);
    const handler = getHandler('note:getFolderWordCount');

    const result = await handler({} as Event, 'sd1', 'folder1', false);
    expect(result).toBe(1);
  });
});
