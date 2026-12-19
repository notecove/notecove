/**
 * openOrFocusProjectWindowForTask — the event-free core of
 * handleOpenProjectWindowWithTask, extracted so main-process code with no IPC
 * sender (e.g. notification-click navigation) can find-or-create a project
 * window and focus it on a specific task.
 */

import type { HandlerContext } from '../types';

jest.mock('electron', () => ({
  ipcMain: { handle: jest.fn(), removeHandler: jest.fn() },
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

import { openOrFocusProjectWindowForTask } from '../project-handlers';

describe('openOrFocusProjectWindowForTask', () => {
  beforeEach(() => {
    mockHeadless = false;
  });

  it('throws if ProjectWindowManager is not available', async () => {
    const ctx = {} as unknown as HandlerContext;
    await expect(openOrFocusProjectWindowForTask(ctx, 'proj-1', 'task-1')).rejects.toThrow(
      'ProjectWindowManager not available'
    );
  });

  it('focuses an existing project window and sends project:selectTask', async () => {
    const existingWindow = {
      focus: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
      webContents: { send: jest.fn() },
    };
    const ctx = {
      projectWindowManager: { getProjectWindow: jest.fn().mockReturnValue(existingWindow) },
    } as unknown as HandlerContext;

    const result = await openOrFocusProjectWindowForTask(ctx, 'proj-1', 'task-1');

    expect(existingWindow.focus).toHaveBeenCalledTimes(1);
    expect(existingWindow.webContents.send).toHaveBeenCalledWith('project:selectTask', {
      projectId: 'proj-1',
      taskId: 'task-1',
    });
    expect(result).toEqual({ window: existingWindow, isNewWindow: false });
  });

  it('does not focus or send to the existing window during a headless test run', async () => {
    mockHeadless = true;
    const existingWindow = {
      focus: jest.fn(),
      isDestroyed: jest.fn().mockReturnValue(false),
      webContents: { send: jest.fn() },
    };
    const ctx = {
      projectWindowManager: { getProjectWindow: jest.fn().mockReturnValue(existingWindow) },
    } as unknown as HandlerContext;

    await openOrFocusProjectWindowForTask(ctx, 'proj-1', 'task-1');

    expect(existingWindow.focus).not.toHaveBeenCalled();
    // project:selectTask is still sent in headless runs; only the native focus() is suppressed.
    expect(existingWindow.webContents.send).toHaveBeenCalledWith('project:selectTask', {
      projectId: 'proj-1',
      taskId: 'task-1',
    });
  });

  it('creates a new window with taskId when no project window is open', async () => {
    const newWindow = {
      isDestroyed: jest.fn().mockReturnValue(false),
      webContents: { send: jest.fn() },
    };
    const createWindow = jest.fn().mockReturnValue(newWindow);
    const broadcastToAll = jest.fn();
    const projectWindowManager = {
      getProjectWindow: jest.fn().mockReturnValue(undefined),
      openProjectWindow: jest.fn(),
    };
    const ctx = {
      projectWindowManager,
      createWindow,
      broadcastToAll,
      database: {
        getProjectRepository: () => ({
          getProject: jest.fn().mockResolvedValue({ id: 'proj-1', name: 'Proj' }),
        }),
      },
    } as unknown as HandlerContext;

    const result = await openOrFocusProjectWindowForTask(ctx, 'proj-1', 'task-1');

    expect(createWindow).toHaveBeenCalledWith(
      expect.objectContaining({ projectWindow: 'proj-1', taskId: 'task-1' })
    );
    expect(projectWindowManager.openProjectWindow).toHaveBeenCalledWith('proj-1', newWindow);
    expect(broadcastToAll).toHaveBeenCalledWith('project:windowOpened', { projectId: 'proj-1' });
    // A brand-new window already receives taskId via createWindow, no extra send needed.
    expect(newWindow.webContents.send).not.toHaveBeenCalled();
    expect(result).toEqual({ window: newWindow, isNewWindow: true });
  });

  it('throws if the project does not exist', async () => {
    const ctx = {
      projectWindowManager: { getProjectWindow: jest.fn().mockReturnValue(undefined) },
      createWindow: jest.fn(),
      database: {
        getProjectRepository: () => ({ getProject: jest.fn().mockResolvedValue(undefined) }),
      },
    } as unknown as HandlerContext;

    await expect(openOrFocusProjectWindowForTask(ctx, 'proj-missing', 'task-1')).rejects.toThrow(
      'Project not found: proj-missing'
    );
  });
});
