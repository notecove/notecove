/**
 * export:getTasksForExport IPC Handler Tests
 *
 * Mirrors export:getNotesForExport but reads task body content via
 * TaskRepository + crdtManager.loadNote(taskId, sdId, true) (gh#104, Phase 2).
 * Deliberately returns body content only — task metadata (state/priority/
 * assignee/project) is fetched separately by the renderer via the existing
 * window.electronAPI.task.get(taskId) API, so this handler stays a thin
 * mirror of handleGetNotesForExport rather than duplicating metadata logic.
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

describe('export:getTasksForExport', () => {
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

  function setupMockTask(taskId: string, title: string, sdId: string): void {
    const taskRepo = mocks.database.getTaskRepository();
    (taskRepo.getTasks as jest.Mock).mockResolvedValue([
      {
        id: taskId,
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
    text.insert(0, 'Task body');
    p.insert(0, [text]);
    content.insert(0, [p]);

    mocks.crdtManager.getDocument.mockReturnValue(doc);
  }

  it('returns body content for a task id, loading via loadNote(taskId, sdId, true)', async () => {
    setupMockTask('task-123', 'Fix the thing', 'sd-1');

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<
      { id: string; title: string; sdId: string; content: unknown; isEmpty: boolean }[]
    >('export:getTasksForExport', mockEvent, ['task-123']);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: 'task-123',
      title: 'Fix the thing',
      sdId: 'sd-1',
      isEmpty: false,
    });
    expect(mocks.crdtManager.loadNote).toHaveBeenCalledWith('task-123', 'sd-1', true);
  });

  it('skips task ids that are not found', async () => {
    const taskRepo = mocks.database.getTaskRepository();
    (taskRepo.getTasks as jest.Mock).mockResolvedValue([]);

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<unknown[]>('export:getTasksForExport', mockEvent, [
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
    const taskRepo = mocks.database.getTaskRepository();
    (taskRepo.getTasks as jest.Mock).mockResolvedValue([
      { id: 'task-1', title: 'Flaky', sdId: 'sd-1', folderId: null, pinned: false },
      { id: 'task-2', title: 'Fine', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockImplementation((id: string) =>
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- intentionally testing a non-Error rejection reason
      id === 'task-1' ? Promise.reject('disk read failed') : Promise.resolve(undefined)
    );
    const doc = new Y.Doc();
    mocks.crdtManager.getDocument.mockImplementation((id: string) =>
      id === 'task-2' ? doc : undefined
    );

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<{ id: string }[]>('export:getTasksForExport', mockEvent, [
      'task-1',
      'task-2',
    ]);

    expect(result.map((r) => r.id)).toEqual(['task-2']);
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('task-1'),
      expect.objectContaining({ message: 'disk read failed' })
    );
  });

  it('skips a task whose Y.Doc failed to load (loadNote resolved but getDocument returns undefined)', async () => {
    const taskRepo = mocks.database.getTaskRepository();
    (taskRepo.getTasks as jest.Mock).mockResolvedValue([
      { id: 'task-1', title: 'No doc', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockResolvedValue(undefined);
    mocks.crdtManager.getDocument.mockReturnValue(undefined);

    const mockEvent = { sender: { id: 1 } } as any;
    const result = await invokeHandler<unknown[]>('export:getTasksForExport', mockEvent, [
      'task-1',
    ]);

    expect(result).toEqual([]);
  });

  // gh#104 Error Handling finding: when exactly one id is requested (the print-preview path,
  // as opposed to a multi-id export batch) and that single load fails with a real error, the
  // caller should see the real failure, not a silent [] that gets reinterpreted upstream as a
  // generic "not found". A multi-id request still tolerates partial failures (see the
  // Promise.allSettled tests above) since skipping one bad item is the right export UX there.
  it('rejects with the real error when a single requested task id fails to load', async () => {
    const taskRepo = mocks.database.getTaskRepository();
    (taskRepo.getTasks as jest.Mock).mockResolvedValue([
      { id: 'task-1', title: 'Flaky', sdId: 'sd-1', folderId: null, pinned: false },
    ]);
    mocks.crdtManager.loadNote.mockRejectedValue(new Error('disk read failed'));

    const mockEvent = { sender: { id: 1 } } as any;
    await expect(invokeHandler('export:getTasksForExport', mockEvent, ['task-1'])).rejects.toThrow(
      'disk read failed'
    );
  });
});
