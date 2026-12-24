/**
 * Safe Broadcast Utility
 *
 * Broadcasts IPC messages to all Electron renderer windows, safely skipping
 * any windows that are being destroyed. This prevents "webContents.send on
 * destroyed window" errors during async operations.
 *
 * Use this instead of direct BrowserWindow.getAllWindows().forEach() patterns.
 */

// No top-level `import ... from 'electron'`: that would be a static require in the compiled
// CJS output, evaluated eagerly when this module loads. The packaged headless daemon build has
// no node_modules/electron (it's a devDependency, absent from that build's files allowlist), so
// an eager require crashes with MODULE_NOT_FOUND before getBrowserWindowClass()'s internal guard
// ever runs. BrowserWindow is instead required lazily, only after that guard.
import { getBrowserWindowClass } from './headless';

/**
 * Send an IPC message to all open renderer windows, skipping destroyed ones.
 * No-ops under the headless daemon, where BrowserWindow is unavailable.
 *
 * Since GH #72, several channels (see MENU_CHANNELS in @notecove/shared) are
 * window-scoped commands relying on every renderer to self-filter with
 * document.hasFocus() — broadcasting to N windows instead of one focused
 * window means one throwing renderer must not block delivery to the rest.
 */
export function safeBroadcast(channel: string, ...args: unknown[]): void {
  const BrowserWindow = getBrowserWindowClass();
  if (!BrowserWindow) return;
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      try {
        window.webContents.send(channel, ...args);
      } catch (error) {
        console.error(`[safeBroadcast] Failed to send "${channel}" to a window:`, error);
      }
    }
  }
}
