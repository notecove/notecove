import { app, BrowserWindow } from 'electron';
import { computeTabHints } from './tab-hints.js';
import { getMacTabsAddon } from '../mac-tabs-loader';

/**
 * Switches macOS native window tabs by absolute position (Cmd+1…Cmd+9).
 *
 * NoteCove uses native macOS tabs (each tab is a separate BrowserWindow grouped
 * by `tabbingIdentifier`). Electron only exposes relative tab controls, so
 * absolute "go to tab N" is delegated to the `@notecove/mac-tabs` native addon,
 * which reads `NSWindow.tabbedWindows`. All of the position semantics live here
 * in JS so they are unit-testable; the addon stays a thin AppKit shim.
 */

const nativeAddon = getMacTabsAddon();

// Test-only seam. The tab-switching e2e runs in a non-frontmost Electron app
// where BrowserWindow.getFocusedWindow() is null and `require` is unavailable in
// app.evaluate(), so the menu path cannot be exercised there. Expose the loaded
// addon under NODE_ENV=test so the e2e can drive a real macOS tab group directly
// and verify native tab selection. No effect in production.
if (process.env['NODE_ENV'] === 'test' && nativeAddon !== null) {
  (globalThis as Record<string, unknown>)['__notecoveMacTabs'] = nativeAddon;
}

/** Whether absolute tab switching is supported in this environment. */
export function isTabSwitchAvailable(): boolean {
  return nativeAddon !== null;
}

/**
 * Switch the focused window to the tab at the given 1-based position.
 *
 * Positions 1–8 map to tabs 1–8; position 9 maps to the **last** tab regardless
 * of count (Safari/Chrome convention). No-ops when: the addon is unavailable,
 * there is no focused (or a destroyed) window, the window has 0 or 1 tabs, or
 * the requested position is out of range.
 */
export function switchToTabPosition(position: number): void {
  if (nativeAddon === null) return;

  const win = BrowserWindow.getFocusedWindow();
  if (!win || win.isDestroyed()) return;

  const handle = win.getNativeWindowHandle();
  const count = nativeAddon.getTabCount(handle);
  if (count <= 1) return;

  const idx = position === 9 ? count - 1 : position - 1;
  if (idx < 0 || idx >= count) return;

  nativeAddon.selectTabAtIndex(handle, idx);
}

/**
 * Refresh the Cmd+N hotkey hint on every tab, for every tab group.
 *
 * Refreshes all windows rather than just the focused one: dragging a tab out of
 * a group leaves the source group's remaining tabs mislabelled, and only the
 * dragged window gets focus. The addon labels the whole group per call, so this
 * is a cheap, idempotent sweep. No-ops when the addon is unavailable.
 */
export function refreshAllTabHints(): void {
  if (nativeAddon === null) return;

  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    const handle = win.getNativeWindowHandle();
    const count = nativeAddon.getTabCount(handle);
    // count 0 (not in a group, e.g. just torn out) yields [], which makes the
    // addon clear the window's own stale label.
    nativeAddon.setTabHints(handle, computeTabHints(count));
  }
}

/**
 * Keep tab hints current as windows come and go. Call once, before the first
 * window is created, so every window is seen.
 *
 * `browser-window-created` fires before the window is added to its tab group
 * (callers do `createWindow()` then `addTabbedWindow()`), so the refresh on
 * creation and on close is deferred a tick. Dragging a tab selects it, which
 * emits `focus`, so focus covers reordering and tearing a tab out.
 */
export function initTabHints(): void {
  if (nativeAddon === null) return;

  app.on('browser-window-created', (_event, win) => {
    setTimeout(refreshAllTabHints, 0);
    win.on('focus', refreshAllTabHints);
    win.on('show', refreshAllTabHints);
    win.on('closed', () => setTimeout(refreshAllTabHints, 0));
  });
}

/**
 * Force the native tab bar visible on every lone-tab window, when `enabled`.
 *
 * `NSWindowTabGroup.tabBarVisible` is readonly in AppKit (no native setter),
 * so the only way to show it is Electron's `BrowserWindow.toggleTabBar()` —
 * called only when the bar reads hidden, since calling it while already
 * visible would hide it instead.
 *
 * Native limitation (confirmed empirically, gh#91): `toggleTabBar()` only has
 * an effect on a window that has, at some point, actually joined a real
 * NSWindowTabGroup (e.g. via `addTabbedWindow`, including one it was later
 * dragged out of solo). Per Apple's docs, "If a window doesn't have a tab
 * bar, calling this method has no effect" — it cannot conjure tab-group
 * infrastructure into existence for a window that has never been grouped.
 * `getTabCount` reports 0 for such a window (`win.tabbedWindows` is nil), and
 * calling `toggleTabBar()` on it is a silent, permanent no-op — repeating the
 * call on every refresh has no more effect than calling it once. So this
 * function only succeeds for windows with a prior real grouping history; a
 * brand-new standalone window's tab bar cannot be forced on by any public
 * API, and this is a platform limitation, not a bug here.
 *
 * "Lone tab" means tab count 0 or 1: both are attempted (0 will just no-op
 * per the above unless/until the window is grouped at least once). Only an
 * actual multi-tab group (count > 1) is skipped, since AppKit already shows
 * its bar on its own. When `enabled` is false, this is a no-op in all cases —
 * it never forces the bar hidden.
 */
export function refreshAllTabBarVisibility(enabled: boolean): void {
  if (nativeAddon === null || !enabled) return;

  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    const handle = win.getNativeWindowHandle();
    if (nativeAddon.getTabCount(handle) > 1) continue;
    if (!nativeAddon.getTabBarVisible(handle)) {
      win.toggleTabBar();
    }
  }
}

/**
 * Keep tab bar visibility current as windows come and go, mirroring
 * `initTabHints()`'s event hooks. `getEnabled` is read fresh on every event
 * so a toggle of the "Always Show Tab Bar" setting takes effect immediately
 * without re-registering listeners.
 *
 * Every trigger is deferred a tick (unlike `initTabHints()`, which refreshes
 * synchronously on 'focus'/'show'): `addTabbedWindowWhenShown()` resolves its
 * `whenShown()` await from this same 'show' event dispatch, and its
 * `anchor.addTabbedWindow(tab)` call runs as the microtask continuation right
 * after — before any `setTimeout` macrotask. Toggling the tab bar on
 * synchronously here, while a window is mid-merge into another window's tab
 * group, would give it its own solo tab group right as `addTabbedWindow` is
 * about to fold it into the anchor's, breaking the merge. Deferring via
 * `setTimeout(0)` guarantees this runs after that microtask, once any merge
 * has already completed (so `getTabCount` would then read >1 and correctly
 * skip it).
 */
export function initTabBarVisibility(getEnabled: () => boolean): void {
  if (nativeAddon === null) return;

  const refresh = (): void => refreshAllTabBarVisibility(getEnabled());
  const deferredRefresh = (): void => {
    setTimeout(refresh, 0);
  };

  app.on('browser-window-created', (_event, win) => {
    deferredRefresh();
    win.on('focus', deferredRefresh);
    win.on('show', deferredRefresh);
    win.on('closed', deferredRefresh);
  });
}
