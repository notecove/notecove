/**
 * Selects the best main-type window to target for file-open operations.
 *
 * Priority:
 * 1. The currently focused window (if it's a main-type window)
 * 2. The most recently focused main-type window (tracked via focus events)
 * 3. null — caller should create a new main window
 */

import { BrowserWindow } from 'electron';

/**
 * Returns the best main-type window to target for file-open operations,
 * or null if no suitable window exists (caller should create a new one).
 *
 * @param lastFocusedMainWindow - The most recently focused main-type window (tracked externally)
 * @param isMainWindow - Predicate that returns true if a BrowserWindow is a main-type window
 */
export function getTargetMainWindow(
  lastFocusedMainWindow: BrowserWindow | null,
  isMainWindow: (win: BrowserWindow) => boolean
): BrowserWindow | null {
  // 1. Try the currently focused window
  const focused = BrowserWindow.getFocusedWindow();
  if (focused && !focused.isDestroyed() && isMainWindow(focused)) {
    return focused;
  }

  // 2. Fall back to the last focused main window
  if (lastFocusedMainWindow && !lastFocusedMainWindow.isDestroyed()) {
    return lastFocusedMainWindow;
  }

  // 3. No suitable window — caller should create a new one
  return null;
}
