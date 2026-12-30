/**
 * Hook for browser-style back/forward navigation history.
 *
 * Maintains an in-memory stack of NavigationEntry items (notes, tasks, and
 * chat channels). Per-window, in-session only (not persisted to appState).
 *
 * Design: The stack data lives in refs for synchronous read/write (so goBack()
 * and goForward() can return results immediately and callers can chain calls in
 * a single act() in tests). A render-tick counter triggers React re-renders so
 * that canGoBack / canGoForward / isEmpty computed values stay current.
 *
 * Behaviour:
 * - push(): adds entry at current position; clears any forward entries.
 *   Deduplicates: if the current entry is identical (same type, id, headingId),
 *   the push is ignored.
 * - goBack() / goForward(): move the current index and return the target entry,
 *   or null if there is nowhere to go.
 * - Max stack size: 100. When exceeded, the oldest entry is dropped.
 */

import { useState, useRef, useCallback } from 'react';

export interface NavigationEntry {
  type: 'note' | 'task' | 'channel';
  id: string;
  headingId?: string | undefined;
}

export interface NavigationHistoryResult {
  /** True when there is a previous entry to navigate to. */
  canGoBack: boolean;
  /** True when there is a next entry to navigate to (after going back). */
  canGoForward: boolean;
  /** True when the stack has no entries at all. Used to safely seed the initial item. */
  isEmpty: boolean;
  /** Add an entry at the current position, clearing any forward entries. */
  push: (entry: NavigationEntry) => void;
  /** Replace the entire stack with a single entry (e.g. when a window is re-configured). */
  reset: (entry: NavigationEntry) => void;
  /** Move back one step. Returns the entry to navigate to, or null if at start. */
  goBack: () => NavigationEntry | null;
  /** Move forward one step. Returns the entry to navigate to, or null if at end. */
  goForward: () => NavigationEntry | null;
}

const MAX_HISTORY_SIZE = 100;

function entriesEqual(a: NavigationEntry, b: NavigationEntry): boolean {
  return a.type === b.type && a.id === b.id && a.headingId === b.headingId;
}

export function useNavigationHistory(): NavigationHistoryResult {
  // Refs hold the actual data so mutations are synchronous and goBack/goForward
  // can return correct values immediately even when called multiple times before
  // a re-render (e.g., multiple calls inside a single act() in tests).
  const stackRef = useRef<NavigationEntry[]>([]);
  const currentIndexRef = useRef(-1);

  // Trigger re-renders so that canGoBack / canGoForward / isEmpty stay current.
  const [, setRenderTick] = useState(0);
  const forceRender = useCallback(() => setRenderTick((n) => n + 1), []);

  const push = useCallback(
    (entry: NavigationEntry) => {
      const current =
        currentIndexRef.current >= 0 ? stackRef.current[currentIndexRef.current] : undefined;

      // Dedup: ignore if identical to current entry
      if (current && entriesEqual(current, entry)) {
        return;
      }

      // Discard forward portion of stack
      stackRef.current = stackRef.current.slice(0, currentIndexRef.current + 1);
      stackRef.current.push(entry);

      // Enforce max size (drop oldest entries)
      if (stackRef.current.length > MAX_HISTORY_SIZE) {
        stackRef.current.splice(0, stackRef.current.length - MAX_HISTORY_SIZE);
      }

      currentIndexRef.current = stackRef.current.length - 1;
      forceRender();
    },
    [forceRender]
  );

  const reset = useCallback(
    (entry: NavigationEntry) => {
      stackRef.current = [entry];
      currentIndexRef.current = 0;
      forceRender();
    },
    [forceRender]
  );

  const goBack = useCallback((): NavigationEntry | null => {
    if (currentIndexRef.current <= 0) return null;
    currentIndexRef.current--;
    const entry = stackRef.current[currentIndexRef.current] ?? null;
    forceRender();
    return entry;
  }, [forceRender]);

  const goForward = useCallback((): NavigationEntry | null => {
    if (currentIndexRef.current >= stackRef.current.length - 1) return null;
    currentIndexRef.current++;
    const entry = stackRef.current[currentIndexRef.current] ?? null;
    forceRender();
    return entry;
  }, [forceRender]);

  const canGoBack = currentIndexRef.current > 0;
  const canGoForward = currentIndexRef.current < stackRef.current.length - 1;
  const isEmpty = stackRef.current.length === 0;

  return { canGoBack, canGoForward, isEmpty, push, reset, goBack, goForward };
}
