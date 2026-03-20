/**
 * Splash Window
 *
 * Frameless BrowserWindow that displays startup progress.
 * Created immediately but only shown after 500ms if startup
 * hasn't completed yet. Receives stage updates via webContents.send().
 */

import { BrowserWindow, screen } from 'electron';
import type { StartupState } from './startup-stage-tracker';

// On macOS, delay showing splash to avoid flicker if startup is fast
// On Linux/Windows, show immediately since there may be rendering delays
const SHOW_THRESHOLD_MS = process.platform === 'darwin' ? 500 : 100;

export interface SplashWindowOptions {
  testMode?: boolean;
  preloadPath?: string;
}

export class SplashWindow {
  private window: BrowserWindow | null = null;
  private closed = false;
  private showTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly htmlPath: string;
  private readonly preloadPath: string | undefined;
  private readonly testMode: boolean;

  constructor(htmlPath: string, options?: SplashWindowOptions) {
    this.htmlPath = htmlPath;
    this.preloadPath = options?.preloadPath;
    this.testMode = options?.testMode ?? false;
  }

  /**
   * Create the splash window (hidden). It will be shown after the threshold.
   */
  create(): void {
    console.log(`[Splash] create() called, testMode=${this.testMode}, window exists=${!!this.window}`);
    if (this.window || this.testMode) return;

    const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
    const width = Math.max(360, Math.min(480, Math.round(screenWidth / 3)));
    const height = Math.max(240, Math.min(360, Math.round(screenHeight / 3)));

    this.window = new BrowserWindow({
      width,
      height,
      frame: false,
      resizable: false,
      show: false,
      transparent: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      backgroundColor: '#0a2647',
      ...(this.preloadPath
        ? {
            webPreferences: {
              preload: this.preloadPath,
              contextIsolation: true,
              nodeIntegration: false,
            },
          }
        : {}),
    });

    // Load the splash HTML
    void this.loadContent();

    // On Linux, use a higher z-level to ensure splash stays on top
    // The default alwaysOnTop: true may not be enough on some window managers
    if (process.platform === 'linux') {
      this.window.setAlwaysOnTop(true, 'pop-up-menu');
    }

    // Show after threshold if not yet closed
    this.showTimer = setTimeout(() => {
      console.log(`[Splash] Show timer fired, closed=${this.closed}, window=${!!this.window}, destroyed=${this.window?.isDestroyed()}`);
      if (!this.closed && this.window && !this.window.isDestroyed()) {
        console.log('[Splash] Showing splash window');
        this.window.show();
        // Re-assert alwaysOnTop on Linux after showing (some WMs reset it)
        if (process.platform === 'linux') {
          this.window.setAlwaysOnTop(true, 'pop-up-menu');
        }
      }
    }, SHOW_THRESHOLD_MS);
    console.log('[Splash] Window created, show timer set');
  }

  /**
   * Send stage update to the splash window.
   */
  updateStages(state: StartupState): void {
    if (this.closed || !this.window || this.window.isDestroyed()) return;
    this.window.webContents.send('splash:update', state);
  }

  /**
   * Close the splash window. Cancels the show timer if pending.
   */
  close(): void {
    console.log(`[Splash] close() called, already closed=${this.closed}`);
    if (this.closed) return;
    this.closed = true;

    if (this.showTimer) {
      clearTimeout(this.showTimer);
      this.showTimer = null;
    }

    if (this.window && !this.window.isDestroyed()) {
      this.window.close();
    }
    this.window = null;
  }

  private async loadContent(): Promise<void> {
    if (!this.window) return;

    // In dev mode with ELECTRON_RENDERER_URL, load from dev server
    const isDev = !!process.env['ELECTRON_RENDERER_URL'];
    console.log(`[Splash] Loading content, isDev=${isDev}, htmlPath=${this.htmlPath}`);
    try {
      if (isDev) {
        await this.window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/splash/index.html`);
      } else {
        await this.window.loadFile(this.htmlPath);
      }
      console.log('[Splash] Content loaded successfully');
    } catch (error) {
      console.error('[Splash] Failed to load content:', error);
    }
  }
}
