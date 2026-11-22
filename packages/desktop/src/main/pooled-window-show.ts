/**
 * Show-wiring for a window reused from the window pool (claimPoolWindow in
 * index.ts). Pulled into its own module — rather than left inline in
 * index.ts — because index.ts runs Electron app bootstrap side effects on
 * import and can never be required from Jest, which otherwise left this
 * logic with zero test coverage.
 *
 * A pooled window is already-created and hidden; it's shown once the
 * renderer acknowledges the `window:configure` IPC message it was just sent
 * (or after a bounded fallback timer, in case the renderer never acks).
 */

import type { BrowserWindow } from 'electron';
import { ipcMain } from 'electron';
import { trackShowAfter } from './window-show-tracking';

const CONFIGURE_ACK_FALLBACK_MS = 500;

/**
 * Wires `win`'s show() to fire once the renderer acks `window:configure` (or
 * after a fallback timeout), and registers that signal with
 * window-show-tracking via `trackShowAfter`. In headless test runs, the
 * window is never shown and the signal resolves immediately.
 */
export function wirePooledWindowShow(win: BrowserWindow, isHeadless: boolean): void {
  let resolveShown: () => void = () => {};
  trackShowAfter(
    win,
    new Promise<void>((resolve) => {
      resolveShown = resolve;
    })
  );

  if (isHeadless) {
    resolveShown();
    return;
  }

  const showWindow = (): void => {
    // focus-ok: only reachable via ackHandler/fallbackTimer below, which are
    // wired only in this (non-headless) branch — see the isHeadless early
    // return above.
    if (!win.isDestroyed()) win.show();
    resolveShown();
  };

  const fallbackTimer: ReturnType<typeof setTimeout> = setTimeout(() => {
    ipcMain.removeListener('window:configure-ack', ackHandler);
    showWindow();
  }, CONFIGURE_ACK_FALLBACK_MS);
  const ackHandler = (event: Electron.IpcMainEvent): void => {
    if (event.sender === win.webContents) {
      clearTimeout(fallbackTimer);
      ipcMain.removeListener('window:configure-ack', ackHandler);
      showWindow();
    }
  };
  ipcMain.on('window:configure-ack', ackHandler);
}
