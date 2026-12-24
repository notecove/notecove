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

jest.mock('../../../window-show-tracking', () => ({
  trackShow: jest.fn(),
  whenShown: jest.fn(),
}));

import { ipcMain, BrowserWindow } from 'electron';
import { registerProjectHandlers } from '../project-handlers';
import { whenShown } from '../../../window-show-tracking';

const mockWhenShown = whenShown as jest.Mock;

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

describe.each(['project:openWindow', 'project:openWindowWithTask'])(
  '%s addTabbedWindow ordering (gh#90)',
  (channel) => {
    const originalPlatform = process.platform;

    beforeAll(() => {
      Object.defineProperty(process, 'platform', { value: 'darwin' });
    });

    afterAll(() => {
      Object.defineProperty(process, 'platform', { value: originalPlatform });
    });

    function setupNewWindow(): {
      senderWindow: { isDestroyed: jest.Mock; addTabbedWindow: jest.Mock };
      newWindow: { isDestroyed: jest.Mock };
      invoke: () => Promise<unknown>;
    } {
      const senderWindow = {
        isDestroyed: jest.fn().mockReturnValue(false),
        addTabbedWindow: jest.fn(),
      };
      (BrowserWindow.fromWebContents as jest.Mock).mockReturnValue(senderWindow);

      const newWindow = { isDestroyed: jest.fn().mockReturnValue(false) };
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
      const handler = getRegisteredHandler(channel);

      return {
        senderWindow,
        newWindow,
        invoke: () =>
          channel === 'project:openWindowWithTask'
            ? handler({ sender: {} }, 'proj-1', 'task-1')
            : handler({ sender: {} }, 'proj-1'),
      };
    }

    beforeEach(() => {
      mockHeadless = false;
      mockWhenShown.mockReset();
    });

    it('does not call addTabbedWindow until the new window has been shown', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const { senderWindow, newWindow, invoke } = setupNewWindow();
      const invocation = invoke();

      await Promise.resolve();
      await Promise.resolve();
      expect(senderWindow.addTabbedWindow).not.toHaveBeenCalled();

      resolveShown();
      await invocation;

      expect(senderWindow.addTabbedWindow).toHaveBeenCalledWith(newWindow);
    });

    it('skips addTabbedWindow if the new window was destroyed while awaiting', async () => {
      let resolveShown: () => void = () => {};
      mockWhenShown.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveShown = resolve;
        })
      );

      const { senderWindow, newWindow, invoke } = setupNewWindow();
      const invocation = invoke();
      newWindow.isDestroyed.mockReturnValue(true);
      resolveShown();
      await invocation;

      expect(senderWindow.addTabbedWindow).not.toHaveBeenCalled();
    });
  }
);

describe.each(['project:openWindow', 'project:openWindowWithTask'])(
  '%s concurrent opens for the same project (TOCTOU race, gh#90)',
  (channel) => {
    it('creates only one window and broadcasts only once when invoked twice before the first resolves', async () => {
      let resolveGetProject: (project: { id: string; name: string }) => void = () => {};
      const getProjectPromise = new Promise<{ id: string; name: string }>((resolve) => {
        resolveGetProject = resolve;
      });
      const getProject = jest.fn().mockReturnValue(getProjectPromise);
      const projectRepo = { getProject };
      const database = { getProjectRepository: jest.fn().mockReturnValue(projectRepo) };

      let registeredWindow: { isDestroyed: jest.Mock; focus: jest.Mock } | undefined;
      const createWindow = jest.fn().mockImplementation(() => ({
        isDestroyed: jest.fn().mockReturnValue(false),
        focus: jest.fn(),
        webContents: { send: jest.fn(), once: jest.fn() },
      }));
      const broadcastToAll = jest.fn();
      const projectWindowManager = {
        getProjectWindow: jest.fn().mockImplementation(() => registeredWindow),
        openProjectWindow: jest.fn().mockImplementation((_id, win) => {
          if (!registeredWindow) registeredWindow = win;
          return registeredWindow;
        }),
      };

      const ctx = {
        projectWindowManager,
        createWindow,
        broadcastToAll,
        database,
      } as unknown as HandlerContext;

      (ipcMain.handle as jest.Mock).mockClear();
      registerProjectHandlers(ctx);
      const handler = getRegisteredHandler(channel);

      const call1 =
        channel === 'project:openWindowWithTask'
          ? handler({ sender: {} }, 'proj-1', 'task-1')
          : handler({ sender: {} }, 'proj-1');
      const call2 =
        channel === 'project:openWindowWithTask'
          ? handler({ sender: {} }, 'proj-1', 'task-1')
          : handler({ sender: {} }, 'proj-1');

      resolveGetProject({ id: 'proj-1', name: 'Proj' });
      await Promise.all([call1, call2]);

      expect(createWindow).toHaveBeenCalledTimes(1);
      expect(broadcastToAll).toHaveBeenCalledTimes(1);
    });
  }
);
