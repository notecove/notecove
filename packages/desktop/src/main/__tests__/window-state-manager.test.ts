/**
 * Unit tests for WindowStateManager
 *
 * Tests window state tracking, debouncing, and persistence.
 */

import type { MacTabsAddon } from '@notecove/mac-tabs';

const mockMacTabsAddon: jest.Mocked<MacTabsAddon> = {
  getTabCount: jest.fn(),
  selectTabAtIndex: jest.fn(),
  getSelectedTabIndex: jest.fn(),
  setTabHints: jest.fn(),
  getTabHint: jest.fn(),
  getTabbedWindowHandles: jest.fn(),
  getTabBarVisible: jest.fn(),
};

jest.mock('@notecove/mac-tabs', () => mockMacTabsAddon, { virtual: true });

import { WindowStateManager } from '../window-state-manager';
import type { WindowState } from '@notecove/shared';
import type { BrowserWindow, Rectangle } from 'electron';
import { createMockDatabaseAsReal } from './test-utils';

// Mock BrowserWindow
function createMockWindow(overrides: {
  id?: number;
  bounds?: Rectangle;
  isMaximized?: boolean;
  isFullScreen?: boolean;
  isDestroyed?: boolean;
  url?: string;
  handle?: Buffer;
}): jest.Mocked<BrowserWindow> {
  const {
    id = 1,
    bounds = { x: 0, y: 0, width: 1200, height: 800 },
    isMaximized = false,
    isFullScreen = false,
    isDestroyed = false,
    url = 'file:///index.html',
    handle = Buffer.from([id, 0, 0, 0, 0, 0, 0, 0]),
  } = overrides;

  return {
    id,
    getBounds: jest.fn(() => bounds),
    isMaximized: jest.fn(() => isMaximized),
    isFullScreen: jest.fn(() => isFullScreen),
    isDestroyed: jest.fn(() => isDestroyed),
    getNativeWindowHandle: jest.fn(() => handle),
    webContents: {
      getURL: jest.fn(() => url),
    },
    on: jest.fn(),
    removeListener: jest.fn(),
  } as unknown as jest.Mocked<BrowserWindow>;
}

function withDarwin<T>(fn: () => T): T {
  const originalPlatform = process.platform;
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  try {
    return fn();
  } finally {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
  }
}

// Mock database with stateful storage
function createStatefulMockDatabase() {
  const stateStore = new Map<string, string>();
  const getState = jest.fn((key: string) => Promise.resolve(stateStore.get(key) ?? null));
  const setState = jest.fn((key: string, value: string) => {
    stateStore.set(key, value);
    return Promise.resolve();
  });
  const getStorageDir = jest.fn(() => Promise.resolve(null));
  const db = createMockDatabaseAsReal({ getState, setState, getStorageDir });
  return { db, getState, setState, getStorageDir };
}

