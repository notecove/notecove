/**
 * window-manager restoreWindows Tests
 *
 * Tests that project windows are skipped during session restoration when
 * the project no longer exists (e.g., its SD was removed between sessions).
 */

import type { WindowState } from '@notecove/shared';

// Must mock electron before importing window-manager
jest.mock('electron', () => ({
  screen: {
    getAllDisplays: jest
      .fn()
      .mockReturnValue([{ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }]),
    getPrimaryDisplay: jest.fn().mockReturnValue({
      bounds: { x: 0, y: 0, width: 1920, height: 1080 },
    }),
  },
  app: {
    isPackaged: false,
    getPath: jest.fn(() => '/mock/path'),
    getAppPath: jest.fn(() => '/mock/app'),
  },
  BrowserWindow: {
    getAllWindows: jest.fn(() => []),
  },
}));

jest.mock('@electron-toolkit/utils', () => ({
  is: { dev: true, mac: false, windows: false, linux: false },
  platform: { isWindows: false, isMacOS: true, isLinux: false },
  optimizer: { watchWindowShortcuts: jest.fn() },
}));

// Mock fs/promises for SD path validation
jest.mock('fs/promises', () => ({
  access: jest.fn().mockResolvedValue(undefined),
}));

import { restoreWindows } from '../window-manager';

function makeWindowState(overrides: Partial<WindowState> = {}): WindowState {
  return {
    id: 'win-1',
    type: 'main',
    bounds: { x: 100, y: 100, width: 1200, height: 800 },
    isMaximized: false,
    isFullScreen: false,
    ...overrides,
  };
}

function makeWindowStateManager(states: WindowState[]) {
  return {
    loadState: jest.fn().mockResolvedValue(states),
    validateSDForRestore: jest.fn().mockResolvedValue(true),
    validateNoteForRestore: jest.fn().mockResolvedValue({ noteId: undefined, sdId: undefined }),
    validateWindowState: jest.fn().mockImplementation((state: WindowState) => state),
  } as any;
}

function makeDatabase(projectResult: object | null) {
  return {
    getProjectRepository: jest.fn().mockReturnValue({
      getProject: jest.fn().mockResolvedValue(projectResult),
    }),
  } as any;
}

describe('restoreWindows — project window validation', () => {
  it('skips a project window when the project no longer exists (getProject returns null)', async () => {
    const state = makeWindowState({ type: 'projectWindow', projectId: 'proj-deleted' });
    const mgr = makeWindowStateManager([state]);
    const db = makeDatabase(null);
    const createWindowFn = jest.fn();

    const restored = await restoreWindows(mgr, db, createWindowFn);

    expect(createWindowFn).not.toHaveBeenCalled();
    expect(restored).toBe(false);
  });

  it('skips a project window when the project is soft-deleted', async () => {
    const state = makeWindowState({ type: 'projectWindow', projectId: 'proj-deleted' });
    const mgr = makeWindowStateManager([state]);
    const db = makeDatabase({ id: 'proj-deleted', deleted: true });
    const createWindowFn = jest.fn();

    const restored = await restoreWindows(mgr, db, createWindowFn);

    expect(createWindowFn).not.toHaveBeenCalled();
    expect(restored).toBe(false);
  });

  it('restores a project window when the project exists and is not deleted', async () => {
    const state = makeWindowState({ type: 'projectWindow', projectId: 'proj-valid' });
    const mgr = makeWindowStateManager([state]);
    const db = makeDatabase({ id: 'proj-valid', deleted: false });
    const createWindowFn = jest.fn();

    const restored = await restoreWindows(mgr, db, createWindowFn);

    expect(createWindowFn).toHaveBeenCalledWith(
      expect.objectContaining({ projectWindow: 'proj-valid' })
    );
    expect(restored).toBe(true);
  });

  it('still restores non-project windows without checking project repo', async () => {
    const state = makeWindowState({ type: 'main' });
    const mgr = makeWindowStateManager([state]);
    const db = makeDatabase(null);
    const createWindowFn = jest.fn();

    const restored = await restoreWindows(mgr, db, createWindowFn);

    expect(createWindowFn).toHaveBeenCalled();
    expect(restored).toBe(true);
  });
});
