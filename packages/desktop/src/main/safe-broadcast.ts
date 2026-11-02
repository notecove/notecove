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
// an eager require crashes with MODULE_NOT_FOUND before any isHeadlessDaemon() guard below ever
// runs. BrowserWindow is instead required lazily, only after the guard.
import { isHeadlessDaemon } from './headless';

/**
 * Send an IPC message to all open renderer windows, skipping destroyed ones.
 * No-ops under the headless daemon, where BrowserWindow is unavailable.
 */
export function safeBroadcast(channel: string, ...args: unknown[]): void {
  if (isHeadlessDaemon()) return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see import comment above
  const { BrowserWindow } = require('electron') as typeof import('electron');
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(channel, ...args);
    }
  }
}
