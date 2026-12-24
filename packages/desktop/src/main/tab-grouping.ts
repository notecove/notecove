/**
 * Shared helper for grouping a window into a native macOS tab group only
 * after it has actually been shown (gh#90) — every "open as a new tab" call
 * site (menu, IPC handlers, tab-group restore, the OS-level new-tab gesture)
 * should go through this instead of duplicating the platform/show/destroyed
 * checks inline.
 */

import type { BrowserWindow } from 'electron';
import { whenShown } from './window-show-tracking';

/**
 * Waits for `tab` to be shown, then groups it onto `anchor` as a native
 * macOS tab via `addTabbedWindow`. No-ops on non-darwin platforms (native
 * tabs are a macOS-only concept). Safe to call even if either window is
 * destroyed while awaiting, or if `addTabbedWindow` itself throws.
 */
export async function addTabbedWindowWhenShown(
  anchor: BrowserWindow,
  tab: BrowserWindow
): Promise<void> {
  if (process.platform !== 'darwin') return;

  await whenShown(tab);

  if (anchor.isDestroyed() || tab.isDestroyed()) return;

  try {
    anchor.addTabbedWindow(tab);
  } catch (err) {
    console.warn('[tab-grouping] Failed to add tabbed window:', err);
  }
}
