/**
 * Window list (GH #41)
 *
 * Source of truth for "which windows can the user switch to": used by the Window menu and
 * the Switch Window dialog. Windows are tagged with a kind when they are created; utility
 * windows (About, sync status, print preview, ...) are not listed.
 */

import type { BrowserWindow } from 'electron';
import type { CreateWindowOptions } from './window-manager';
import { isHeadlessTestRun } from './headless';

export type WindowKind = 'main' | 'note' | 'project' | 'attachments';

export interface WindowListEntry {
  /** BrowserWindow id */
  id: number;
  title: string;
  kind: WindowKind;
  focused: boolean;
}

const kinds = new WeakMap<BrowserWindow, WindowKind>();

/** Options flags that mark a window as a utility window (never listed). */
const UTILITY_FLAGS = [
  'syncStatus',
  'nearbySync',
  'noteInfo',
  'storageInspector',
  'sdPicker',
  'about',
  'printPreview',
  'presentation',
  'speakerNotes',
] as const;

/** Which kind of window `options` creates, or null for utility windows. */
export function classifyWindow(options: CreateWindowOptions | undefined): WindowKind | null {
  if (options && UTILITY_FLAGS.some((flag) => options[flag])) return null;
  if (options?.attachmentsBrowser) return 'attachments';
  if (options?.projectWindow) return 'project';
  if (options?.minimal) return 'note';
  return 'main';
}

/** Record what kind of window this is. Utility windows are left untagged. */
export function registerWindow(win: BrowserWindow, options: CreateWindowOptions | undefined): void {
  const kind = classifyWindow(options);
  if (kind) kinds.set(win, kind);
}

let profileName: string | null = null;

/** Titles end with " - {profile}" when a profile is selected; that suffix is not listed. */
export function setProfileNameForTitles(name: string | null): void {
  profileName = name;
}

/** Window titles are decorated for the title bar; the list shows just the name. */
function displayTitle(raw: string): string {
  let withoutDev = raw.replace(/^\[DEV\]\s*/, '');
  const suffix = profileName ? ` - ${profileName}` : null;
  if (suffix && withoutDev.endsWith(suffix)) {
    withoutDev = withoutDev.slice(0, -suffix.length);
  }
  // The bare app title means the renderer has not named the window yet. A note that is
  // literally called "NoteCove" arrives as "NoteCove - NoteCove" and keeps its name.
  if (withoutDev.trim() === '' || withoutDev.trim() === 'NoteCove') return 'Untitled';
  const title = withoutDev
    .replace(/^NoteCove\s+-\s+/, '')
    .replace(/\s+-\s+NoteCove$/, '')
    .trim();
  return title === '' ? 'Untitled' : title;
}

/** Live, listed windows in creation order. Windows sharing a title are numbered. */
export function listWindows(windows: BrowserWindow[], focusedId?: number): WindowListEntry[] {
  const entries: WindowListEntry[] = [];
  const seen = new Map<string, number>();
  for (const win of windows) {
    if (win.isDestroyed()) continue;
    const kind = kinds.get(win);
    if (!kind) continue;
    const base = displayTitle(win.getTitle());
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    entries.push({
      id: win.id,
      title: n === 1 ? base : `${base} (${n})`,
      kind,
      focused: win.id === focusedId,
    });
  }
  return entries;
}

let lastFocusedListed: BrowserWindow | null = null;

/** Remember the most recently focused listed window (target for the switcher shortcut). */
export function noteWindowFocused(win: BrowserWindow): void {
  if (kinds.has(win)) lastFocusedListed = win;
}

/**
 * Window that should show the switcher: the focused window if it can host it, else the
 * last focused listed window, else any listed window.
 */
export function getSwitcherTarget(
  windows: BrowserWindow[],
  focused: BrowserWindow | null
): BrowserWindow | null {
  const usable = (w: BrowserWindow | null | undefined): w is BrowserWindow =>
    !!w && !w.isDestroyed() && kinds.has(w);
  if (usable(focused)) return focused;
  const last = lastFocusedListed;
  if (usable(last) && windows.includes(last)) return last;
  return windows.find((w) => usable(w)) ?? null;
}

let lastRaisedWindowId: number | undefined;

/** Test-only: id of the window most recently raised (read by e2e through a global). */
export function getLastRaisedWindowIdForTest(): number | undefined {
  return lastRaisedWindowId;
}

/** Bring a window to the front, un-minimizing it first. For native macOS tabs this selects the tab. */
export function raiseWindow(win: BrowserWindow): boolean {
  if (win.isDestroyed()) return false;
  // Recorded either way so e2e can assert a raise was requested; the real raise (including
  // un-minimizing) would steal OS focus
  if (!isHeadlessTestRun()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  lastRaisedWindowId = win.id;
  if (process.env['NODE_ENV'] === 'test') {
    (globalThis as { __notecoveLastRaisedWindowId?: number }).__notecoveLastRaisedWindowId = win.id;
  }
  return true;
}

/** Raise the listed window with this id. Ids that are not in the list are refused. */
export function raiseWindowById(windows: BrowserWindow[], id: number): boolean {
  const target = listWindows(windows).find((entry) => entry.id === id);
  if (!target) return false;
  const win = windows.find((w) => !w.isDestroyed() && w.id === id);
  return win ? raiseWindow(win) : false;
}

/**
 * Debounced "rebuild the application menu when the window list changed". Window events
 * (focus, title changes, close) can arrive in bursts; the menu is only rebuilt when the
 * visible list or the focused window actually differs from the last rebuild.
 */
export function createMenuRefresher(
  getWindows: () => BrowserWindow[],
  getFocusedId: () => number | undefined,
  rebuild: () => void,
  delayMs = 150
): { schedule: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastSignature: string | null = null;

  const run = (): void => {
    timer = null;
    const signature = JSON.stringify(listWindows(getWindows(), getFocusedId()));
    if (signature === lastSignature) return;
    lastSignature = signature;
    rebuild();
  };

  return {
    schedule: () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(run, delayMs);
    },
  };
}
