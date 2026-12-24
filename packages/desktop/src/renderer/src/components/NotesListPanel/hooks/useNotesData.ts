/**
 * Hook for managing note data loading, searching, and fetching.
 * Handles unified search (notes and tasks) and folder-based note fetching.
 *
 * Note: This hook does NOT own the notes state - that's managed by the component
 * to allow proper integration with useNotesListFiltering which needs notes for filtering.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '../NotesListPanelUtils';
import { isSmartFolder } from '../NotesListPanelUtils';
import type { TaskCache } from '../../../types/electron';
import { formatTaskSlug } from '@notecove/shared';

interface UseNotesDataOptions {
  /** Active storage directory ID */
  activeSdId: string | undefined;
  /** Selected folder ID */
  selectedFolderId: string | null;
  /** Tag filters to apply */
  tagFilters: Record<string, 'include' | 'exclude'>;
  /** Notes state setter (from component) */
  setNotes: React.Dispatch<React.SetStateAction<Note[]>>;
  /** Ref to search query state */
  searchQueryRef: React.MutableRefObject<string>;
  /** Ref to search timeout */
  searchTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>;
  /** Search query state setter */
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  /** Search state setter */
  setIsSearching: React.Dispatch<React.SetStateAction<boolean>>;
  /** Search tasks setter */
  setSearchTasks: React.Dispatch<React.SetStateAction<TaskCache[]>>;
  /** Save search query callback */
  saveSearchQuery: (query: string) => Promise<void>;
  /** Search input ref */
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  /** Refresh storage directories callback */
  refreshStorageDirectories: () => Promise<void>;
}

