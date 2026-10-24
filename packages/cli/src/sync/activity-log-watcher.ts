/**
 * Phase E: the fs.watch primitive behind the file-watch-triggered proactive push (see
 * `ADR/architecture/headless-disconnected-mode.md`, "Component: File-Watch-Triggered
 * Proactive Push"). Deliberately generic — knows nothing about sync-requests, Transports,
 * or which side (`notecove link` vs `notecove sync-agent`) is using it — so both sides
 * share this one implementation (see `remote-link-session.ts`'s `triggerPoll` for the
 * `link` side, `sync-agent.ts`'s `attachProactivePush` for the `sync-agent` side).
 *
 * Plain `fs.watch` rather than chokidar: this package has no existing fs-watch dependency
 * (`packages/desktop` depends on chokidar for its own unrelated needs), and a single
 * directory watch with debouncing doesn't need chokidar's globbing/recursive-watch
 * machinery.
 */

import * as fs from 'node:fs';

export interface ActivityLogWatcherOptions {
  /** Debounce window (ms) collapsing a burst of fs events into a single onChange call. */
  debounceMs?: number;
}

export interface ActivityLogWatcherHandle {
  close(): void;
}

const DEFAULT_DEBOUNCE_MS = 300;

/**
 * Watches `dir` for changes and calls `onChange` (debounced) after each quiet period.
 * If `dir` doesn't exist yet (e.g. a sync-agent started before its SD has any activity
 * log files), this does not throw — it's inert until `close()`'d; the backstop poll
 * covers the window before the directory exists.
 */
export function watchActivityLog(
  dir: string,
  onChange: () => void,
  options?: ActivityLogWatcherOptions
): ActivityLogWatcherHandle {
  const debounceMs = options?.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const schedule = (): void => {
    if (closed) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      if (!closed) onChange();
    }, debounceMs);
  };

  let watcher: fs.FSWatcher | null = null;
  try {
    watcher = fs.watch(dir, { persistent: true }, () => schedule());
  } catch {
    watcher = null;
  }

  return {
    close(): void {
      closed = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      watcher?.close();
    },
  };
}
