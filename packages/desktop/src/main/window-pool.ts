/**
 * Window Pool
 *
 * Pre-warms BrowserWindow instances so they're ready to use instantly.
 * When a window is needed, claim one from the pool instead of creating
 * a new one (which requires a new renderer process + React cold start).
 *
 * After claiming, the caller sends `window:configure` IPC to the renderer
 * so it switches from the "pooled idle" state to the correct window type.
 */

import { BrowserWindow } from 'electron';
import type { Database } from '@notecove/shared';
import type { CreateWindowOptions } from './window-manager';
import {
  attachUnsavedCommentCloseGuard,
  shouldAttachUnsavedCommentCloseGuard,
} from './unsaved-comment-close-guard';

/**
 * Whether a window created with these options may be satisfied by a pooled
 * (pre-warmed) window.
 *
 * - Session restore (`savedWindowId`) needs wiring done in createWindowImpl.
 * - `tabbed` windows (minimal windows opened as native macOS tabs) need a
 *   tabbingIdentifier, which is fixed at BrowserWindow creation, so a pooled
 *   window can't join the tab group.
 */
export function canClaimFromPool(options?: CreateWindowOptions): boolean {
  return !options?.savedWindowId && !options?.tabbed;
}

interface WindowPoolOptions {
  /** Number of windows to keep ready (default: 2) */
  poolSize?: number;
  /** Path to the preload script (required for contextBridge to work) */
  preloadPath: string;
  /** Called on each new pool window to load the renderer HTML/URL */
  loadRenderer: (win: BrowserWindow) => void;
}

export class WindowPool {
  private readonly poolSize: number;
  private readonly preloadPath: string;
  private readonly loadRenderer: (win: BrowserWindow) => void;
  private pool: BrowserWindow[] = [];

  constructor(options: WindowPoolOptions) {
    this.poolSize = options.poolSize ?? 2;
    this.preloadPath = options.preloadPath;
    this.loadRenderer = options.loadRenderer;
  }

  /** Number of windows currently in the pool */
  get size(): number {
    return this.pool.length;
  }

  /**
   * Fill the pool up to the target size.
   * Call this once the app is ready (after main windows are created).
   */
  fill(): void {
    const needed = this.poolSize - this.pool.length;
    for (let i = 0; i < needed; i++) {
      this._createPoolWindow();
    }
  }

  /**
   * Claim a pre-warmed window from the pool.
   * Returns null if the pool is empty (caller should create a new window).
   * Replenishment is triggered asynchronously so the pool refills.
   *
   * Attaches the unsaved-comment close guard (gh#89) when the claimed
   * window's options qualify — pool windows are created bare in
   * _createPoolWindow() and otherwise never get this listener, which is why
   * pool-claimed windows and tabs previously got stuck open with no warning
   * when a comment draft was unsaved.
   */
  claim(options?: CreateWindowOptions, database?: Database | null): BrowserWindow | null {
    // Remove any destroyed windows first
    this.pool = this.pool.filter((w) => !w.isDestroyed());

    const win = this.pool.shift() ?? null;
    if (win) {
      if (shouldAttachUnsavedCommentCloseGuard(options)) {
        attachUnsavedCommentCloseGuard(win, database ?? null);
      }
      // Replenish in background so pool stays full
      setTimeout(() => this._createPoolWindow(), 0);
    }
    return win;
  }

  /**
   * Update the native background color on all idle pool windows.
   * Call this when the theme changes so pre-warmed windows don't flash
   * the old color when they are claimed and shown.
   */
  updateBackgroundColor(color: string): void {
    for (const win of this.pool) {
      if (!win.isDestroyed()) {
        win.setBackgroundColor(color);
      }
    }
  }

  /** Close all pool windows (call on app quit) */
  destroy(): void {
    for (const win of this.pool) {
      if (!win.isDestroyed()) {
        win.close();
      }
    }
    this.pool = [];
  }

  private _createPoolWindow(): void {
    const win = new BrowserWindow({
      show: false,
      width: 1200,
      height: 800,
      webPreferences: {
        preload: this.preloadPath,
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    this.loadRenderer(win);

    // Only add to pool once the renderer has fully loaded. This ensures that
    // when a window is claimed and window:configure is sent, React has already
    // mounted and the onWindowConfigure listener is registered. The preload
    // buffer provides an additional safety net for the remaining race between
    // did-finish-load and React's useEffect.
    win.webContents.once('did-finish-load', () => {
      if (!win.isDestroyed()) {
        this.pool.push(win);
      }
    });
  }
}
