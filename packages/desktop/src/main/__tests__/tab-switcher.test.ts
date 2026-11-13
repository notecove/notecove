/**
 * Tests for the tab-switcher main module.
 *
 * Verifies the pure-JS decision logic (Cmd+9 = last tab, out-of-range no-op,
 * single/no-tab no-op, no-focused-window no-op, addon-unavailable no-op) without
 * loading the real native .node — the addon is mocked virtually.
 */

import type { MacTabsAddon } from '@notecove/mac-tabs';

const mockAddon: jest.Mocked<MacTabsAddon> = {
  getTabCount: jest.fn(),
  selectTabAtIndex: jest.fn(),
  getSelectedTabIndex: jest.fn(),
  setTabHints: jest.fn(),
  getTabHint: jest.fn(),
  getTabbedWindowHandles: jest.fn(),
};

jest.mock('@notecove/mac-tabs', () => mockAddon, { virtual: true });

const getFocusedWindow = jest.fn();
const getAllWindows = jest.fn();
const appOn = jest.fn();
jest.mock('electron', () => ({
  BrowserWindow: {
    getFocusedWindow: () => getFocusedWindow(),
    getAllWindows: () => getAllWindows(),
  },
  app: { on: (...args: unknown[]) => appOn(...args) },
}));

// Imported after the mocks are registered, with the platform pinned to macOS: the module decides
// at load time whether the native addon applies, and these tests cover the macOS path on any host.
import './helpers/pretend-darwin';
import {
  switchToTabPosition,
  isTabSwitchAvailable,
  refreshAllTabHints,
  initTabHints,
} from '../tabs/tab-switcher.js';
import './helpers/restore-platform';

const HANDLE = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);

function makeWindow(opts: { destroyed?: boolean; handle?: Buffer } = {}): unknown {
  return {
    isDestroyed: () => opts.destroyed ?? false,
    getNativeWindowHandle: () => opts.handle ?? HANDLE,
  };
}

