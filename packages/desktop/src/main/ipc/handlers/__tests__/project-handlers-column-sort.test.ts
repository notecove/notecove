/**
 * Project IPC Handler - column sort (GH #54)
 *
 * project:updateBoard must carry a column's sort into the CRDT, including clearing it with ''.
 */

import * as Y from 'yjs';
import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
}));

import { ipcMain } from 'electron';
import { registerProjectHandlers } from '../project-handlers';

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function createMockContext() {
  const projectsDoc = {
    doc: new Y.Doc(),
    updateBoard: jest.fn(),
    addColumn: jest.fn(),
    updateColumn: jest.fn(),
    removeColumn: jest.fn(),
    extractBoards: jest.fn().mockReturnValue([
      {
        id: 'board-1',
        name: 'Board',
        boardType: 'custom',
        columns: [{ id: 'col-1', name: 'Col', order: 0 }],
      },
    ]),
  };
  const board = { id: 'board-1', name: 'Board', boardType: 'custom', columns: [] };
  const ctx = {
    database: {
      getProjectRepository: jest.fn().mockReturnValue({
        getProject: jest.fn().mockResolvedValue({ id: 'proj-1', sdId: 'sd-1', slugPrefix: 'PRJ' }),
      }),
      getBoardRepository: jest
        .fn()
        .mockReturnValue({ getBoard: jest.fn().mockResolvedValue(board) }),
    },
    crdtManager: {
      loadProjectsDoc: jest.fn().mockResolvedValue(projectsDoc),
      syncProjectsToCache: jest.fn().mockResolvedValue(undefined),
    },
    broadcastToAll: jest.fn(),
    logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn() },
    eventBus: { emit: jest.fn(), on: jest.fn() },
  } as unknown as HandlerContext;
  return { ctx, projectsDoc };
}

describe('project:updateBoard - column sort', () => {
  const sort = JSON.stringify({ criteria: [{ key: 'priority', direction: 'asc' }] });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('passes the sort of an existing column to updateColumn', async () => {
    const { ctx, projectsDoc } = createMockContext();
    registerProjectHandlers(ctx);
    await getRegisteredHandler('project:updateBoard')({}, 'proj-1', 'board-1', {
      columns: [{ id: 'col-1', name: 'Col', order: 0, sort }],
    });
    expect(projectsDoc.updateColumn).toHaveBeenCalledWith(
      'proj-1',
      'board-1',
      'col-1',
      expect.objectContaining({ sort })
    );
  });

  it("passes '' through so a sort can be cleared", async () => {
    const { ctx, projectsDoc } = createMockContext();
    registerProjectHandlers(ctx);
    await getRegisteredHandler('project:updateBoard')({}, 'proj-1', 'board-1', {
      columns: [{ id: 'col-1', name: 'Col', order: 0, sort: '' }],
    });
    expect(projectsDoc.updateColumn).toHaveBeenCalledWith(
      'proj-1',
      'board-1',
      'col-1',
      expect.objectContaining({ sort: '' })
    );
  });

  it('does not touch the sort when the column does not mention one', async () => {
    const { ctx, projectsDoc } = createMockContext();
    registerProjectHandlers(ctx);
    await getRegisteredHandler('project:updateBoard')({}, 'proj-1', 'board-1', {
      columns: [{ id: 'col-1', name: 'Col', order: 0 }],
    });
    const patch = projectsDoc.updateColumn.mock.calls[0][3] as Record<string, unknown>;
    expect('sort' in patch).toBe(false);
  });
});
