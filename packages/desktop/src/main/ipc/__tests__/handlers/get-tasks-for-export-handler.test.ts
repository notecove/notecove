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

  beforeEach(() => {
    resetUuidCounter();
    mocks = createAllMocks();
    const realMocks = castMocksToReal(mocks);
    handlers = new IPCHandlers(buildHandlerDeps(realMocks));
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
});
