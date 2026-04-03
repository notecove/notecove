/**
 * Hook for tracking recently-opened notes and tasks.
 *
 * Persists the list to appState so it survives app restart.
 * Used by the QuickSearchDialog to show recently opened items in the empty state.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { AppStateKey } from '@notecove/shared';
import { addToRecentlyOpened, parseRecentlyOpened, type RecentItem } from '../utils/recentlyOpened';

export interface UseRecentlyOpenedResult {
  recentItems: RecentItem[];
  addRecentItem: (id: string, type: 'note' | 'task') => void;
}

export function useRecentlyOpened(): UseRecentlyOpenedResult {
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const loadedRef = useRef(false);

  // Load from appState on mount
  useEffect(() => {
    void (async () => {
      try {
        const saved = await window.electronAPI.appState.get(AppStateKey.RecentlyOpened);
        const items = parseRecentlyOpened(saved);
        setRecentItems(items);
      } catch (error) {
        console.error('[useRecentlyOpened] Failed to load:', error);
      } finally {
        loadedRef.current = true;
      }
    })();
  }, []);

  // Save to appState when list changes (after initial load)
  useEffect(() => {
    if (!loadedRef.current) return;
    void window.electronAPI.appState
      .set(AppStateKey.RecentlyOpened, JSON.stringify(recentItems))
      .catch((error: unknown) => {
        console.error('[useRecentlyOpened] Failed to save:', error);
      });
  }, [recentItems]);

  const addRecentItem = useCallback((id: string, type: 'note' | 'task') => {
    setRecentItems((prev) => addToRecentlyOpened(prev, { id, type }));
  }, []);

  return { recentItems, addRecentItem };
}