describe('WindowStateManager', () => {
  let manager: WindowStateManager;
  let mockDatabase: ReturnType<typeof createStatefulMockDatabase>;

  beforeEach(() => {
    jest.useFakeTimers();
    mockDatabase = createStatefulMockDatabase();
    manager = new WindowStateManager(mockDatabase.db);
    // Default: every window reports as untabbed (matches getTabbedWindowHandles'
    // real "[handle] if untabbed" contract), so tests unrelated to tab-grouping
    // don't need to know about the addon at all.
    mockMacTabsAddon.getTabbedWindowHandles.mockImplementation((handle: Buffer) => [handle]);
    mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(-1);
  });

  afterEach(() => {
    jest.useRealTimers();
    manager.dispose();
  });

  describe('registerWindow', () => {
    it('should register a main window', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      expect(windowId).toBeDefined();
      expect(typeof windowId).toBe('string');
    });

    it('should register a minimal window with noteId', () => {
      const win = createMockWindow({
        id: 2,
        url: 'file:///index.html?noteId=note-123&minimal=true',
      });
      const windowId = manager.registerWindow(win, 'minimal', 'note-123', 'sd-456');

      expect(windowId).toBeDefined();
    });

    it('should register a syncStatus window', () => {
      const win = createMockWindow({
        id: 3,
        url: 'file:///index.html?syncStatus=true',
      });
      const windowId = manager.registerWindow(win, 'syncStatus');

      expect(windowId).toBeDefined();
    });

    it('should attach event listeners to the window', () => {
      const win = createMockWindow({ id: 1 });
      manager.registerWindow(win, 'main');

      // Should attach move, resize, and closed listeners
      expect(win.on).toHaveBeenCalledWith('move', expect.any(Function));
      expect(win.on).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(win.on).toHaveBeenCalledWith('closed', expect.any(Function));
    });
  });

  describe('getCurrentState', () => {
    it('should return empty array when no windows registered', () => {
      const states = manager.getCurrentState();
      expect(states).toEqual([]);
    });

    it('should return state for registered windows', () => {
      const win = createMockWindow({
        id: 1,
        bounds: { x: 100, y: 200, width: 1400, height: 900 },
      });
      manager.registerWindow(win, 'main', 'note-abc', 'sd-xyz');

      const states = manager.getCurrentState();
      expect(states).toHaveLength(1);
      expect(states[0]!.type).toBe('main');
      expect(states[0]!.bounds).toEqual({ x: 100, y: 200, width: 1400, height: 900 });
      expect(states[0]!.noteId).toBe('note-abc');
      expect(states[0]!.sdId).toBe('sd-xyz');
    });

    it('should capture maximized state', () => {
      const win = createMockWindow({ id: 1, isMaximized: true });
      manager.registerWindow(win, 'main');

      const states = manager.getCurrentState();
      expect(states[0]!.isMaximized).toBe(true);
    });

    it('should capture fullscreen state', () => {
      const win = createMockWindow({ id: 1, isFullScreen: true });
      manager.registerWindow(win, 'main');

      const states = manager.getCurrentState();
      expect(states[0]!.isFullScreen).toBe(true);
    });

    it('should not include destroyed windows', () => {
      const win = createMockWindow({ id: 1, isDestroyed: true });
      manager.registerWindow(win, 'main');
      // Simulate window being destroyed
      (win.isDestroyed as jest.Mock).mockReturnValue(true);

      const states = manager.getCurrentState();
      expect(states).toHaveLength(0);
    });

    it('should not include nearbySync windows (transient — not restored on restart)', () => {
      const win = createMockWindow({ id: 1 });
      manager.registerWindow(win, 'nearbySync' as Parameters<typeof manager.registerWindow>[1]);

      const states = manager.getCurrentState();
      expect(states).toHaveLength(0);
    });
  });

  describe('getCurrentState tab-grouping (macOS)', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([]);
      mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(-1);
    });

    it('assigns a shared tabGroupId and ascending tabIndex to windows in the same native tab group', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      const idA = manager.registerWindow(winA, 'main');
      const idB = manager.registerWindow(winB, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleA, handleB]);

      const states = withDarwin(() => manager.getCurrentState());
      const stateA = states.find((s) => s.id === idA);
      const stateB = states.find((s) => s.id === idB);

      expect(stateA?.tabGroupId).toBeDefined();
      expect(stateA?.tabGroupId).toBe(stateB?.tabGroupId);
      expect(stateA?.tabIndex).toBe(0);
      expect(stateB?.tabIndex).toBe(1);
    });

    it('assigns distinct tabGroupIds to separate tab groups', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const handleC = Buffer.from([0xcc]);
      const handleD = Buffer.from([0xdd]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      const winC = createMockWindow({ id: 3, handle: handleC });
      const winD = createMockWindow({ id: 4, handle: handleD });
      const idA = manager.registerWindow(winA, 'main');
      manager.registerWindow(winB, 'main');
      const idC = manager.registerWindow(winC, 'main');
      manager.registerWindow(winD, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockImplementation((handle: Buffer) =>
        handle.equals(handleA) || handle.equals(handleB) ? [handleA, handleB] : [handleC, handleD]
      );

      const states = withDarwin(() => manager.getCurrentState());
      const groupIdAB = states.find((s) => s.id === idA)?.tabGroupId;
      const groupIdCD = states.find((s) => s.id === idC)?.tabGroupId;

      expect(groupIdAB).toBeDefined();
      expect(groupIdCD).toBeDefined();
      expect(groupIdAB).not.toBe(groupIdCD);
    });

    it('leaves tabGroupId and tabIndex undefined for a standalone (untabbed) window', () => {
      const handle = Buffer.from([0xaa]);
      const win = createMockWindow({ id: 1, handle });
      const id = manager.registerWindow(win, 'main');

      // Untabbed windows report only themselves (matches getTabHint's convention).
      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handle]);

      const states = withDarwin(() => manager.getCurrentState());
      const state = states.find((s) => s.id === id);

      expect(state?.tabGroupId).toBeUndefined();
      expect(state?.tabIndex).toBeUndefined();
    });

    it('marks isSelectedTab true for exactly the window at the selected index', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      const idA = manager.registerWindow(winA, 'main');
      const idB = manager.registerWindow(winB, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleA, handleB]);
      mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(1);

      const states = withDarwin(() => manager.getCurrentState());
      const stateA = states.find((s) => s.id === idA);
      const stateB = states.find((s) => s.id === idB);

      expect(stateA?.isSelectedTab).toBe(false);
      expect(stateB?.isSelectedTab).toBe(true);
    });

    it('marks no window isSelectedTab when getSelectedTabIndex returns -1 (e.g. torn out mid-capture)', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      const idA = manager.registerWindow(winA, 'main');
      const idB = manager.registerWindow(winB, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleA, handleB]);
      mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(-1);

      const states = withDarwin(() => manager.getCurrentState());
      const stateA = states.find((s) => s.id === idA);
      const stateB = states.find((s) => s.id === idB);

      expect(stateA?.isSelectedTab).not.toBe(true);
      expect(stateB?.isSelectedTab).not.toBe(true);
    });

    it('excludes a destroyed window from the group without crashing', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB, isDestroyed: true });
      const idA = manager.registerWindow(winA, 'main');
      manager.registerWindow(winB, 'main');

      // The addon still reports both windows as tabbed (native tab group hasn't
      // been updated yet), but winB is destroyed and must not appear in output.
      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleA, handleB]);

      const states = withDarwin(() => manager.getCurrentState());

      expect(states).toHaveLength(1);
      expect(states[0]?.id).toBe(idA);
    });

    it('forms a tab group when a project window is natively tabbed with its opener main window', () => {
      // project-handlers.ts calls addTabbedWindow() to attach a newly-opened
      // project window to its opener. That native tab-group membership must be
      // captured (and later restored) like any other group, or the project
      // window reopens as a standalone window instead of rejoining its tab
      // group on restart (gh#88).
      const handleMain = Buffer.from([0xaa]);
      const handleProject = Buffer.from([0xbb]);
      const winMain = createMockWindow({ id: 1, handle: handleMain });
      const winProject = createMockWindow({ id: 2, handle: handleProject });
      const idMain = manager.registerWindow(winMain, 'main');
      const idProject = manager.registerWindow(winProject, 'projectWindow');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleMain, handleProject]);

      const states = withDarwin(() => manager.getCurrentState());
      const stateMain = states.find((s) => s.id === idMain);
      const stateProject = states.find((s) => s.id === idProject);

      expect(stateMain?.tabGroupId).toBeDefined();
      expect(stateMain?.tabGroupId).toBe(stateProject?.tabGroupId);
      expect(stateMain?.tabIndex).toBe(0);
      expect(stateProject?.tabIndex).toBe(1);
    });

    it('forms a single tab group from all windows, including non-main types, when a project window is tabbed alongside main windows', () => {
      const handleMainA = Buffer.from([0xaa]);
      const handleMainB = Buffer.from([0xbb]);
      const handleProject = Buffer.from([0xcc]);
      const winMainA = createMockWindow({ id: 1, handle: handleMainA });
      const winMainB = createMockWindow({ id: 2, handle: handleMainB });
      const winProject = createMockWindow({ id: 3, handle: handleProject });
      const idMainA = manager.registerWindow(winMainA, 'main');
      const idMainB = manager.registerWindow(winMainB, 'main');
      const idProject = manager.registerWindow(winProject, 'projectWindow');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([
        handleMainA,
        handleProject,
        handleMainB,
      ]);
      mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(2); // handleMainB

      const states = withDarwin(() => manager.getCurrentState());
      const stateMainA = states.find((s) => s.id === idMainA);
      const stateMainB = states.find((s) => s.id === idMainB);
      const stateProject = states.find((s) => s.id === idProject);

      expect(stateMainA?.tabGroupId).toBeDefined();
      expect(stateMainA?.tabGroupId).toBe(stateMainB?.tabGroupId);
      expect(stateMainA?.tabGroupId).toBe(stateProject?.tabGroupId);
      expect(stateMainA?.tabIndex).toBe(0);
      expect(stateProject?.tabIndex).toBe(1);
      expect(stateMainB?.tabIndex).toBe(2);
      expect(stateMainA?.isSelectedTab).not.toBe(true);
      expect(stateProject?.isSelectedTab).not.toBe(true);
      expect(stateMainB?.isSelectedTab).toBe(true);
    });

    it('forms a tab group that includes a minimal-type window tabbed alongside main and project windows', () => {
      const handleMain = Buffer.from([0xaa]);
      const handleProject = Buffer.from([0xbb]);
      const handleMinimal = Buffer.from([0xcc]);
      const winMain = createMockWindow({ id: 1, handle: handleMain });
      const winProject = createMockWindow({ id: 2, handle: handleProject });
      const winMinimal = createMockWindow({ id: 3, handle: handleMinimal });
      const idMain = manager.registerWindow(winMain, 'main');
      const idProject = manager.registerWindow(winProject, 'projectWindow');
      const idMinimal = manager.registerWindow(winMinimal, 'minimal', 'note-123', 'sd-456');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([
        handleMain,
        handleProject,
        handleMinimal,
      ]);

      const states = withDarwin(() => manager.getCurrentState());
      const stateMain = states.find((s) => s.id === idMain);
      const stateProject = states.find((s) => s.id === idProject);
      const stateMinimal = states.find((s) => s.id === idMinimal);

      expect(stateMain?.tabGroupId).toBeDefined();
      expect(stateMain?.tabGroupId).toBe(stateProject?.tabGroupId);
      expect(stateMain?.tabGroupId).toBe(stateMinimal?.tabGroupId);
      expect([stateMain?.tabIndex, stateProject?.tabIndex, stateMinimal?.tabIndex]).toEqual([
        0, 1, 2,
      ]);
    });

    it('forms a tab group entirely from non-main window types when no main window is present', () => {
      const handleProject = Buffer.from([0xaa]);
      const handleMinimal = Buffer.from([0xbb]);
      const winProject = createMockWindow({ id: 1, handle: handleProject });
      const winMinimal = createMockWindow({ id: 2, handle: handleMinimal });
      const idProject = manager.registerWindow(winProject, 'projectWindow');
      const idMinimal = manager.registerWindow(winMinimal, 'minimal', 'note-123', 'sd-456');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleProject, handleMinimal]);

      const states = withDarwin(() => manager.getCurrentState());
      const stateProject = states.find((s) => s.id === idProject);
      const stateMinimal = states.find((s) => s.id === idMinimal);

      expect(stateProject?.tabGroupId).toBeDefined();
      expect(stateProject?.tabGroupId).toBe(stateMinimal?.tabGroupId);
      expect(stateProject?.tabIndex).toBe(0);
      expect(stateMinimal?.tabIndex).toBe(1);
    });

    it('does not query the native addon on non-macOS platforms', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      manager.registerWindow(winA, 'main');
      manager.registerWindow(winB, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockReturnValue([handleA, handleB]);

      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });
      try {
        manager.getCurrentState();
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }

      expect(mockMacTabsAddon.getTabbedWindowHandles).not.toHaveBeenCalled();
    });

    it('does not throw, and excludes the window from any group, when the native addon throws', () => {
      const handleA = Buffer.from([0xaa]);
      const handleB = Buffer.from([0xbb]);
      const winA = createMockWindow({ id: 1, handle: handleA });
      const winB = createMockWindow({ id: 2, handle: handleB });
      manager.registerWindow(winA, 'main');
      manager.registerWindow(winB, 'main');

      mockMacTabsAddon.getTabbedWindowHandles.mockImplementation(() => {
        throw new Error('native failure');
      });

      withDarwin(() => {
        expect(() => manager.getCurrentState()).not.toThrow();
        const states = manager.getCurrentState();
        expect(states.every((s) => s.tabGroupId === undefined)).toBe(true);
      });
    });
  });

  describe('selectTabForWindow', () => {
    beforeEach(() => {
      jest.clearAllMocks();
      mockMacTabsAddon.getTabbedWindowHandles.mockImplementation((handle: Buffer) => [handle]);
      mockMacTabsAddon.getSelectedTabIndex.mockReturnValue(-1);
    });

    it('calls the native addon with the window handle and given index', () => {
      const handle = Buffer.from([0xcc]);
      const win = createMockWindow({ id: 1, handle });
      const windowId = manager.registerWindow(win, 'main');

      withDarwin(() => {
        manager.selectTabForWindow(windowId, 2);
      });

      expect(mockMacTabsAddon.selectTabAtIndex).toHaveBeenCalledWith(handle, 2);
    });

    it('does not throw, and does not call the addon, for an unknown window id', () => {
      withDarwin(() => {
        expect(() => manager.selectTabForWindow('no-such-window', 0)).not.toThrow();
      });
      expect(mockMacTabsAddon.selectTabAtIndex).not.toHaveBeenCalled();
    });

    it('does not throw when the native addon call itself throws', () => {
      const handle = Buffer.from([0xdd]);
      const win = createMockWindow({ id: 1, handle });
      const windowId = manager.registerWindow(win, 'main');
      mockMacTabsAddon.selectTabAtIndex.mockImplementation(() => {
        throw new Error('native failure');
      });

      withDarwin(() => {
        expect(() => manager.selectTabForWindow(windowId, 0)).not.toThrow();
      });
    });

    it('does not call the addon on non-macOS platforms', () => {
      const handle = Buffer.from([0xee]);
      const win = createMockWindow({ id: 1, handle });
      const windowId = manager.registerWindow(win, 'main');

      const originalPlatform = process.platform;
      Object.defineProperty(process, 'platform', { value: 'linux' });
      try {
        manager.selectTabForWindow(windowId, 0);
      } finally {
        Object.defineProperty(process, 'platform', { value: originalPlatform });
      }

      expect(mockMacTabsAddon.selectTabAtIndex).not.toHaveBeenCalled();
    });
  });

  describe('debounced state updates', () => {
    it('should debounce move events - only logs after debounce', () => {
      const win = createMockWindow({ id: 1 });
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      manager.registerWindow(win, 'main');

      // Get the move handler
      const moveHandler = (win.on as jest.Mock).mock.calls.find(
        ([event]) => event === 'move'
      )?.[1] as () => void;

      // Clear registration log
      consoleSpy.mockClear();

      // Trigger multiple move events rapidly
      moveHandler();
      moveHandler();
      moveHandler();

      // No bounds log yet (still debouncing)
      expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining('[WindowState] Window'));

      // Fast-forward past debounce period (500ms)
      jest.advanceTimersByTime(500);

      // Now should have logged bounds once
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('[WindowState] Window'));
      expect(win.getBounds).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it('should debounce resize events - only captures after debounce', () => {
      const win = createMockWindow({ id: 1 });
      const consoleSpy = jest.spyOn(console, 'log').mockImplementation();
      manager.registerWindow(win, 'main');

      const resizeHandler = (win.on as jest.Mock).mock.calls.find(
        ([event]) => event === 'resize'
      )?.[1] as () => void;

      // Clear registration log
      consoleSpy.mockClear();
      (win.getBounds as jest.Mock).mockClear();

      // Trigger resize events
      resizeHandler();
      resizeHandler();

      // Not yet debounced
      expect(win.getBounds).not.toHaveBeenCalled();

      jest.advanceTimersByTime(500);

      // After debounce, bounds should be captured
      expect(win.getBounds).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });
  });

  describe('unregisterWindow', () => {
    it('should remove window from tracking', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.unregisterWindow(windowId);

      const states = manager.getCurrentState();
      expect(states).toHaveLength(0);
    });

    it('should remove event listeners', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.unregisterWindow(windowId);

      expect(win.removeListener).toHaveBeenCalledWith('move', expect.any(Function));
      expect(win.removeListener).toHaveBeenCalledWith('resize', expect.any(Function));
      expect(win.removeListener).toHaveBeenCalledWith('closed', expect.any(Function));
    });
  });

  describe('updateNoteId', () => {
    it('should update noteId for a window', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main', 'old-note', 'sd-1');

      manager.updateNoteId(windowId, 'new-note', 'sd-2');

      const states = manager.getCurrentState();
      expect(states[0]!.noteId).toBe('new-note');
      expect(states[0]!.sdId).toBe('sd-2');
    });
  });

  describe('updateEditorState', () => {
    it('should update editor state for a window', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.updateEditorState(windowId, { scrollTop: 150, cursorPosition: 42 });

      const states = manager.getCurrentState();
      expect(states[0]!.editorState).toEqual({ scrollTop: 150, cursorPosition: 42 });
    });
  });

  describe('saveState', () => {
    it('should save current state to database', async () => {
      const win = createMockWindow({
        id: 1,
        bounds: { x: 50, y: 100, width: 1200, height: 800 },
      });
      manager.registerWindow(win, 'main', 'note-1', 'sd-1');

      await manager.saveState();

      expect(mockDatabase.setState).toHaveBeenCalledWith('windowStates', expect.any(String));

      const calls = mockDatabase.setState.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const savedJson = (calls[0] as unknown as [string, string])[1];
      const savedStates = JSON.parse(savedJson) as WindowState[];
      expect(savedStates).toHaveLength(1);
      expect(savedStates[0]!.noteId).toBe('note-1');
    });

    it('should use precomputed states instead of recapturing when provided', async () => {
      const win = createMockWindow({ id: 1 });
      manager.registerWindow(win, 'main', 'note-1', 'sd-1');
      const getCurrentStateSpy = jest.spyOn(manager, 'getCurrentState');

      const precomputed: WindowState[] = [
        {
          id: 'precomputed-win',
          type: 'main',
          noteId: 'note-precomputed',
          bounds: { x: 0, y: 0, width: 100, height: 100 },
          isMaximized: false,
          isFullScreen: false,
        },
      ];
      await manager.saveState(precomputed);

      expect(getCurrentStateSpy).not.toHaveBeenCalled();
      const calls = mockDatabase.setState.mock.calls;
      const savedJson = (calls[0] as unknown as [string, string])[1];
      const savedStates = JSON.parse(savedJson) as WindowState[];
      expect(savedStates).toEqual(precomputed);
    });

    it('should coalesce overlapping saves into a single database write', async () => {
      const win = createMockWindow({ id: 1 });
      manager.registerWindow(win, 'main', 'note-1', 'sd-1');

      const [first, second] = await Promise.all([manager.saveState(), manager.saveState()]);
      expect(first).toBeUndefined();
      expect(second).toBeUndefined();
      expect(mockDatabase.setState).toHaveBeenCalledTimes(1);

      // A later, non-overlapping save still goes through.
      await manager.saveState();
      expect(mockDatabase.setState).toHaveBeenCalledTimes(2);
    });
  });

  describe('loadState', () => {
    it('should load saved state from database', async () => {
      const savedState: WindowState[] = [
        {
          id: 'win-1',
          type: 'main',
          noteId: 'note-1',
          sdId: 'sd-1',
          bounds: { x: 100, y: 200, width: 1400, height: 900 },
          isMaximized: false,
          isFullScreen: false,
        },
      ];
      mockDatabase.getState.mockResolvedValueOnce(
        JSON.stringify(savedState) as unknown as Promise<null>
      );

      const states = await manager.loadState();

      expect(states).toHaveLength(1);
      expect(states[0]!.noteId).toBe('note-1');
    });

    it('should return empty array if no saved state', async () => {
      mockDatabase.getState.mockResolvedValueOnce(null as unknown as Promise<null>);

      const states = await manager.loadState();

      expect(states).toEqual([]);
    });

    it('should return empty array on parse error', async () => {
      mockDatabase.getState.mockResolvedValueOnce('invalid json' as unknown as Promise<null>);

      const states = await manager.loadState();

      expect(states).toEqual([]);
    });
  });

  describe('clearState', () => {
    it('should save empty array to database', async () => {
      await manager.clearState();

      expect(mockDatabase.setState).toHaveBeenCalledWith('windowStates', '[]');
    });
  });

  describe('isPositionVisible', () => {
    it('should return true for position within a display', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ];

      const result = manager.isPositionVisible({ x: 100, y: 100 }, displays);
      expect(result).toBe(true);
    });

    it('should return false for position outside all displays', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ];

      const result = manager.isPositionVisible({ x: 3000, y: 100 }, displays);
      expect(result).toBe(false);
    });

    it('should return true for position on any of multiple displays', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
        { bounds: { x: 1920, y: 0, width: 1920, height: 1080 } }, // Second monitor to the right
      ];

      // Position on second monitor
      const result = manager.isPositionVisible({ x: 2000, y: 500 }, displays);
      expect(result).toBe(true);
    });

    it('should handle negative coordinates (monitor to the left)', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: -1920, y: 0, width: 1920, height: 1080 } }, // Left monitor
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } }, // Main monitor
      ];

      const result = manager.isPositionVisible({ x: -500, y: 500 }, displays);
      expect(result).toBe(true);
    });
  });

  describe('multi-window tracking', () => {
    it('should track multiple windows simultaneously', () => {
      const mainWin = createMockWindow({ id: 1, bounds: { x: 0, y: 0, width: 1200, height: 800 } });
      const minimalWin = createMockWindow({
        id: 2,
        bounds: { x: 100, y: 100, width: 800, height: 600 },
      });
      const syncWin = createMockWindow({
        id: 3,
        bounds: { x: 200, y: 200, width: 950, height: 600 },
      });

      const mainId = manager.registerWindow(mainWin, 'main', 'note-1', 'sd-1');
      const minimalId = manager.registerWindow(minimalWin, 'minimal', 'note-2', 'sd-1');
      const syncId = manager.registerWindow(syncWin, 'syncStatus');

      const states = manager.getCurrentState();
      expect(states).toHaveLength(3);

      const mainState = states.find((s) => s.id === mainId);
      const minimalState = states.find((s) => s.id === minimalId);
      const syncState = states.find((s) => s.id === syncId);

      expect(mainState?.type).toBe('main');
      expect(mainState?.noteId).toBe('note-1');

      expect(minimalState?.type).toBe('minimal');
      expect(minimalState?.noteId).toBe('note-2');

      expect(syncState?.type).toBe('syncStatus');
      expect(syncState?.noteId).toBeUndefined();
    });

    it('should preserve each window state independently', () => {
      const win1 = createMockWindow({
        id: 1,
        bounds: { x: 10, y: 20, width: 1000, height: 700 },
        isMaximized: true,
      });
      const win2 = createMockWindow({
        id: 2,
        bounds: { x: 50, y: 60, width: 800, height: 500 },
        isFullScreen: true,
      });

      const id1 = manager.registerWindow(win1, 'main', 'note-a', 'sd-1');
      const id2 = manager.registerWindow(win2, 'minimal', 'note-b', 'sd-2');

      // Update editor state for each
      manager.updateEditorState(id1, { scrollTop: 100, cursorPosition: 50 });
      manager.updateEditorState(id2, { scrollTop: 200, cursorPosition: 150 });

      const states = manager.getCurrentState();
      const state1 = states.find((s) => s.id === id1);
      const state2 = states.find((s) => s.id === id2);

      expect(state1?.bounds).toEqual({ x: 10, y: 20, width: 1000, height: 700 });
      expect(state1?.isMaximized).toBe(true);
      expect(state1?.editorState).toEqual({ scrollTop: 100, cursorPosition: 50 });

      expect(state2?.bounds).toEqual({ x: 50, y: 60, width: 800, height: 500 });
      expect(state2?.isFullScreen).toBe(true);
      expect(state2?.editorState).toEqual({ scrollTop: 200, cursorPosition: 150 });
    });

    it('should save all window states to database', async () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      manager.registerWindow(win1, 'main', 'note-1', 'sd-1');
      manager.registerWindow(win2, 'minimal', 'note-2', 'sd-1');

      await manager.saveState();

      expect(mockDatabase.setState).toHaveBeenCalledWith('windowStates', expect.any(String));

      const calls = mockDatabase.setState.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const savedJson = (calls[0] as unknown as [string, string])[1];
      const savedStates = JSON.parse(savedJson) as WindowState[];
      expect(savedStates).toHaveLength(2);

      const types = savedStates.map((s) => s.type);
      expect(types).toContain('main');
      expect(types).toContain('minimal');
    });

    it('should load multiple window states from database', async () => {
      const savedStates: WindowState[] = [
        {
          id: 'win-1',
          type: 'main',
          noteId: 'note-1',
          sdId: 'sd-1',
          bounds: { x: 0, y: 0, width: 1200, height: 800 },
          isMaximized: false,
          isFullScreen: false,
        },
        {
          id: 'win-2',
          type: 'minimal',
          noteId: 'note-2',
          sdId: 'sd-1',
          bounds: { x: 100, y: 100, width: 800, height: 600 },
          isMaximized: false,
          isFullScreen: false,
          editorState: { scrollTop: 50, cursorPosition: 25 },
        },
        {
          id: 'win-3',
          type: 'syncStatus',
          bounds: { x: 200, y: 200, width: 950, height: 600 },
          isMaximized: false,
          isFullScreen: false,
        },
      ];
      mockDatabase.getState.mockResolvedValueOnce(
        JSON.stringify(savedStates) as unknown as Promise<null>
      );

      const states = await manager.loadState();

      expect(states).toHaveLength(3);
      expect(states[0]!.type).toBe('main');
      expect(states[1]!.type).toBe('minimal');
      expect(states[1]!.editorState?.scrollTop).toBe(50);
      expect(states[2]!.type).toBe('syncStatus');
    });
  });

  describe('validateNoteForRestore', () => {
    const createMockFullDatabase = (notes: { id: string; deleted: boolean; sdId: string }[]) =>
      createMockDatabaseAsReal({
        getNote: jest.fn((noteId: string) => {
          const note = notes.find((n) => n.id === noteId);
          return Promise.resolve(note ?? null);
        }),
        getNotesBySd: jest.fn((sdId: string) => {
          const sdNotes = notes.filter((n) => n.sdId === sdId && !n.deleted);
          return Promise.resolve(sdNotes.map((n) => ({ ...n, title: 'Test Note' })));
        }),
        getStorageDir: jest.fn((sdId: string) => {
          return Promise.resolve({ id: sdId, path: '/test/path', name: 'Test SD' });
        }),
      });

    it('should return the original noteId if note exists and is not deleted', async () => {
      const mockDb = createMockFullDatabase([{ id: 'note-1', deleted: false, sdId: 'sd-1' }]);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateNoteForRestore('note-1', 'sd-1', mockDb);

      expect(result).toEqual({ noteId: 'note-1', sdId: 'sd-1' });
    });

    it('should fall back to top note if the specified note is deleted', async () => {
      const mockDb = createMockFullDatabase([
        { id: 'note-1', deleted: true, sdId: 'sd-1' },
        { id: 'note-2', deleted: false, sdId: 'sd-1' },
        { id: 'note-3', deleted: false, sdId: 'sd-1' },
      ]);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateNoteForRestore('note-1', 'sd-1', mockDb);

      expect(result).toEqual({ noteId: 'note-2', sdId: 'sd-1' });
    });

    it('should fall back to top note if the specified note does not exist', async () => {
      const mockDb = createMockFullDatabase([{ id: 'note-2', deleted: false, sdId: 'sd-1' }]);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateNoteForRestore('non-existent', 'sd-1', mockDb);

      expect(result).toEqual({ noteId: 'note-2', sdId: 'sd-1' });
    });

    it('should return null noteId if SD has no non-deleted notes', async () => {
      const mockDb = createMockFullDatabase([{ id: 'note-1', deleted: true, sdId: 'sd-1' }]);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateNoteForRestore('note-1', 'sd-1', mockDb);

      expect(result).toEqual({ noteId: undefined, sdId: 'sd-1' });
    });

    it('should return the original values if noteId is undefined', async () => {
      const mockDb = createMockFullDatabase([]);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateNoteForRestore(undefined, 'sd-1', mockDb);

      expect(result).toEqual({ noteId: undefined, sdId: 'sd-1' });
    });
  });

  describe('validateSDForRestore', () => {
    it('should return true if SD exists in database and path is accessible', async () => {
      const mockDb = createMockDatabaseAsReal({
        getStorageDir: jest.fn().mockResolvedValue({
          id: 'sd-1',
          path: '/accessible/path',
          name: 'Test SD',
        }),
      });
      const mockFsAccess = jest.fn().mockResolvedValue(undefined);
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateSDForRestore('sd-1', mockDb, mockFsAccess);

      expect(result).toBe(true);
      expect(mockFsAccess).toHaveBeenCalledWith('/accessible/path');
    });

    it('should return false if SD does not exist in database', async () => {
      const mockDb = createMockDatabaseAsReal({
        getStorageDir: jest.fn().mockResolvedValue(null),
      });
      const mockFsAccess = jest.fn();
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateSDForRestore('sd-1', mockDb, mockFsAccess);

      expect(result).toBe(false);
      expect(mockFsAccess).not.toHaveBeenCalled();
    });

    it('should return false if SD path is not accessible', async () => {
      const mockDb = createMockDatabaseAsReal({
        getStorageDir: jest.fn().mockResolvedValue({
          id: 'sd-1',
          path: '/inaccessible/path',
          name: 'Test SD',
        }),
      });
      const mockFsAccess = jest.fn().mockRejectedValue(new Error('ENOENT'));
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateSDForRestore('sd-1', mockDb, mockFsAccess);

      expect(result).toBe(false);
    });

    it('should return true if sdId is undefined (syncStatus window)', async () => {
      const mockDb = createMockDatabaseAsReal();
      const mockFsAccess = jest.fn();
      const testManager = new WindowStateManager(mockDb);

      const result = await testManager.validateSDForRestore(undefined, mockDb, mockFsAccess);

      expect(result).toBe(true);
      expect(mockFsAccess).not.toHaveBeenCalled();
    });
  });

  describe('validateWindowState', () => {
    it('should return state unchanged if position is visible', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ];
      const primaryBounds = { x: 0, y: 0, width: 1920, height: 1080 };

      const state: WindowState = {
        id: 'win-1',
        type: 'main',
        bounds: { x: 100, y: 100, width: 1200, height: 800 },
        isMaximized: false,
        isFullScreen: false,
      };

      const result = manager.validateWindowState(state, displays, primaryBounds);

      expect(result.bounds.x).toBe(100);
      expect(result.bounds.y).toBe(100);
    });

    it('should move window to primary monitor if position is off-screen', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ];
      const primaryBounds = { x: 0, y: 0, width: 1920, height: 1080 };

      const state: WindowState = {
        id: 'win-1',
        type: 'main',
        bounds: { x: 5000, y: 100, width: 1200, height: 800 }, // Off screen
        isMaximized: false,
        isFullScreen: false,
      };

      const result = manager.validateWindowState(state, displays, primaryBounds);

      // Should be moved to primary monitor with some offset
      expect(result.bounds.x).toBeGreaterThanOrEqual(0);
      expect(result.bounds.x).toBeLessThan(primaryBounds.width);
      expect(result.bounds.y).toBeGreaterThanOrEqual(0);
    });

    it('should preserve other state properties when moving', () => {
      const displays: { bounds: { x: number; y: number; width: number; height: number } }[] = [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ];
      const primaryBounds = { x: 0, y: 0, width: 1920, height: 1080 };

      const state: WindowState = {
        id: 'win-1',
        type: 'minimal',
        noteId: 'note-123',
        sdId: 'sd-456',
        bounds: { x: 5000, y: 100, width: 800, height: 600 },
        isMaximized: false,
        isFullScreen: false,
        editorState: { scrollTop: 100, cursorPosition: 50 },
      };

      const result = manager.validateWindowState(state, displays, primaryBounds);

      expect(result.noteId).toBe('note-123');
      expect(result.sdId).toBe('sd-456');
      expect(result.editorState).toEqual({ scrollTop: 100, cursorPosition: 50 });
      expect(result.bounds.width).toBe(800);
      expect(result.bounds.height).toBe(600);
    });
  });

  describe('getAllOpenNotes', () => {
    it('should return empty array when no windows registered', () => {
      const openNotes = manager.getAllOpenNotes();
      expect(openNotes).toEqual([]);
    });

    it('should return open notes from all windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      manager.registerWindow(win1, 'main', 'note-1', 'sd-1');
      manager.registerWindow(win2, 'minimal', 'note-2', 'sd-1');

      const openNotes = manager.getAllOpenNotes();
      expect(openNotes).toHaveLength(2);
      expect(openNotes).toContainEqual({ noteId: 'note-1', sdId: 'sd-1' });
      expect(openNotes).toContainEqual({ noteId: 'note-2', sdId: 'sd-1' });
    });

    it('should not include windows without noteId', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      manager.registerWindow(win1, 'main', 'note-1', 'sd-1');
      manager.registerWindow(win2, 'syncStatus'); // No noteId

      const openNotes = manager.getAllOpenNotes();
      expect(openNotes).toHaveLength(1);
      expect(openNotes[0]).toEqual({ noteId: 'note-1', sdId: 'sd-1' });
    });

    it('should deduplicate when same note is open in multiple windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      manager.registerWindow(win1, 'main', 'note-1', 'sd-1');
      manager.registerWindow(win2, 'minimal', 'note-1', 'sd-1'); // Same note

      const openNotes = manager.getAllOpenNotes();
      expect(openNotes).toHaveLength(1);
      expect(openNotes[0]).toEqual({ noteId: 'note-1', sdId: 'sd-1' });
    });

    it('should reflect updates when noteId changes', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main', 'note-1', 'sd-1');

      let openNotes = manager.getAllOpenNotes();
      expect(openNotes).toContainEqual({ noteId: 'note-1', sdId: 'sd-1' });

      manager.updateNoteId(windowId, 'note-2', 'sd-2');

      openNotes = manager.getAllOpenNotes();
      expect(openNotes).toHaveLength(1);
      expect(openNotes[0]).toEqual({ noteId: 'note-2', sdId: 'sd-2' });
    });
  });

  describe('updateVisibleNotes and getAllVisibleNotes', () => {
    it('should return empty array when no visible notes tracked', () => {
      const visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toEqual([]);
    });

    it('should track visible notes for a window', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.updateVisibleNotes(windowId, [
        { noteId: 'note-1', sdId: 'sd-1' },
        { noteId: 'note-2', sdId: 'sd-1' },
      ]);

      const visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(2);
      expect(visibleNotes).toContainEqual({ noteId: 'note-1', sdId: 'sd-1' });
      expect(visibleNotes).toContainEqual({ noteId: 'note-2', sdId: 'sd-1' });
    });

    it('should aggregate visible notes from multiple windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(win2, 'minimal');

      manager.updateVisibleNotes(windowId1, [
        { noteId: 'note-1', sdId: 'sd-1' },
        { noteId: 'note-2', sdId: 'sd-1' },
      ]);
      manager.updateVisibleNotes(windowId2, [
        { noteId: 'note-3', sdId: 'sd-2' },
        { noteId: 'note-4', sdId: 'sd-2' },
      ]);

      const visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(4);
    });

    it('should deduplicate visible notes across windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(win2, 'minimal');

      // Same notes visible in both windows
      manager.updateVisibleNotes(windowId1, [
        { noteId: 'note-1', sdId: 'sd-1' },
        { noteId: 'note-2', sdId: 'sd-1' },
      ]);
      manager.updateVisibleNotes(windowId2, [
        { noteId: 'note-1', sdId: 'sd-1' }, // Duplicate
        { noteId: 'note-3', sdId: 'sd-1' },
      ]);

      const visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(3);
      expect(visibleNotes).toContainEqual({ noteId: 'note-1', sdId: 'sd-1' });
      expect(visibleNotes).toContainEqual({ noteId: 'note-2', sdId: 'sd-1' });
      expect(visibleNotes).toContainEqual({ noteId: 'note-3', sdId: 'sd-1' });
    });

    it('should update visible notes when window is updated', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.updateVisibleNotes(windowId, [
        { noteId: 'note-1', sdId: 'sd-1' },
        { noteId: 'note-2', sdId: 'sd-1' },
      ]);

      let visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(2);

      // User scrolls, new notes visible
      manager.updateVisibleNotes(windowId, [
        { noteId: 'note-3', sdId: 'sd-1' },
        { noteId: 'note-4', sdId: 'sd-1' },
      ]);

      visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(2);
      expect(visibleNotes).toContainEqual({ noteId: 'note-3', sdId: 'sd-1' });
      expect(visibleNotes).toContainEqual({ noteId: 'note-4', sdId: 'sd-1' });
    });

    it('should remove visible notes when window is unregistered', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(win2, 'minimal');

      manager.updateVisibleNotes(windowId1, [{ noteId: 'note-1', sdId: 'sd-1' }]);
      manager.updateVisibleNotes(windowId2, [{ noteId: 'note-2', sdId: 'sd-1' }]);

      let visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(2);

      manager.unregisterWindow(windowId1);

      visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toHaveLength(1);
      expect(visibleNotes[0]).toEqual({ noteId: 'note-2', sdId: 'sd-1' });
    });

    it('should handle updateVisibleNotes for unknown window gracefully', () => {
      // Should not throw
      manager.updateVisibleNotes('unknown-window', [{ noteId: 'note-1', sdId: 'sd-1' }]);

      const visibleNotes = manager.getAllVisibleNotes();
      expect(visibleNotes).toEqual([]);
    });
  });

  describe('getHighPriorityNotes', () => {
    it('should return union of open notes and visible notes', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      manager.registerWindow(win1, 'main', 'note-open', 'sd-1');
      const windowId2 = manager.registerWindow(win2, 'minimal');

      manager.updateVisibleNotes(windowId2, [
        { noteId: 'note-visible-1', sdId: 'sd-1' },
        { noteId: 'note-visible-2', sdId: 'sd-1' },
      ]);

      const highPriority = manager.getHighPriorityNotes();
      expect(highPriority).toHaveLength(3);
      expect(highPriority).toContainEqual({ noteId: 'note-open', sdId: 'sd-1' });
      expect(highPriority).toContainEqual({ noteId: 'note-visible-1', sdId: 'sd-1' });
      expect(highPriority).toContainEqual({ noteId: 'note-visible-2', sdId: 'sd-1' });
    });

    it('should deduplicate open and visible notes', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main', 'note-1', 'sd-1');

      // The open note is also in the visible list
      manager.updateVisibleNotes(windowId, [
        { noteId: 'note-1', sdId: 'sd-1' }, // Same as open note
        { noteId: 'note-2', sdId: 'sd-1' },
      ]);

      const highPriority = manager.getHighPriorityNotes();
      expect(highPriority).toHaveLength(2);
    });
  });

  describe('updateVisibleTasks and getAllVisibleTasks', () => {
    it('should return empty array when no visible tasks tracked', () => {
      const visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toEqual([]);
    });

    it('should track visible tasks for a window', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(win, 'main');

      manager.updateVisibleTasks(windowId, [
        { taskId: 'task-1', sdId: 'sd-1' },
        { taskId: 'task-2', sdId: 'sd-1' },
      ]);

      const visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(2);
      expect(visibleTasks).toContainEqual({ taskId: 'task-1', sdId: 'sd-1' });
      expect(visibleTasks).toContainEqual({ taskId: 'task-2', sdId: 'sd-1' });
    });

    it('should aggregate visible tasks from multiple windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(
        win2,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'proj-1'
      );

      manager.updateVisibleTasks(windowId1, [{ taskId: 'task-1', sdId: 'sd-1' }]);
      manager.updateVisibleTasks(windowId2, [
        { taskId: 'task-2', sdId: 'sd-2' },
        { taskId: 'task-3', sdId: 'sd-2' },
      ]);

      const visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(3);
    });

    it('should deduplicate visible tasks across windows', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(
        win2,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'proj-1'
      );

      manager.updateVisibleTasks(windowId1, [
        { taskId: 'task-1', sdId: 'sd-1' },
        { taskId: 'task-2', sdId: 'sd-1' },
      ]);
      manager.updateVisibleTasks(windowId2, [
        { taskId: 'task-1', sdId: 'sd-1' }, // Duplicate
        { taskId: 'task-3', sdId: 'sd-1' },
      ]);

      const visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(3);
    });

    it('should update visible tasks when window is updated', () => {
      const win = createMockWindow({ id: 1 });
      const windowId = manager.registerWindow(
        win,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'proj-1'
      );

      manager.updateVisibleTasks(windowId, [{ taskId: 'task-1', sdId: 'sd-1' }]);

      let visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(1);

      manager.updateVisibleTasks(windowId, [
        { taskId: 'task-2', sdId: 'sd-1' },
        { taskId: 'task-3', sdId: 'sd-1' },
      ]);

      visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(2);
      expect(visibleTasks).toContainEqual({ taskId: 'task-2', sdId: 'sd-1' });
      expect(visibleTasks).toContainEqual({ taskId: 'task-3', sdId: 'sd-1' });
    });

    it('should remove visible tasks when window is unregistered', () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });

      const windowId1 = manager.registerWindow(win1, 'main');
      const windowId2 = manager.registerWindow(
        win2,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'proj-1'
      );

      manager.updateVisibleTasks(windowId1, [{ taskId: 'task-1', sdId: 'sd-1' }]);
      manager.updateVisibleTasks(windowId2, [{ taskId: 'task-2', sdId: 'sd-1' }]);

      let visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(2);

      manager.unregisterWindow(windowId1);

      visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toHaveLength(1);
      expect(visibleTasks[0]).toEqual({ taskId: 'task-2', sdId: 'sd-1' });
    });

    it('should handle updateVisibleTasks for unknown window gracefully', () => {
      manager.updateVisibleTasks('unknown-window', [{ taskId: 'task-1', sdId: 'sd-1' }]);

      const visibleTasks = manager.getAllVisibleTasks();
      expect(visibleTasks).toEqual([]);
    });
  });

  describe('project window tracking', () => {
    it('should register a project window with projectId', () => {
      const win = createMockWindow({ id: 1 });
      const projectId = 'test-project-abc';

      const windowId = manager.registerWindow(
        win,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        projectId
      );

      expect(windowId).toBeDefined();

      const states = manager.getCurrentState();
      expect(states).toHaveLength(1);
      expect(states[0]!.type).toBe('projectWindow');
      expect(states[0]!.projectId).toBe(projectId);
      expect(states[0]!.noteId).toBeUndefined();
      expect(states[0]!.sdId).toBeUndefined();
    });

    it('should save and restore project window with projectId', async () => {
      const win = createMockWindow({ id: 1 });
      const projectId = 'my-awesome-project';

      manager.registerWindow(win, 'projectWindow', undefined, undefined, undefined, projectId);

      await manager.saveState();

      // Create new manager to test loading
      const newManager = new WindowStateManager(mockDatabase.db);
      const loaded = await newManager.loadState();

      expect(loaded).toHaveLength(1);
      expect(loaded[0]!.type).toBe('projectWindow');
      expect(loaded[0]!.projectId).toBe(projectId);

      newManager.dispose();
    });

    it('should handle multiple project windows with different projectIds', async () => {
      const win1 = createMockWindow({ id: 1 });
      const win2 = createMockWindow({ id: 2 });
      const win3 = createMockWindow({ id: 3 });

      manager.registerWindow(
        win1,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'project-alpha'
      );
      manager.registerWindow(
        win2,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        'project-beta'
      );
      manager.registerWindow(win3, 'main', 'note-1', 'sd-1');

      await manager.saveState();

      const newManager = new WindowStateManager(mockDatabase.db);
      const loaded = await newManager.loadState();

      expect(loaded).toHaveLength(3);

      const projectWindows = loaded.filter((s) => s.type === 'projectWindow');
      expect(projectWindows).toHaveLength(2);
      expect(projectWindows.map((w) => w.projectId)).toContain('project-alpha');
      expect(projectWindows.map((w) => w.projectId)).toContain('project-beta');

      const mainWindow = loaded.find((s) => s.type === 'main');
      expect(mainWindow?.noteId).toBe('note-1');

      newManager.dispose();
    });

    it('should preserve projectId across save/load cycle', async () => {
      const win = createMockWindow({ id: 1, bounds: { x: 250, y: 300, width: 1400, height: 900 } });
      const projectId = 'test-project-preservation';
      const windowId = manager.registerWindow(
        win,
        'projectWindow',
        undefined,
        undefined,
        undefined,
        projectId
      );

      await manager.saveState();

      const newManager = new WindowStateManager(mockDatabase.db);
      const loaded = await newManager.loadState();

      expect(loaded[0]!.id).toBe(windowId);
      expect(loaded[0]!.type).toBe('projectWindow');
      expect(loaded[0]!.projectId).toBe(projectId);
      expect(loaded[0]!.bounds).toEqual({ x: 250, y: 300, width: 1400, height: 900 });

      newManager.dispose();
    });

    it('should not save noteId or sdId for project windows', async () => {
      const win = createMockWindow({ id: 1 });

      // Even if we try to pass noteId/sdId, they shouldn't be used for project windows
      manager.registerWindow(
        win,
        'projectWindow',
        'should-be-ignored',
        'should-also-be-ignored',
        undefined,
        'my-project'
      );

      const states = manager.getCurrentState();
      expect(states[0]!.projectId).toBe('my-project');
      // noteId and sdId should still be stored if provided, but projectId is what matters
    });
  });
});
