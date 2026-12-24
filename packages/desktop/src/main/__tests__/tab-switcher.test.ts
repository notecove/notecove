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
  getTabBarVisible: jest.fn(),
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
  refreshAllTabBarVisibility,
  initTabBarVisibility,
} from '../tabs/tab-switcher.js';
import './helpers/restore-platform';

const HANDLE = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);

function makeWindow(
  opts: { destroyed?: boolean; handle?: Buffer; toggleTabBar?: jest.Mock } = {}
): unknown {
  return {
    isDestroyed: () => opts.destroyed ?? false,
    getNativeWindowHandle: () => opts.handle ?? HANDLE,
    toggleTabBar: opts.toggleTabBar ?? jest.fn(),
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

describe('tab bar visibility (gh#91)', () => {
  const H1 = Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]);
  const H2 = Buffer.from([2, 0, 0, 0, 0, 0, 0, 0]);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('forces the bar on for a lone-tab window whose bar is hidden, when enabled', () => {
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(1);
    mockAddon.getTabBarVisible.mockReturnValue(false);
    refreshAllTabBarVisibility(true);
    expect(toggleTabBar).toHaveBeenCalledTimes(1);
  });

  it('also forces the bar on for a brand-new, still-ungrouped window (tab count 0)', () => {
    // getTabCount reports 0 (not 1) for a window that has never joined any
    // native tab group yet — e.g. a freshly created standalone window. That's
    // still a "lone tab" for this feature's purposes, not a multi-tab group.
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(0);
    mockAddon.getTabBarVisible.mockReturnValue(false);
    refreshAllTabBarVisibility(true);
    expect(toggleTabBar).toHaveBeenCalledTimes(1);
  });

  it('does not toggle a lone-tab window whose bar is already visible', () => {
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(1);
    mockAddon.getTabBarVisible.mockReturnValue(true);
    refreshAllTabBarVisibility(true);
    expect(toggleTabBar).not.toHaveBeenCalled();
  });

  it('does not touch a multi-tab window even if its bar reads hidden', () => {
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(3);
    mockAddon.getTabBarVisible.mockReturnValue(false);
    refreshAllTabBarVisibility(true);
    expect(toggleTabBar).not.toHaveBeenCalled();
  });

  it('does nothing when the setting is disabled, even for a hidden lone-tab window', () => {
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(1);
    mockAddon.getTabBarVisible.mockReturnValue(false);
    refreshAllTabBarVisibility(false);
    expect(toggleTabBar).not.toHaveBeenCalled();
  });

  it('skips destroyed windows', () => {
    const toggleTabBar = jest.fn();
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar, destroyed: true })]);
    refreshAllTabBarVisibility(true);
    expect(mockAddon.getTabCount).not.toHaveBeenCalled();
    expect(toggleTabBar).not.toHaveBeenCalled();
  });

  it('sweeps every open window independently', () => {
    const toggle1 = jest.fn();
    const toggle2 = jest.fn();
    getAllWindows.mockReturnValue([
      makeWindow({ handle: H1, toggleTabBar: toggle1 }),
      makeWindow({ handle: H2, toggleTabBar: toggle2 }),
    ]);
    mockAddon.getTabCount.mockImplementation((h: Buffer) => (h === H1 ? 1 : 2));
    mockAddon.getTabBarVisible.mockReturnValue(false);
    refreshAllTabBarVisibility(true);
    expect(toggle1).toHaveBeenCalledTimes(1);
    expect(toggle2).not.toHaveBeenCalled();
  });

  it('is a no-op when the addon is unavailable', () => {
    // Covered structurally by the isTabSwitchAvailable() guard; exercised in
    // the non-darwin describe block below via isolated module load.
    expect(() => refreshAllTabBarVisibility(true)).not.toThrow();
  });

  it('registers a browser-window-created listener wiring focus/show/closed, using the current getEnabled() value', async () => {
    let enabled = false;
    initTabBarVisibility(() => enabled);
    expect(appOn).toHaveBeenCalledWith('browser-window-created', expect.any(Function));

    const handlers: Record<string, () => void> = {};
    const toggleTabBar = jest.fn();
    const win = {
      on: (evt: string, fn: () => void) => {
        handlers[evt] = fn;
      },
    };
    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabCount.mockReturnValue(1);
    mockAddon.getTabBarVisible.mockReturnValue(false);

    const onCreated = appOn.mock.calls.find((c) => c[0] === 'browser-window-created')?.[1] as (
      e: unknown,
      w: unknown
    ) => void;
    onCreated({}, win);
    expect(Object.keys(handlers).sort()).toEqual(['closed', 'focus', 'show']);

    // Creation refresh is deferred a tick, same as initTabHints.
    expect(toggleTabBar).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    // Disabled at creation time: no toggle.
    expect(toggleTabBar).not.toHaveBeenCalled();

    enabled = true;
    handlers['focus']?.();
    // The 'focus' refresh is ALSO deferred a tick (not run synchronously),
    // same as creation/closed: `addTabbedWindowWhenShown` resolves its
    // `whenShown()` await from this same 'show'/'focus' event dispatch, and
    // its `anchor.addTabbedWindow(tab)` call runs as the microtask
    // continuation right after. Forcing the tab bar on synchronously, before
    // that continuation runs, would create tab's own solo tab group right as
    // it's about to be merged into anchor's — breaking the merge. Deferring
    // via setTimeout(0) guarantees this runs after that microtask, once any
    // merge has already happened (and getTabCount would then read >1,
    // correctly skipping the forced toggle).
    expect(toggleTabBar).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    expect(toggleTabBar).toHaveBeenCalledTimes(1);
  });

  it('does not race addTabbedWindow: a window merged into another tab group during the same tick is not force-shown as a solo tab', async () => {
    // Simulates the real sequence: 'show' fires, addTabbedWindowWhenShown's
    // whenShown() resolves and calls anchor.addTabbedWindow(tab) as a
    // microtask continuation (before our deferred refresh's setTimeout(0)
    // macrotask runs). By the time our refresh runs, the window should
    // already read as part of a multi-tab group.
    initTabBarVisibility(() => true);
    const handlers: Record<string, () => void> = {};
    const toggleTabBar = jest.fn();
    const win = {
      on: (evt: string, fn: () => void) => {
        handlers[evt] = fn;
      },
    };
    const onCreated = appOn.mock.calls.find((c) => c[0] === 'browser-window-created')?.[1] as (
      e: unknown,
      w: unknown
    ) => void;
    onCreated({}, win);
    await new Promise((r) => setTimeout(r, 0)); // flush the deferred creation refresh

    getAllWindows.mockReturnValue([makeWindow({ handle: H1, toggleTabBar })]);
    mockAddon.getTabBarVisible.mockReturnValue(false);
    mockAddon.getTabCount.mockReturnValue(0); // not yet merged

    handlers['show']?.();
    // Simulate the merge completing as a microtask, same tick as 'show'.
    await Promise.resolve().then(() => {
      mockAddon.getTabCount.mockReturnValue(2); // merge completed: now in a 2-tab group
    });
    await new Promise((r) => setTimeout(r, 0)); // flush the deferred 'show' refresh

    expect(toggleTabBar).not.toHaveBeenCalled();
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
      expect(() => mod.refreshAllTabBarVisibility(true)).not.toThrow();
      mod.initTabBarVisibility(() => true);
      expect(appOn).not.toHaveBeenCalled();
      expect(mockAddon.setTabHints).not.toHaveBeenCalled();
      expect(mockAddon.selectTabAtIndex).not.toHaveBeenCalled();
      expect(mockAddon.getTabBarVisible).not.toHaveBeenCalled();
    });
  });
});
