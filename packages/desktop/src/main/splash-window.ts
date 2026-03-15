/**
 * Splash Window
 *
 * Frameless BrowserWindow that displays startup progress.
 * Created immediately but only shown after 500ms if startup
 * hasn't completed yet. Receives stage updates via webContents.send().
 */

import { BrowserWindow, screen } from 'electron';
import type { StartupState } from './startup-stage-tracker';

const SHOW_THRESHOLD_MS = 500;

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

    // Show after threshold if not yet closed
    this.showTimer = setTimeout(() => {
      if (!this.closed && this.window && !this.window.isDestroyed()) {
        this.window.show();
      }
    }, SHOW_THRESHOLD_MS);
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
    if (isDev) {
      await this.window.loadURL(`${process.env['ELECTRON_RENDERER_URL']}/splash/index.html`);
    } else {
      await this.window.loadFile(this.htmlPath);
    }
  }
}
