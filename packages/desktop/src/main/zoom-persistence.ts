/**
 * Persist the page zoom level across launches (WCAG 1.4.4 Resize Text).
 *
 * Electron keeps zoom only in memory, so a user who works at 200% would otherwise re-zoom every
 * window on every launch. The store is injected once the database is ready; windows created
 * before that simply keep the default zoom.
 */

import type { BrowserWindow } from 'electron';

export interface ZoomStore {
  get(): Promise<number | null>;
  set(factor: number): Promise<void>;
}

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 5;

let store: ZoomStore | null = null;
const liveWindows = new Set<BrowserWindow>();

export function setZoomStore(next: ZoomStore | null): void {
  store = next;
}

export function clampZoomFactor(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function attachZoomPersistence(win: BrowserWindow): void {
  liveWindows.add(win);
  win.on('closed', () => {
    liveWindows.delete(win);
  });

  win.webContents.on('did-finish-load', () => {
    const current = store;
    if (!current) return;
    void current
      .get()
      .then((saved) => {
        if (saved === null || win.isDestroyed()) return;
        win.webContents.setZoomFactor(clampZoomFactor(saved));
      })
      .catch((error: unknown) => {
        console.error('[Zoom] Failed to restore zoom level:', error);
      });
  });

  win.on('close', () => {
    const current = store;
    if (!current || win.isDestroyed()) return;
    void current.set(clampZoomFactor(win.webContents.getZoomFactor())).catch((error: unknown) => {
      console.error('[Zoom] Failed to save zoom level:', error);
    });
  });
}

/**
 * Save the zoom of a still-open window. The per-window 'close' save can lose the race with the
 * database closing during quit, so the quit path awaits this first.
 */
export async function flushZoom(): Promise<void> {
  const current = store;
  if (!current) return;
  const win = [...liveWindows].reverse().find((w) => !w.isDestroyed());
  if (!win) return;
  try {
    await current.set(clampZoomFactor(win.webContents.getZoomFactor()));
  } catch (error) {
    console.error('[Zoom] Failed to save zoom level:', error);
  }
}
