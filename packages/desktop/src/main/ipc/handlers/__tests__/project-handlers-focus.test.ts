/**
 * Project IPC handlers — window focus under headless test runs (GH #56)
 *
 * Re-opening an already-open project window focuses it. That must not happen during e2e runs
 * (NODE_ENV=test / E2E_HEADLESS=1), otherwise the run steals focus from the user's desktop.
 */

import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: {
    handle: jest.fn(),
    removeHandler: jest.fn(),
  },
  BrowserWindow: { fromWebContents: jest.fn() },
}));

let mockHeadless = false;
jest.mock('../../../headless', () => ({
  isHeadlessTestRun: () => mockHeadless,
  isHeadlessDaemon: () => false,
}));

import { ipcMain } from 'electron';
import { registerProjectHandlers } from '../project-handlers';

function getRegisteredHandler(channel: string): (...args: unknown[]) => Promise<unknown> {
  const calls = (ipcMain.handle as jest.Mock).mock.calls;
  const match = calls.find((call: unknown[]) => call[0] === channel);
  if (!match) throw new Error(`No handler registered for channel: ${channel}`);
  return match[1] as (...args: unknown[]) => Promise<unknown>;
}

function setup(): {
  existingWindow: { focus: jest.Mock };
  invoke: (channel: string) => Promise<unknown>;
} {
  const existingWindow = {
    focus: jest.fn(),
    isDestroyed: jest.fn().mockReturnValue(false),
    webContents: { send: jest.fn(), once: jest.fn() },
  };
  const ctx = {
    projectWindowManager: { getProjectWindow: jest.fn().mockReturnValue(existingWindow) },
    createWindow: jest.fn(),
    broadcastToAll: jest.fn(),
  } as unknown as HandlerContext;

  (ipcMain.handle as jest.Mock).mockClear();
  registerProjectHandlers(ctx);

  return {
    existingWindow,
    invoke: (channel) => {
      const handler = getRegisteredHandler(channel);
      return channel === 'project:openWindowWithTask'
        ? handler({ sender: {} }, 'proj-1', 'task-1')
        : handler({ sender: {} }, 'proj-1');
    },
  };
}

describe('project:openWindowWithTask on a project with no open window', () => {
  it('passes taskId to createWindow so the renderer can select it on first mount', async () => {
    const newWindow = {
      focus: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
      webContents: { send: jest.fn(), once: jest.fn() },
    };
    const createWindow = jest.fn().mockReturnValue(newWindow);
    const ctx = {
      projectWindowManager: {
        getProjectWindow: jest.fn().mockReturnValue(undefined),
        openProjectWindow: jest.fn(),
      },
      createWindow,
      broadcastToAll: jest.fn(),
      database: {
        getProjectRepository: () => ({
          getProject: jest.fn().mockResolvedValue({ id: 'proj-1', name: 'Proj' }),
        }),
      },
    } as unknown as HandlerContext;

    (ipcMain.handle as jest.Mock).mockClear();
    registerProjectHandlers(ctx);
    const handler = getRegisteredHandler('project:openWindowWithTask');
    await handler({ sender: {} }, 'proj-1', 'task-1');

    expect(createWindow).toHaveBeenCalledWith(
      expect.objectContaining({ projectWindow: 'proj-1', taskId: 'task-1' })
    );
  });
});

describe.each(['project:openWindow', 'project:openWindowWithTask'])(
  '%s on an open window',
  (channel) => {
    beforeEach(() => {
      mockHeadless = false;
    });

    it('focuses the existing window in a normal run', async () => {
      const { existingWindow, invoke } = setup();
      await invoke(channel);
      expect(existingWindow.focus).toHaveBeenCalledTimes(1);
    });

    it('does not focus the existing window in a headless test run', async () => {
      mockHeadless = true;
      const { existingWindow, invoke } = setup();
      await invoke(channel);
      expect(existingWindow.focus).not.toHaveBeenCalled();
    });
  }
);
