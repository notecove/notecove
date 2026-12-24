/**
 * export:getNotesForExport IPC Handler Tests
 *
 * Mirrors get-tasks-for-export-handler.test.ts. Until gh#104's loadContentForExport
 * refactor, this handler had no dedicated test file at all — only the happy path was
 * covered indirectly via export-service.test.ts (renderer side).
 */

import {
  createAllMocks,
  castMocksToReal,
  buildHandlerDeps,
  resetUuidCounter,
  clearHandlerRegistry,
  invokeHandler,
  type AllMocks,
} from './test-utils';

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('electron', () => ({
  ipcMain: require('./test-utils').createMockIpcMain(),
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
    fromWebContents: jest.fn(() => ({ id: 1 })),
    getFocusedWindow: jest.fn(() => ({ id: 1 })),
  },
  dialog: {
    showSaveDialog: jest.fn(),
    showOpenDialog: jest.fn(),
    showMessageBox: jest.fn(),
  },
  app: {
    getPath: jest.fn((name: string) => (name === 'userData' ? '/mock/user/data' : `/mock/${name}`)),
  },
}));
/* eslint-enable @typescript-eslint/no-require-imports */

import { IPCHandlers } from '../../handlers';
import * as Y from 'yjs';

describe('export:getNotesForExport', () => {
  let handlers: IPCHandlers;
  let mocks: AllMocks;
  let mockLogger: { debug: jest.Mock; info: jest.Mock; warn: jest.Mock; error: jest.Mock };

  beforeEach(() => {
    resetUuidCounter();
    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    mockLogger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    handlers = new IPCHandlers(buildHandlerDeps(realMocks, { logger: mockLogger }));
  });

  afterEach(() => {
    handlers.destroy();
    clearHandlerRegistry();
  });

  function setupMockNote(noteId: string, title: string, sdId: string): void {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([
      {
        id: noteId,
        title,
        sdId,
        folderId: 'folder-1',
        pinned: false,
        created: 1000,
        modified: 2000,
        deleted: false,
      },
    ]);

    mocks.crdtManager.loadNote.mockResolvedValue(undefined);

    const doc = new Y.Doc();
    const content = doc.getXmlFragment('content');
    const p = new Y.XmlElement('paragraph');
    const text = new Y.XmlText();
    text.insert(0, 'Note body');
    p.insert(0, [text]);
    content.insert(0, [p]);

    mocks.crdtManager.getDocument.mockReturnValue(doc);
  }

  it('returns body content for a note id, loading via loadNote(noteId, sdId)', async () => {
    setupMockNote('note-123', 'Shopping list', 'sd-1');

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<
      { id: string; title: string; sdId: string; content: unknown; isEmpty: boolean }[]
    >('export:getNotesForExport', mockEvent, ['note-123']);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'note-123',
      title: 'Shopping list',
      sdId: 'sd-1',
      isEmpty: false,
    });
    expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('note-123', 'sd-1', false);
  });

  it('skips note ids that are not found', async () => {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([]);

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<unknown[]>('export:getNotesForExport', mockEvent, [
      'nonexistent',
    ]);

    expect(result).toEqual([]);
  });

  // Regression test: before gh#104's loadContentForExport refactor, a non-Error thrown value
  // (e.g. a string) was logged as `undefined` (`error instanceof Error ? error : undefined`),
  // discarding the actual failure reason. A single requested id now also rejects (see the
  // propagation test below) rather than resolving to [], but the logged reason must still be
  // the real one either way.
  it('logs the real error, not undefined, when loadNote rejects with a non-Error value', async () => {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([
      { id: 'note-1', title: 'Flaky', sdId: 'sd-1', folderId: null, pinned: false },
      { id: 'note-2', title: 'Fine', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockImplementation((id: string) =>
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- intentionally testing a non-Error rejection reason
      id === 'note-1' ? Promise.reject('disk read failed') : Promise.resolve(undefined)
    );
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockImplementation((id: string) =>
      id === 'note-2' ? doc : undefined
    );

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<{ id: string }[]>('export:getNotesForExport', mockEvent, [
      'note-1',
      'note-2',
    ]);

    expect(result.map((r) => r.id)).toEqual(['note-2']);
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('note-1'),
      expect.objectContaining({ message: 'disk read failed' })
    );
  });

  it('skips a note whose Y.Doc failed to load (loadNote resolved but getDocument returns undefined)', async () => {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([
      { id: 'note-1', title: 'No doc', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockResolvedValue(undefined);
    mocks.crdtManager.getDocument.mockReturnValue(undefined);

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<unknown[]>('export:getNotesForExport', mockEvent, [
      'note-1',
    ]);

    expect(result).toEqual([]);
  });

  // gh#104 Error Handling finding: see the matching test in
  // get-tasks-for-export-handler.test.ts for the full rationale.
  it('rejects with the real error when a single requested note id fails to load', async () => {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([
      { id: 'note-1', title: 'Flaky', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockRejectedValue(new Error('disk read failed'));

    const mockEvent = { sender: { id: 1 } } as any;
    await expect(invokeHandler('export:getNotesForExport', mockEvent, ['note-1'])).rejects.toThrow(
      'disk read failed'
    );
  });

  it('loads multiple notes concurrently and preserves request order in the result', async () => {
    (mocks.database.getNotes as jest.Mock).mockResolvedValue([
      { id: 'note-a', title: 'A', sdId: 'sd-1', folderId: null, pinned: false },
      { id: 'note-b', title: 'B', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockResolvedValue(undefined);
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockReturnValue(doc);

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<{ id: string }[]>('export:getNotesForExport', mockEvent, [
      'note-a',
      'note-b',
    ]);

    expect(result.map((r) => r.id)).toEqual(['note-a', 'note-b']);
  });
});
