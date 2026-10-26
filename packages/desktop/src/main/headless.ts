/**
 * True when running under automated tests (Jest, or Playwright e2e via E2E_HEADLESS=1).
 *
 * Code that would take OS focus or show a window (`win.show()`, `win.focus()`,
 * `app.focus({ steal: true })`) must be skipped when this is true, so test runs don't pull
 * focus away from whatever the developer is doing. Read the environment on every call; tests
 * flip it per case.
 */
export function isHeadlessTestRun(): boolean {
  return process.env['NODE_ENV'] === 'test' || process.env['E2E_HEADLESS'] === '1';
}

/**
 * True when running as the headless daemon (GH #33): the Electron binary reused as plain
 * Node via `ELECTRON_RUN_AS_NODE=1`. In that mode `require('electron')` resolves to a path
 * string instead of the real API, so `app`/`dialog`/`BrowserWindow` are all unavailable —
 * any code that would open a window, show a dialog, or steal OS focus must check this and
 * no-op instead of touching those bindings, which would throw.
 */
export function isHeadlessDaemon(): boolean {
  return process.env['ELECTRON_RUN_AS_NODE'] === '1';
}

interface Showable {
  isDestroyed(): boolean;
  show(): void;
}

interface Focusable {
  isDestroyed(): boolean;
  focus(): void;
}

/** Show each live window, except during headless test runs (they stay hidden, GH #56). */
export function showWindowsUnlessHeadless(windows: readonly Showable[]): void {
  if (isHeadlessTestRun()) return;
  for (const win of windows) {
    if (!win.isDestroyed()) win.show();
  }
}

/** Focus a live window, except during headless test runs (GH #56). */
export function focusWindowUnlessHeadless(win: Focusable): void {
  if (isHeadlessTestRun() || win.isDestroyed()) return;
  win.focus();
}
