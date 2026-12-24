/**
 * Window Show Tracking
 *
 * Lets a caller `await whenShown(win)` to find out when a BrowserWindow has
 * actually become visible, instead of grouping it into a native macOS tab
 * group (`addTabbedWindow`) before it's ever been shown — which causes
 * AppKit to zoom/maximize the whole tab group (gh#90).
 *
 * Two ways to register a window:
 * - `trackShow(win)` — the window has no single external show() call-site to
 *   tie a signal to (e.g. window-manager.ts's `ready-to-show` path); rely
 *   purely on the window's own `show`/`closed` events (plus the safety
 *   timeout).
 * - `trackShowAfter(win, showSignal)` — the caller has an explicit promise
 *   that resolves exactly when its own show() call-site runs (e.g. the
 *   pooled-window IPC-ack/timer path in index.ts).
 *
 * Electron's own `show` event is always listened for too, so the tracked
 * promise resolves whenever `win.show()` actually runs, regardless of which
 * code called it — not just the path `showSignal` was wired to.
 */

import type { BrowserWindow } from 'electron';

/** Last-resort fallback so a bug in the tracking wiring can never hang a caller forever. */
export const SHOWN_SAFETY_TIMEOUT_MS = 5000;

const shownPromises = new WeakMap<BrowserWindow, Promise<void>>();

function track(win: BrowserWindow, showSignal: Promise<void>): void {
  const promise = new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };

    const timer = setTimeout(finish, SHOWN_SAFETY_TIMEOUT_MS);
    win.once('closed', finish);
    win.once('show', finish);
    void showSignal.then(finish);
  });

  shownPromises.set(win, promise);
}

/**
 * Register `win` with no external show signal — it resolves only via the
 * window's own `show`/`closed` events or the safety timeout. Use this when
 * there's no single call-site that triggers the real show() (e.g. the OS
 * itself may show the window).
 */
export function trackShow(win: BrowserWindow): void {
  track(win, new Promise<void>(() => {}));
}

/**
 * Register `win` with an explicit external show signal: `showSignal` should
 * resolve once the caller's own show() call-site runs. The resulting promise
 * also resolves if `win` is destroyed/closed before ever being shown, emits
 * its own `show` event via some other path, or after a bounded safety
 * timeout — so `whenShown()` can never hang indefinitely even if `showSignal`
 * never settles.
 */
export function trackShowAfter(win: BrowserWindow, showSignal: Promise<void>): void {
  track(win, showSignal);
}

/**
 * Resolves once `win` has been shown. If `win` was never registered via
 * `trackShow`/`trackShowAfter`, warns (a caller awaiting an untracked window
 * is almost always a wiring bug) and resolves immediately rather than hanging.
 */
export function whenShown(win: BrowserWindow): Promise<void> {
  const promise = shownPromises.get(win);
  if (!promise) {
    console.warn('[window-show-tracking] whenShown() called on an untracked window');
    return Promise.resolve();
  }
  return promise;
}
