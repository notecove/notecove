/**
 * Hook for managing search, view filter, and date filter state in the notes list.
 * Handles search query persistence, and result filtering.
 */

import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { TaskCache } from '../../../types/electron';
import {
  type Note,
  type ViewFilter,
  type DateFilter,
  type SortOption,
  getDateFilterCutoff,
  DEFAULT_SORT_OPTION,
} from '../NotesListPanelUtils';

interface UseNotesListFilteringOptions {
  /** The full list of notes to filter */
  notes: Note[];
  /** The full list of tasks to filter (from folder/all views) */
  tasks: TaskCache[];
  /** Selected folder ID for per-folder preference persistence */
  selectedFolderId: string | null;
}

interface UseNotesListFilteringReturn {
  /** Current view filter (all, notes, tasks) */
  viewFilter: ViewFilter;
  /** Set the view filter */
  setViewFilter: React.Dispatch<React.SetStateAction<ViewFilter>>;
  /** Current date filter */
  dateFilter: DateFilter;
  /** Set the date filter */
  setDateFilter: React.Dispatch<React.SetStateAction<DateFilter>>;
  /** Current sort option */
  sortOption: SortOption;
  /** Set the sort option */
  setSortOption: React.Dispatch<React.SetStateAction<SortOption>>;
  /** Current search query */
  searchQuery: string;
  /** Set search query */
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  /** Whether a search is active */
  isSearching: boolean;
  /** Set search active state */
  setIsSearching: React.Dispatch<React.SetStateAction<boolean>>;
  /** Ref to isSearching (for use in event handlers without deps) */
  isSearchingRef: React.MutableRefObject<boolean>;
  /** Ref to searchQuery (for use in event handlers without deps) */
  searchQueryRef: React.MutableRefObject<string>;
  /** Ref for the search input element */
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  /** Search timeout ref for debouncing */
  searchTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>;
  /** Tasks from search results (separate from folder tasks) */
  searchTasks: TaskCache[];
  /** Set search tasks directly */
  setSearchTasks: React.Dispatch<React.SetStateAction<TaskCache[]>>;
  /** Notes filtered by date */
  filteredNotes: Note[];
  /** Tasks filtered by date (uses searchTasks when searching) */
  filteredTasks: TaskCache[];
  /** Save search query to app state */
  saveSearchQuery: (query: string) => Promise<void>;
  /** Load search query from app state */
  loadSearchQuery: () => Promise<void>;
}