describe('tab-switcher', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getFocusedWindow.mockReturnValue(makeWindow());
  });

  it('is available on darwin (addon loaded)', () => {
    expect(isTabSwitchAvailable()).toBe(true);
  });

  it('does nothing when there is no focused window', () => {
    getFocusedWindow.mockReturnValue(null);
    switchToTabPosition(1);
    expect(mockAddon.getTabCount).not.toHaveBeenCalled();
    expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('does nothing when the focused window is destroyed', () => {
    getFocusedWindow.mockReturnValue(makeWindow({ destroyed: true }));
    switchToTabPosition(1);
    expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('does nothing when the window is not tabbed (count 0)', () => {
    mockAddon.getTabCount.mockReturnValue(0);
    switchToTabPosition(1);
    expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('does nothing for a single-tab window (count 1)', () => {
    mockAddon.getTabCount.mockReturnValue(1);
    switchToTabPosition(1);
    expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('selects the (position-1) tab for positions 1..8 in range', () => {
    mockAddon.getTabCount.mockReturnValue(5);
    switchToTabPosition(3);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 2);
  });

  it('selects the first tab for position 1', () => {
    mockAddon.getTabCount.mockReturnValue(5);
    switchToTabPosition(1);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 0);
  });

  it('selects the LAST tab for position 9 regardless of count', () => {
    mockAddon.getTabCount.mockReturnValue(5);
    switchToTabPosition(9);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 4);
  });

  it('position 9 selects the last tab even when there are fewer than 9 tabs', () => {
    mockAddon.getTabCount.mockReturnValue(3);
    switchToTabPosition(9);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 2);
  });

  it('position 9 with more than 9 tabs jumps to the last (not the 9th)', () => {
    mockAddon.getTabCount.mockReturnValue(12);
    switchToTabPosition(9);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 11);
  });

  it('does nothing for an out-of-range position (pos 5, count 3)', () => {
    mockAddon.getTabCount.mockReturnValue(3);
    switchToTabPosition(5);
    expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
  });

  it('selects the last in-range tab for position 8 with exactly 8 tabs', () => {
    mockAddon.getTabCount.mockReturnValue(8);
    switchToTabPosition(8);
    expect(mockAddon.selectTabAtIndex).toHaveBeenCalledWith(HANDLE, 7);
  });
});

describe('tab hints', () => {
  const H1 = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]);
  const H2 = Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]);
  const H3 = Buffer.from([3, 0, 0, 0, 0, 0, 0, 0]);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('sets ⌘N hints from the tab count on every tabbed window', () => {
    getAllWindows.mockReturnValue([
      makeWindow({ handle: H1 }),
      makeWindow({ handle: H2 }),
      makeWindow({ handle: H3 }),
    ]);
    mockAddon.getTabCount.mockReturnValue(3);
    refreshAllTabHints();
    expect(mockAddon.setTabHints).toHaveBeenCalledWith(H1, ['⌘1', '⌘2', '⌘3']);
    expect(mockAddon.setTabHints).toHaveBeenCalledWith(H2, ['⌘1', '⌘2', '⌘3']);
    expect(mockAddon.setTabHints).toHaveBeenCalledWith(H3, ['⌘1', '⌘2', '⌘3']);
  });

  it('clears the hint of a lone tab (count 1)', () => {
    getAllWindows.mockReturnValue([makeWindow({ handle: H1 })]);
    mockAddon.getTabCount.mockReturnValue(1);
    refreshAllTabHints();
    expect(mockAddon.setTabHints).toHaveBeenCalledWith(H1, ['']);
  });

  it('clears hints on untabbed windows (count 0) and skips destroyed ones', () => {
    getAllWindows.mockReturnValue([
      makeWindow({ handle: H1 }),
      makeWindow({ handle: H2, destroyed: true }),
    ]);
    mockAddon.getTabCount.mockReturnValue(0);
    refreshAllTabHints();
    // A window torn out of a group must lose its stale label.
    expect(mockAddon.setTabHints).toHaveBeenCalledTimes(1);
    expect(mockAddon.setTabHints).toHaveBeenCalledWith(H1, []);
  });

  it('registers a browser-window-created listener that wires focus/show/closed', async () => {
    initTabHints();
    expect(appOn).toHaveBeenCalledWith('browser-window-created', expect.any(Function));

    const handlers: Record<string, () => void> = {};
    const win = {
      on: (evt: string, fn: () => void) => {
        handlers[evt] = fn;
      },
    };
    getAllWindows.mockReturnValue([makeWindow({ handle: H1 })]);
    mockAddon.getTabCount.mockReturnValue(2);

    const onCreated = appOn.mock.calls.find((c) => c[0] === 'browser-window-created')?.[1] as (
      e: unknown,
      w: unknown
    ) => void;
    onCreated({}, win);
    expect(Object.keys(handlers).sort()).toEqual(['closed', 'focus', 'show']);

    // Creation refresh is deferred a tick so it runs after addTabbedWindow().
    expect(mockAddon.setTabHints).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(mockAddon.setTabHints).toHaveBeenCalledTimes(1);

    handlers['focus']?.();
    expect(mockAddon.setTabHints).toHaveBeenCalledTimes(2);

    // 'closed' is deferred so the tab group has settled.
    handlers['closed']?.();
    expect(mockAddon.setTabHints).toHaveBeenCalledTimes(2);
    await new Promise((r) => setTimeout(r, 0));
    expect(mockAddon.setTabHints).toHaveBeenCalledTimes(3);
  });
});

describe('tab-switcher when addon is unavailable (non-darwin)', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    jest.resetModules();
  });

  it('reports unavailable and is a no-op without throwing', () => {
    jest.clearAllMocks();
    Object.defineProperty(process, 'platform', { value: 'linux' });
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../tabs/tab-switcher.js');
      expect(mod.isTabSwitchAvailable()).toBe(false);
      expect(() => mod.switchToTabPosition(1)).not.toThrow();
      expect(() => mod.refreshAllTabHints()).not.toThrow();
      mod.initTabHints();
      expect(appOn).not.toHaveBeenCalled();
      expect(mockAddon.setTabHints).not.toHaveBeenCalled();
      expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
    });
  });
});