export function useNotesData({
  activeSdId,
  selectedFolderId,
  tagFilters,
  setNotes,
  searchQueryRef,
  searchTimeoutRef,
  setSearchQuery,
  setIsSearching,
  setSearchTasks,
  saveSearchQuery,
  searchInputRef,
  refreshStorageDirectories,
}: UseNotesDataOptions) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Track previous SD ID to detect actual SD changes (not initial load)
  const previousSdIdRef = useRef<string | undefined>(undefined);

  // Build tag filter for IPC from the tagFilters Record
  const buildTagFilter = useCallback(
    (
      filters: Record<string, 'include' | 'exclude'>
    ): { includeTagIds?: string[]; excludeTagIds?: string[] } | undefined => {
      if (Object.keys(filters).length === 0) return undefined;

      const includeTagIds: string[] = [];
      const excludeTagIds: string[] = [];

      for (const [tagId, filterType] of Object.entries(filters)) {
        if (filterType === 'include') {
          includeTagIds.push(tagId);
        } else {
          excludeTagIds.push(tagId);
        }
      }

      return {
        ...(includeTagIds.length > 0 ? { includeTagIds } : {}),
        ...(excludeTagIds.length > 0 ? { excludeTagIds } : {}),
      };
    },
    []
  );

  // Perform unified search (notes and tasks)
  const performSearch = useCallback(
    async (query: string) => {
      setLoading(true);
      setError(null);
      setIsSearching(true);

      try {
        const tagFilter = buildTagFilter(tagFilters);
        const searchResults = await window.electronAPI.note.searchUnified(query, 50, tagFilter);

        // Separate note and task results
        const noteResults: Note[] = [];
        const taskResults: TaskCache[] = [];

        for (const result of searchResults) {
          if (result.type === 'note') {
            noteResults.push({
              id: result.noteId,
              title: result.title,
              sdId: result.sdId,
              folderId: result.folderId,
              created: result.created,
              modified: result.modified,
              deleted: false,
              pinned: false,
              contentPreview: result.snippet,
              contentText: result.snippet,
            });
          } else {
            // Task result - convert to TaskCache format
            taskResults.push({
              id: result.taskId,
              title: result.title,
              sdId: result.sdId,
              folderId: result.folderId,
              created: result.created,
              modified: result.modified,
              deleted: false,
              pinned: false,
              projectId: result.projectId,
              stateId: result.stateId,
              priority: result.priority,
              typeId: null,
              typeIds: [],
              parentTaskId: null,
              position: null,
              listPosition: null,
              folderListPosition: null,
              contentPreview: result.snippet,
              stateName: result.stateName,
              stateColor: result.stateColor,
              isTerminal: false,
              typeNames: (result as { typeNames?: string[] }).typeNames ?? [],
              childCount: 0,
              hasGrandchildren: false,
              hasGreatGrandchildren: false,
              hasUncompletedBlockers: false,
              blockerCount: 0,
              discoveredFromCount: 0,
              commentCount: 0,
              assigneeId: null,
              projectSlugPrefix: result.projectSlugPrefix,
              slug: formatTaskSlug(result.projectSlugPrefix || '', result.taskId, 3),
            });
          }
        }

        setNotes(noteResults);
        setSearchTasks(taskResults);
      } catch (err) {
        console.error('Failed to search:', err);
        setError(err instanceof Error ? err.message : 'Failed to search');
        setNotes([]);
        setSearchTasks([]);
      } finally {
        setLoading(false);
      }
    },
    [setIsSearching, setSearchTasks, setNotes, buildTagFilter, tagFilters]
  );

  // Fetch notes for the selected folder
  const fetchNotes = useCallback(
    async (folderId: string | null) => {
      // Smart folders have their own data fetching via useSmartFolderResults
      if (isSmartFolder(folderId)) {
        setLoading(false);
        setNotes([]);
        return;
      }
      if (!activeSdId) {
        setLoading(true); // Show loading until SD is available
        return;
      }
      setLoading(true);
      setError(null);
      setIsSearching(false);
      setSearchTasks([]); // Clear search result tasks

      try {
        const tagFilter = buildTagFilter(tagFilters);
        let notesList: Note[];

        if (folderId === 'all-notes' || folderId?.startsWith('all-notes:') || folderId === null) {
          // Fetch all notes for the SD
          notesList = await window.electronAPI.note.list(activeSdId, undefined, tagFilter);
        } else {
          // Fetch notes for specific folder
          notesList = await window.electronAPI.note.list(activeSdId, folderId, tagFilter);
        }

        // Sorting is handled by useNotesListFiltering based on the selected sort option
        setNotes(notesList);
      } catch (err) {
        console.error('Failed to fetch notes:', err);
        setError(err instanceof Error ? err.message : 'Failed to load notes');
        setNotes([]);
      } finally {
        setLoading(false);
      }
    },
    [activeSdId, tagFilters, buildTagFilter, setIsSearching, setSearchTasks, setNotes]
  );

  // Handle search input change
  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const query = event.target.value;
      setSearchQuery(query);

      // Clear existing timeout
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }

      // Save query to app state
      void saveSearchQuery(query);

      // Debounce search with 300ms delay
      if (query.trim()) {
        searchTimeoutRef.current = setTimeout(() => {
          void performSearch(query.trim());
        }, 300);
      } else {
        // Clear search, show folder contents
        setIsSearching(false);
        if (selectedFolderId !== null) {
          void fetchNotes(selectedFolderId);
        }
      }
    },
    [
      setSearchQuery,
      saveSearchQuery,
      performSearch,
      selectedFolderId,
      fetchNotes,
      setIsSearching,
      searchTimeoutRef,
    ]
  );

  // Handle clear search
  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    void saveSearchQuery('');
    setIsSearching(false);
    if (selectedFolderId !== null) {
      void fetchNotes(selectedFolderId);
    }
  }, [setSearchQuery, saveSearchQuery, setIsSearching, selectedFolderId, fetchNotes]);

  // Listen for "Find Note" (⇧⌘F / menu:find) to clear search and focus input
  useEffect(() => {
    const handleClearAndFocus = () => {
      setSearchQuery('');
      void saveSearchQuery('');
      setIsSearching(false);
      if (selectedFolderId !== null) {
        void fetchNotes(selectedFolderId);
      }
      // Focus the search input after clearing
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 0);
    };

    window.addEventListener('notecove:clearAndFocusSearch', handleClearAndFocus);
    return () => {
      window.removeEventListener('notecove:clearAndFocusSearch', handleClearAndFocus);
    };
  }, [
    setSearchQuery,
    saveSearchQuery,
    setIsSearching,
    selectedFolderId,
    fetchNotes,
    searchInputRef,
  ]);

  // Reload folders and clear search when active SD changes
  useEffect(() => {
    // Only clear search when SD actually changes (not on initial load)
    const isActualSdChange =
      previousSdIdRef.current !== undefined && previousSdIdRef.current !== activeSdId;

    if (isActualSdChange) {
      setSearchQuery('');
      void saveSearchQuery('');
      setIsSearching(false);
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
      // Refresh SD context to pick up any new/renamed SDs
      void refreshStorageDirectories();
    }

    // Update the ref to track the current SD
    previousSdIdRef.current = activeSdId;
  }, [
    activeSdId,
    setSearchQuery,
    saveSearchQuery,
    setIsSearching,
    searchTimeoutRef,
    refreshStorageDirectories,
  ]);

  // Fetch notes when selected folder, active SD, or tag filters change (only if not searching)
  useEffect(() => {
    if (selectedFolderId !== null && !searchQueryRef.current.trim()) {
      void fetchNotes(selectedFolderId);
    }
  }, [selectedFolderId, fetchNotes, searchQueryRef]);

  // Listen for external search requests (e.g., from mention popover "Find notes mentioning this person")
  useEffect(() => {
    const handleExternalSearch = (event: CustomEvent<{ query: string }>) => {
      const { query } = event.detail;
      console.log('[NotesListPanel] External search request:', query);
      setSearchQuery(query);
      void saveSearchQuery(query);
      void performSearch(query);
    };

    window.addEventListener('notecove:searchNotes', handleExternalSearch as EventListener);
    return () => {
      window.removeEventListener('notecove:searchNotes', handleExternalSearch as EventListener);
    };
  }, [performSearch, saveSearchQuery, setSearchQuery]);

  // Handle SD deletion - clear notes list and search if viewing deleted SD
  useEffect(() => {
    const unsubscribeSdUpdated = window.electronAPI.sd.onUpdated((data) => {
      if (data.operation !== 'delete') {
        return;
      }

      const deletedSdId = data.sdId;
      console.log('[NotesListPanel] SD deleted:', deletedSdId);

      // If we're viewing the deleted SD, clear everything
      if (activeSdId === deletedSdId) {
        console.log('[NotesListPanel] Clearing notes list - viewing deleted SD');
        setNotes([]);
        setSearchQuery('');
        void saveSearchQuery('');
        setIsSearching(false);

        // Cancel any pending search timeout
        if (searchTimeoutRef.current) {
          clearTimeout(searchTimeoutRef.current);
          searchTimeoutRef.current = null;
        }
      }
    });

    return () => {
      unsubscribeSdUpdated();
    };
  }, [activeSdId, setNotes, setSearchQuery, saveSearchQuery, setIsSearching, searchTimeoutRef]);

  // Clear search when folder selection changes (but not on initial load)
  const previousFolderIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // Skip initial render (undefined means first render)
    if (previousFolderIdRef.current === undefined) {
      previousFolderIdRef.current = selectedFolderId;
      return;
    }

    // Only clear if the folder actually changed
    if (previousFolderIdRef.current !== selectedFolderId) {
      // Check if search was active before clearing — if so, the primary fetch effect
      // (above) would have skipped because searchQueryRef.current was non-empty.
      // We need to explicitly fetch notes for the new folder after clearing search.
      const wasSearchActive = searchQueryRef.current.trim() !== '';

      setSearchQuery('');
      void saveSearchQuery('');
      setIsSearching(false);

      // Cancel any pending search timeout
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }

      // Fetch notes for the new folder if search was active (avoiding double-fetch
      // when search wasn't active, since the primary effect already handles that case)
      if (wasSearchActive && selectedFolderId !== null) {
        void fetchNotes(selectedFolderId);
      }

      previousFolderIdRef.current = selectedFolderId;
    }
  }, [
    selectedFolderId,
    setSearchQuery,
    saveSearchQuery,
    setIsSearching,
    searchTimeoutRef,
    fetchNotes,
    searchQueryRef,
  ]);

  return {
    loading,
    error,
    setError,
    performSearch,
    fetchNotes,
    handleSearchChange,
    handleClearSearch,
  };
}
