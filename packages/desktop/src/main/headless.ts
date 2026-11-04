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
 * True when running as the headless daemon (GH #33), via either of its two launch paths:
 * the Electron binary reused as plain Node (`ELECTRON_RUN_AS_NODE=1` — `require('electron')`
 * then resolves to a path string instead of the real API), or the standalone Node SEA binary
 * (`node:sea`'s `isSea()` — no Electron involved at all, so that env var is never set). In
 * either case `app`/`dialog`/`BrowserWindow` are all unavailable — any code that would open a
 * window, show a dialog, or steal OS focus must check this and no-op instead of touching those
 * bindings, which would throw.
 */
export function isHeadlessDaemon(): boolean {
  if (process.env['ELECTRON_RUN_AS_NODE'] === '1') return true;
  // A lazy require, not a static import: esbuild's SEA bundling externalizes node:sea by
  // pattern, and a top-level `import ... from 'node:sea'` would get bundled eagerly instead.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const sea = require('node:sea') as { isSea(): boolean };
  return sea.isSea();
}

/**
 * `BrowserWindow`, or `null` under the headless daemon where Electron's window API is
 * unavailable. Callers that only want to log/iterate windows when a renderer could exist
 * (desktop app) should use this instead of their own `isHeadlessDaemon()` + lazy
 * `require('electron')` pair — see safe-broadcast.ts for why that require must stay lazy.
 */
export function getBrowserWindowClass(): typeof import('electron').BrowserWindow | null {
  if (isHeadlessDaemon()) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- see doc comment above
  const { BrowserWindow } = require('electron') as typeof import('electron');
  return BrowserWindow;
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
