/**
 * Hook for keeping unified search results in sync with task IPC events.
 *
 * The non-search task list (folder/all-notes view) already live-updates via the
 * subscriptions in useTasks.ts. The unified search result list (`searchTasks`) has no
 * equivalent wiring, so a task shown in search results goes stale until the user
 * retypes the query (GH #66). This hook re-runs the active search whenever a task
 * event fires while searching, mirroring the re-search pattern in useNoteEvents.ts.
 */

import { useEffect, useRef } from 'react';

interface UseTaskSearchEventsOptions {
  /** Callback to perform a search */
  performSearch: (query: string) => Promise<void>;
  /** Ref to isSearching state */
  isSearchingRef: React.MutableRefObject<boolean>;
  /** Ref to searchQuery state */
  searchQueryRef: React.MutableRefObject<string>;
}

/**
 * Subscribes to task IPC events and re-runs the active unified search when one fires,
 * so task cards in search results reflect state/priority/title changes made elsewhere.
 * No-ops when not currently searching — the non-search task list is handled separately.
 */
export function useTaskSearchEvents({
  performSearch,
  isSearchingRef,
  searchQueryRef,
}: UseTaskSearchEventsOptions): void {
  const reSearchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const debouncedReSearch = () => {
      if (!isSearchingRef.current) return;
      const query = searchQueryRef.current.trim();
      if (!query) return;

      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
      }
      reSearchTimeoutRef.current = setTimeout(() => {
        void performSearch(query);
      }, 500);
    };

    const unsubscribeCreated = window.electronAPI.task.onCreated(debouncedReSearch);
    const unsubscribeUpdated = window.electronAPI.task.onUpdated(debouncedReSearch);
    const unsubscribeDeleted = window.electronAPI.task.onDeleted(debouncedReSearch);
    const unsubscribePermanentDeleted =
      window.electronAPI.task.onPermanentDeleted(debouncedReSearch);
    const unsubscribeStateChanged = window.electronAPI.task.onStateChanged(debouncedReSearch);
    const unsubscribePriorityChanged = window.electronAPI.task.onPriorityChanged(debouncedReSearch);
    const unsubscribeMoved = window.electronAPI.task.onMoved(debouncedReSearch);
    const unsubscribeMovedToProject = window.electronAPI.task.onMovedToProject(debouncedReSearch);
    const unsubscribeSynced = window.electronAPI.task.onSynced(debouncedReSearch);
    const unsubscribePinned = window.electronAPI.task.onPinned(debouncedReSearch);

    return () => {
      unsubscribeCreated();
      unsubscribeUpdated();
      unsubscribeDeleted();
      unsubscribePermanentDeleted();
      unsubscribeStateChanged();
      unsubscribePriorityChanged();
      unsubscribeMoved();
      unsubscribeMovedToProject();
      unsubscribeSynced();
      unsubscribePinned();

      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
        reSearchTimeoutRef.current = null;
      }
    };
  }, [performSearch, isSearchingRef, searchQueryRef]);
}
