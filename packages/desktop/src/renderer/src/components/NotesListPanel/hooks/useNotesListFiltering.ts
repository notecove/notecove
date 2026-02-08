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
  getDateFilterCutoff,
} from '../NotesListPanelUtils';

interface UseNotesListFilteringOptions {
  /** The full list of notes to filter */
  notes: Note[];
  /** The full list of tasks to filter (from folder/all views) */
  tasks: TaskCache[];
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
  searchInputRef: React.RefObject<HTMLInputElement>;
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
}: UseNotesListFilteringOptions): UseNotesListFilteringReturn {
  // View filter for showing notes, tasks, or both
  const [viewFilter, setViewFilter] = useState<ViewFilter>('all');
  // Date filter for filtering by modified timestamp
  const [dateFilter, setDateFilter] = useState<DateFilter>('any');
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

  // Filter notes by date
  const filteredNotes = useMemo(() => {
    const cutoff = getDateFilterCutoff(dateFilter);
    if (!cutoff) return notes;
    return notes.filter((note) => note.modified >= cutoff);
  }, [notes, dateFilter]);

  // Filter tasks by date
  const filteredTasks = useMemo(() => {
    // When searching, use search result tasks instead of folder tasks
    const sourceTasks = isSearching ? searchTasks : tasks;
    const cutoff = getDateFilterCutoff(dateFilter);
    if (!cutoff) return sourceTasks;
    return sourceTasks.filter((task) => task.modified >= cutoff);
  }, [tasks, searchTasks, dateFilter, isSearching]);

  return {
    viewFilter,
    setViewFilter,
    dateFilter,
    setDateFilter,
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
