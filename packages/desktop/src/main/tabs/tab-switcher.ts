import { BrowserWindow } from 'electron';
import type { MacTabsAddon } from '@notecove/mac-tabs/src/index.js';

/**
 * Switches macOS native window tabs by absolute position (Cmd+1…Cmd+9).
 *
 * NoteCove uses native macOS tabs (each tab is a separate BrowserWindow grouped
 * by `tabbingIdentifier`). Electron only exposes relative tab controls, so
 * absolute "go to tab N" is delegated to the `@notecove/mac-tabs` native addon,
 * which reads `NSWindow.tabbedWindows`. All of the position semantics live here
 * in JS so they are unit-testable; the addon stays a thin AppKit shim.
 */

/**
 * Loads the native mac-tabs addon lazily. Returns null when not on macOS or when
 * the native module failed to build (degrades gracefully — shortcuts no-op).
 */
function loadNativeAddon(): MacTabsAddon | null {
  if (process.platform !== 'darwin') return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const addon = require('@notecove/mac-tabs') as MacTabsAddon;
    return addon;
  } catch {
    console.warn('[TabSwitcher] Native mac-tabs addon not available. Tab shortcuts disabled.');
    return null;
  }
}

const nativeAddon = loadNativeAddon();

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
