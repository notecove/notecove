/**
 * window-manager restoreWindows Tests
 *
 * Tests that project windows are skipped during session restoration when
 * the project no longer exists (e.g., its SD was removed between sessions),
 * and that native macOS tab groups + the previously-selected tab are
 * restored from saved tabGroupId/tabIndex/isSelectedTab state.
 */

import type { WindowState } from '@notecove/shared';
import type { MacTabsAddon } from '@notecove/mac-tabs';

const mockMacTabsAddon: jest.Mocked<MacTabsAddon> = {
  getTabCount: jest.fn(),
  selectTabAtIndex: jest.fn(),
  getSelectedTabIndex: jest.fn(),
  setTabHints: jest.fn(),
  getTabHint: jest.fn(),
  getTabbedWindowHandles: jest.fn(),
};

jest.mock('@notecove/mac-tabs', () => mockMacTabsAddon, { virtual: true });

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

function makeMockBrowserWindow(handle: Buffer) {
  return {
    addTabbedWindow: jest.fn(),
    getNativeWindowHandle: jest.fn(() => handle),
    isDestroyed: jest.fn(() => false),
  } as any;
}

function makeWindowStateManager(
  states: WindowState[],
  windowsById: Record<string, ReturnType<typeof makeMockBrowserWindow>> = {}
) {
  return {
    loadState: jest.fn().mockResolvedValue(states),
    validateSDForRestore: jest.fn().mockResolvedValue(true),
    validateNoteForRestore: jest.fn().mockResolvedValue({ noteId: undefined, sdId: undefined }),
    validateWindowState: jest.fn().mockImplementation((state: WindowState) => state),
    getWindowById: jest.fn((id: string) => windowsById[id]),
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

describe('restoreWindows — native tab-group + selected-tab restoration (macOS)', () => {
  const originalPlatform = process.platform;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(process, 'platform', { value: 'darwin' });
  });

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  });

  const H1 = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]);
  const H2 = Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]);
  const H3 = Buffer.from([3, 0, 0, 0, 0, 0, 0, 0]);

  it('groups two saved windows into one native tab group via addTabbedWindow, in tabIndex order', async () => {
    const stateA = makeWindowState({ id: 'win-a', tabGroupId: 'group-1', tabIndex: 0 });
    const stateB = makeWindowState({ id: 'win-b', tabGroupId: 'group-1', tabIndex: 1 });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winA.addTabbedWindow).toHaveBeenCalledWith(winB);
    expect(winB.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('adds a 3+ window group in an order that results in the correct final tab order', async () => {
    // Electron's addTabbedWindow() inserts the new tab immediately after the anchor's
    // own tab (not after whichever tab was added most recently), so repeatedly calling
    // anchorWin.addTabbedWindow(next) in ascending tabIndex order would actually produce
    // the REVERSE order for everything after the anchor (A,B,C -> A,C,B for 3 windows).
    // To end up with the saved order [A, B, C], the anchor must add them back-to-front:
    // addTabbedWindow(C) then addTabbedWindow(B), each inserting right after A.
    const stateA = makeWindowState({ id: 'win-a', tabGroupId: 'group-1', tabIndex: 0 });
    const stateB = makeWindowState({ id: 'win-b', tabGroupId: 'group-1', tabIndex: 1 });
    const stateC = makeWindowState({ id: 'win-c', tabGroupId: 'group-1', tabIndex: 2 });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const winC = makeMockBrowserWindow(H3);
    const mgr = makeWindowStateManager([stateA, stateB, stateC], {
      'win-a': winA,
      'win-b': winB,
      'win-c': winC,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winA.addTabbedWindow.mock.calls).toEqual([[winC], [winB]]);
  });

  it('restores the previously-selected tab by calling selectTabAtIndex with its position in the group', async () => {
    const stateA = makeWindowState({
      id: 'win-a',
      tabGroupId: 'group-1',
      tabIndex: 0,
      isSelectedTab: false,
    });
    const stateB = makeWindowState({
      id: 'win-b',
      tabGroupId: 'group-1',
      tabIndex: 1,
      isSelectedTab: true,
    });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(mockMacTabsAddon.selectTabAtIndex).toHaveBeenCalledWith(H1, 1);
  });

  it('selects the middle tab in a 3-window group when it was the previously-selected one', async () => {
    const stateA = makeWindowState({
      id: 'win-a',
      tabGroupId: 'group-1',
      tabIndex: 0,
      isSelectedTab: false,
    });
    const stateB = makeWindowState({
      id: 'win-b',
      tabGroupId: 'group-1',
      tabIndex: 1,
      isSelectedTab: true,
    });
    const stateC = makeWindowState({
      id: 'win-c',
      tabGroupId: 'group-1',
      tabIndex: 2,
      isSelectedTab: false,
    });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const winC = makeMockBrowserWindow(H3);
    const mgr = makeWindowStateManager([stateA, stateB, stateC], {
      'win-a': winA,
      'win-b': winB,
      'win-c': winC,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(mockMacTabsAddon.selectTabAtIndex).toHaveBeenCalledWith(H1, 1);
  });

  it('does not call selectTabAtIndex when no window in the group was marked selected', async () => {
    // e.g. the previously-selected tab/window was closed before quit and is absent from
    // the saved state entirely, or getSelectedTabIndex() was -1 at capture time.
    const stateA = makeWindowState({ id: 'win-a', tabGroupId: 'group-1', tabIndex: 0 });
    const stateB = makeWindowState({ id: 'win-b', tabGroupId: 'group-1', tabIndex: 1 });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(mockMacTabsAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('does not call addTabbedWindow or selectTabAtIndex for a standalone (untabbed) window', async () => {
    const state = makeWindowState({ id: 'win-a', isSelectedTab: true });
    const winA = makeMockBrowserWindow(H1);
    const mgr = makeWindowStateManager([state], { 'win-a': winA });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winA.addTabbedWindow).not.toHaveBeenCalled();
    expect(mockMacTabsAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('does not query the native addon on non-macOS platforms', async () => {
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const stateA = makeWindowState({
      id: 'win-a',
      tabGroupId: 'group-1',
      tabIndex: 0,
      isSelectedTab: false,
    });
    const stateB = makeWindowState({
      id: 'win-b',
      tabGroupId: 'group-1',
      tabIndex: 1,
      isSelectedTab: true,
    });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winA.addTabbedWindow).not.toHaveBeenCalled();
    expect(mockMacTabsAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });
});
