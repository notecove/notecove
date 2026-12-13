/**
 * Project IPC handlers — view mode / selected board preferences (gh#115)
 *
 * Covers the error-semantics symmetry (missing ProjectWindowManager always
 * throws, for both getters and setters) and the selected-board-id existence
 * validation that the code review for gh#115 called for.
 */

import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: { fromWebContents: jest.fn() },
}));

import { ipcMain } from 'electron';
import { registerProjectHandlers } from '../project-handlers';

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function setupWithoutManager(): {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
} {
  const ctx = {
    projectWindowManager: undefined,
    broadcastToAll: jest.fn(),
  } as unknown as HandlerContext;

  (ipcMain.handle as jest.Mock).mockClear();
  registerProjectHandlers(ctx);

  return {
    invoke: (channel, ...args) => getRegisteredHandler(channel)({ sender: {} }, ...args),
  };
}

describe.each(['project:getViewMode', 'project:setViewMode'])(
  '%s when ProjectWindowManager is unavailable',
  (channel) => {
    it('rejects instead of silently defaulting', async () => {
      const { invoke } = setupWithoutManager();
      const args = channel === 'project:setViewMode' ? ['proj-1', 'list'] : ['proj-1'];

      await expect(invoke(channel, ...args)).rejects.toThrow('ProjectWindowManager not available');
    });
  }
);

describe.each(['project:getSelectedBoardId', 'project:setSelectedBoardId'])(
  '%s when ProjectWindowManager is unavailable',
  (channel) => {
    it('rejects instead of silently defaulting', async () => {
      const { invoke } = setupWithoutManager();
      const args = channel === 'project:setSelectedBoardId' ? ['proj-1', 'board-1'] : ['proj-1'];

      await expect(invoke(channel, ...args)).rejects.toThrow('ProjectWindowManager not available');
    });
  }
);

describe('project:setSelectedBoardId', () => {
  function setup(boardExists: boolean): {
    invoke: (...args: unknown[]) => Promise<unknown>;
    setSelectedBoardId: jest.Mock;
    broadcastToAll: jest.Mock;
    getBoard: jest.Mock;
  } {
    const getBoard = jest
      .fn()
      .mockResolvedValue(boardExists ? { id: 'board-1', name: 'Board 1', columns: [] } : null);
    const setSelectedBoardId = jest.fn().mockResolvedValue(undefined);
    const broadcastToAll = jest.fn();

    const ctx = {
      projectWindowManager: { setSelectedBoardId },
      broadcastToAll,
      database: {
        getBoardRepository: () => ({ getBoard }),
      },
    } as unknown as HandlerContext;

    (ipcMain.handle as jest.Mock).mockClear();
    registerProjectHandlers(ctx);

    return {
      invoke: (...args) =>
        getRegisteredHandler('project:setSelectedBoardId')({ sender: {} }, ...args),
      setSelectedBoardId,
      broadcastToAll,
      getBoard,
    };
  }

  it('rejects when the board does not exist for the project', async () => {
    const { invoke, setSelectedBoardId, broadcastToAll, getBoard } = setup(false);

    await expect(invoke('proj-1', 'board-missing')).rejects.toThrow('Board not found');

    expect(getBoard).toHaveBeenCalledWith('proj-1', 'board-missing');
    expect(setSelectedBoardId).not.toHaveBeenCalled();
    expect(broadcastToAll).not.toHaveBeenCalled();
  });

  it('persists and broadcasts when the board exists', async () => {
    const { invoke, setSelectedBoardId, broadcastToAll } = setup(true);

    await invoke('proj-1', 'board-1');

    expect(setSelectedBoardId).toHaveBeenCalledWith('proj-1', 'board-1');
    expect(broadcastToAll).toHaveBeenCalledWith('project:selectedBoardChanged', {
      projectId: 'proj-1',
      boardId: 'board-1',
    });
  });

  it('propagates a persistence error instead of swallowing it', async () => {
    const getBoard = jest.fn().mockResolvedValue({ id: 'board-1', name: 'Board 1', columns: [] });
    const setSelectedBoardId = jest.fn().mockRejectedValue(new Error('disk full'));
    const ctx = {
      projectWindowManager: { setSelectedBoardId },
      broadcastToAll: jest.fn(),
      database: { getBoardRepository: () => ({ getBoard }) },
    } as unknown as HandlerContext;

    (ipcMain.handle as jest.Mock).mockClear();
    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:setSelectedBoardId');

    await expect(handler({ sender: {} }, 'proj-1', 'board-1')).rejects.toThrow('disk full');
  });
});