export function useNotesListFiltering({
  notes,
  tasks,
  selectedFolderId,
}: UseNotesListFilteringOptions): UseNotesListFilteringReturn {
  // View filter for showing notes, tasks, or both
  const [viewFilter, setViewFilter] = useState<ViewFilter>('all');
  // Date filter for filtering by modified timestamp
  const [dateFilter, setDateFilter] = useState<DateFilter>('any');
  // Sort option for controlling item order
  const [sortOption, setSortOption] = useState<SortOption>(DEFAULT_SORT_OPTION);
  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Search result tasks (separate from folder tasks)
  const [searchTasks, setSearchTasks] = useState<TaskCache[]>([]);

  // Refs for search state to avoid adding deps to event-listener useEffects
  const isSearchingRef = useRef(false);
  const searchQueryRef = useRef('');
  // Ref for the search input to allow programmatic focus
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keep search state refs in sync
  useEffect(() => {
    isSearchingRef.current = isSearching;
  }, [isSearching]);
  useEffect(() => {
    searchQueryRef.current = searchQuery;
  }, [searchQuery]);

  // Per-folder preference persistence
  // Tracks the in-flight preferences load "generation" so a slow load can't
  // clobber a view/sort/date filter the user already changed while it was
  // pending (e.g. appState.get() resolving after a manual setViewFilter call).
  const prefsLoadTokenRef = useRef(0);

  // Load preferences when folder changes
  useEffect(() => {
    if (!selectedFolderId) return;
    const token = ++prefsLoadTokenRef.current;
    const key = `folder-prefs:${selectedFolderId}`;
    void (async () => {
      try {
        const saved = await window.electronAPI.appState.get(key);
        // A manual filter change happened while this load was in flight — the
        // user's choice wins, so drop this now-stale result.
        if (prefsLoadTokenRef.current !== token) return;
        if (saved) {
          const prefs = JSON.parse(saved) as {
            sortOption?: SortOption;
            viewFilter?: ViewFilter;
            dateFilter?: DateFilter;
          };
          if (prefs.sortOption) setSortOption(prefs.sortOption);
          if (prefs.viewFilter) setViewFilter(prefs.viewFilter);
          if (prefs.dateFilter) setDateFilter(prefs.dateFilter);
        } else {
          // Reset to defaults when no saved prefs
          setSortOption(DEFAULT_SORT_OPTION);
          setViewFilter('all');
          setDateFilter('any');
        }
      } catch {
        // Ignore errors loading preferences
      }
    })();
  }, [selectedFolderId]);

  // Save preferences when they change
  const saveFolderPrefs = useCallback(
    (sort: SortOption, view: ViewFilter, date: DateFilter) => {
      // A manual change supersedes any preferences load still in flight.
      prefsLoadTokenRef.current++;
      if (!selectedFolderId) return;
      const key = `folder-prefs:${selectedFolderId}`;
      const prefs = { sortOption: sort, viewFilter: view, dateFilter: date };
      void window.electronAPI.appState.set(key, JSON.stringify(prefs)).catch(() => {});
    },
    [selectedFolderId]
  );

  // Wrapped setters that also save preferences
  const setSortOptionWithSave = useCallback(
    (value: React.SetStateAction<SortOption>) => {
      setSortOption((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        saveFolderPrefs(next, viewFilter, dateFilter);
        return next;
      });
    },
    [saveFolderPrefs, viewFilter, dateFilter]
  );

  const setViewFilterWithSave = useCallback(
    (value: React.SetStateAction<ViewFilter>) => {
      setViewFilter((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        saveFolderPrefs(sortOption, next, dateFilter);
        return next;
      });
    },
    [saveFolderPrefs, sortOption, dateFilter]
  );

  const setDateFilterWithSave = useCallback(
    (value: React.SetStateAction<DateFilter>) => {
      setDateFilter((prev) => {
        const next = typeof value === 'function' ? value(prev) : value;
        saveFolderPrefs(sortOption, viewFilter, next);
        return next;
      });
    },
    [saveFolderPrefs, sortOption, viewFilter]
  );

  // Load search query from app state
  const loadSearchQuery = useCallback(async () => {
    try {
      const savedQuery = await window.electronAPI.appState.get('searchQuery');
      if (savedQuery) {
        setSearchQuery(savedQuery);
      }
    } catch (err) {
      console.error('Failed to load search query:', err);
    }
  }, []);

  // Save search query to app state
  const saveSearchQuery = useCallback(async (query: string) => {
    try {
      await window.electronAPI.appState.set('searchQuery', query);
    } catch (err) {
      console.error('Failed to save search query:', err);
    }
  }, []);

  // Sort comparator for notes and tasks based on sortOption
  // Pinned items always come first, then sort by selected field
  const sortItems = useCallback(
    <T extends { pinned: boolean; modified: number; created: number; title: string }>(
      items: T[]
    ): T[] => {
      const sorted = [...items];
      sorted.sort((a, b) => {
        // Pinned items always first
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

        switch (sortOption) {
          case 'modified-desc':
            return b.modified - a.modified;
          case 'modified-asc':
            return a.modified - b.modified;
          case 'created-desc':
            return b.created - a.created;
          case 'created-asc':
            return a.created - b.created;
          case 'title-asc':
            return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
          case 'title-desc':
            return b.title.localeCompare(a.title, undefined, { sensitivity: 'base' });
          case 'manual': {
            // Sort by folderListPosition (fractional index strings) for unified folder manual ordering
            const aPos = (a as Record<string, unknown>)['folderListPosition'] as
              | string
              | null
              | undefined;
            const bPos = (b as Record<string, unknown>)['folderListPosition'] as
              | string
              | null
              | undefined;
            // Items with positions come before items without
            if (aPos && bPos) return aPos.localeCompare(bPos);
            if (aPos && !bPos) return -1;
            if (!aPos && bPos) return 1;
            // Both without positions: sort by modified desc
            return b.modified - a.modified;
          }
          default:
            return b.modified - a.modified;
        }
      });
      return sorted;
    },
    [sortOption]
  );

  // Filter notes by date, then sort
  const filteredNotes = useMemo(() => {
    const cutoff = getDateFilterCutoff(dateFilter);
    const filtered = cutoff ? notes.filter((note) => note.modified >= cutoff) : notes;
    return sortItems(filtered);
  }, [notes, dateFilter, sortItems]);

  // Filter tasks by date, then sort
  const filteredTasks = useMemo(() => {
    // When searching, use search result tasks instead of folder tasks
    const sourceTasks = isSearching ? searchTasks : tasks;
    const cutoff = getDateFilterCutoff(dateFilter);
    const filtered = cutoff ? sourceTasks.filter((task) => task.modified >= cutoff) : sourceTasks;
    return sortItems(filtered);
  }, [tasks, searchTasks, dateFilter, isSearching, sortItems]);

  return {
    viewFilter,
    setViewFilter: setViewFilterWithSave,
    dateFilter,
    setDateFilter: setDateFilterWithSave,
    sortOption,
    setSortOption: setSortOptionWithSave,
    searchQuery,
    setSearchQuery,
    isSearching,
    setIsSearching,
    isSearchingRef,
    searchQueryRef,
    searchInputRef,
    searchTimeoutRef,
    searchTasks,
    setSearchTasks,
    filteredNotes,
    filteredTasks,
    saveSearchQuery,
    loadSearchQuery,
  };
}
