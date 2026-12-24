/**
 * window-manager restoreWindows Tests
 *
 * Tests that project windows are skipped during session restoration when
 * the project no longer exists (e.g., its SD was removed between sessions),
 * and that native macOS tab groups are restored (via addTabbedWindow and
 * WindowStateManager.selectTabForWindow) from saved
 * tabGroupId/tabIndex/isSelectedTab state. The native addon call underlying
 * selectTabForWindow is itself covered in window-state-manager.test.ts.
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

jest.mock('../window-show-tracking', () => ({
  trackShow: jest.fn(),
  whenShown: jest.fn(),
}));

import { restoreWindows } from '../window-manager';
import { whenShown } from '../window-show-tracking';

const mockWhenShown = whenShown as jest.Mock;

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
    selectTabForWindow: jest.fn(),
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
    mockWhenShown.mockResolvedValue(undefined);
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

    expect(mgr.selectTabForWindow).toHaveBeenCalledWith('win-a', 1);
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

    expect(mgr.selectTabForWindow).toHaveBeenCalledWith('win-a', 1);
  });

  it('does not call selectTabForWindow when no window in the group was marked selected', async () => {
    // e.g. the previously-selected tab/window was closed before quit and is absent from
    // the saved state entirely, or getSelectedTabIndex() was -1 at capture time.
    const stateA = makeWindowState({ id: 'win-a', tabGroupId: 'group-1', tabIndex: 0 });
    const stateB = makeWindowState({ id: 'win-b', tabGroupId: 'group-1', tabIndex: 1 });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(mgr.selectTabForWindow).not.toHaveBeenCalled();
  });

  it('does not call addTabbedWindow or selectTabForWindow for a standalone (untabbed) window', async () => {
    const state = makeWindowState({ id: 'win-a', isSelectedTab: true });
    const winA = makeMockBrowserWindow(H1);
    const mgr = makeWindowStateManager([state], { 'win-a': winA });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winA.addTabbedWindow).not.toHaveBeenCalled();
    expect(mgr.selectTabForWindow).not.toHaveBeenCalled();
  });

  it('prefers a main-type window as the tab-group anchor even when a non-main window has the lowest tabIndex', async () => {
    const stateProject = makeWindowState({
      id: 'win-project',
      type: 'projectWindow',
      tabGroupId: 'group-1',
      tabIndex: 0,
    });
    const stateMain = makeWindowState({
      id: 'win-main',
      type: 'main',
      tabGroupId: 'group-1',
      tabIndex: 1,
    });
    const winProject = makeMockBrowserWindow(H1);
    const winMain = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateProject, stateMain], {
      'win-project': winProject,
      'win-main': winMain,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winMain.addTabbedWindow).toHaveBeenCalledWith(winProject);
    expect(winProject.addTabbedWindow).not.toHaveBeenCalled();
  });

  it('computes the selected-tab index relative to the main-preferred anchor order, not raw tabIndex order', async () => {
    const stateProject = makeWindowState({
      id: 'win-project',
      type: 'projectWindow',
      tabGroupId: 'group-1',
      tabIndex: 0,
      isSelectedTab: true,
    });
    const stateMain = makeWindowState({
      id: 'win-main',
      type: 'main',
      tabGroupId: 'group-1',
      tabIndex: 1,
      isSelectedTab: false,
    });
    const winProject = makeMockBrowserWindow(H1);
    const winMain = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateProject, stateMain], {
      'win-project': winProject,
      'win-main': winMain,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    // Anchor is win-main (reordered list: [win-main, win-project]); the
    // previously-selected win-project is now at index 1 within that order.
    expect(mgr.selectTabForWindow).toHaveBeenCalledWith('win-main', 1);
  });

  it('inserts tabs back-to-front relative to the main-preferred anchor, not raw tabIndex order, for a 3+ window mixed group', async () => {
    const stateProject = makeWindowState({
      id: 'win-project',
      type: 'projectWindow',
      tabGroupId: 'group-1',
      tabIndex: 0,
    });
    const stateMinimal = makeWindowState({
      id: 'win-minimal',
      type: 'minimal',
      tabGroupId: 'group-1',
      tabIndex: 1,
    });
    const stateMain = makeWindowState({
      id: 'win-main',
      type: 'main',
      tabGroupId: 'group-1',
      tabIndex: 2,
    });
    const winProject = makeMockBrowserWindow(H1);
    const winMinimal = makeMockBrowserWindow(H2);
    const winMain = makeMockBrowserWindow(H3);
    const mgr = makeWindowStateManager([stateProject, stateMinimal, stateMain], {
      'win-project': winProject,
      'win-minimal': winMinimal,
      'win-main': winMain,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    // Anchor is win-main; reordered list (anchor first, then rest by tabIndex) is
    // [win-main, win-project, win-minimal]. Back-to-front insertion from the
    // anchor: addTabbedWindow(win-minimal) then addTabbedWindow(win-project).
    expect(winMain.addTabbedWindow.mock.calls).toEqual([[winMinimal], [winProject]]);
  });

  it('falls back to lowest-tabIndex anchor when no main-type window is present in the group', async () => {
    const stateProject = makeWindowState({
      id: 'win-project',
      type: 'projectWindow',
      tabGroupId: 'group-1',
      tabIndex: 0,
    });
    const stateMinimal = makeWindowState({
      id: 'win-minimal',
      type: 'minimal',
      tabGroupId: 'group-1',
      tabIndex: 1,
    });
    const winProject = makeMockBrowserWindow(H1);
    const winMinimal = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateProject, stateMinimal], {
      'win-project': winProject,
      'win-minimal': winMinimal,
    });
    const db = makeDatabase(null);

    await restoreWindows(mgr, db, jest.fn());

    expect(winProject.addTabbedWindow).toHaveBeenCalledWith(winMinimal);
    expect(winMinimal.addTabbedWindow).not.toHaveBeenCalled();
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
    expect(mgr.selectTabForWindow).not.toHaveBeenCalled();
  });

  it('does not call addTabbedWindow until the grouped windows have been shown (gh#90)', async () => {
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

    const stateA = makeWindowState({ id: 'win-a', tabGroupId: 'group-1', tabIndex: 0 });
    const stateB = makeWindowState({ id: 'win-b', tabGroupId: 'group-1', tabIndex: 1 });
    const winA = makeMockBrowserWindow(H1);
    const winB = makeMockBrowserWindow(H2);
    const mgr = makeWindowStateManager([stateA, stateB], { 'win-a': winA, 'win-b': winB });
    const db = makeDatabase(null);

    const restorePromise = restoreWindows(mgr, db, jest.fn());

    // Flush enough microtask ticks to get past all of restoreWindows' own
    // await-driven validation steps (loadState, validateSDForRestore,
    // validateNoteForRestore per window) so the only thing left blocking is
    // the intentionally-unresolved whenShown() promise.
    for (let i = 0; i < 20; i++) {
      await Promise.resolve();
    }
    expect(winA.addTabbedWindow).not.toHaveBeenCalled();

    resolveShown();
    await restorePromise;

    expect(winA.addTabbedWindow).toHaveBeenCalledWith(winB);
  });

  it('skips a tab for a window destroyed while awaiting, but still groups the rest (gh#90)', async () => {
    let resolveShown: () => void = () => {};
    mockWhenShown.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveShown = resolve;
      })
    );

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

    const restorePromise = restoreWindows(mgr, db, jest.fn());
    winB.isDestroyed.mockReturnValue(true);
    resolveShown();
    await restorePromise;

    expect(winA.addTabbedWindow).toHaveBeenCalledWith(winC);
    expect(winA.addTabbedWindow).not.toHaveBeenCalledWith(winB);
  });
});
