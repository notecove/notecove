/**
 * Notes List Panel Component
 *
 * Displays a list of notes filtered by the selected folder.
 * Phase 2.5.1: Basic read-only display.
 */

import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Box, Typography, List, Button, Divider } from '@mui/material';
import {
  DeleteNoteDialog,
  DeleteTaskDialog,
  PermanentDeleteDialog,
  TaskMoveDialog,
} from './NotesListPanelDialogs';
import { NoteContextMenu, TaskContextMenu } from './NotesListPanelContextMenus';
import { DraggableNoteItem } from './DraggableNoteItem';
import { extractTags, getFolderPathForNote } from '@notecove/shared';
import { useStorageDirectories } from '../../contexts/StorageDirectoryContext';
import { ExportProgressDialog } from '../ExportProgressDialog/ExportProgressDialog';
import { FolderPickerDialog } from '../FolderPickerDialog';
import {
  exportNotes,
  exportAllNotes,
  buildNoteTitleLookup,
  type FolderInfo,
} from '../../services/export-service';
import type { ExportProgress } from '../../utils/markdown-export';
import { useWindowState } from '../../hooks/useWindowState';
import { useFolderTasks, useAllTasks, useDeletedTasks } from '../../hooks/useTasks';
import { DraggableTaskCard } from './DraggableTaskCard';
import { CreateTaskDialog } from '../CreateTaskDialog';
import type { TaskCache } from '../../types/electron';
import {
  type Note,
  buildFolderPath,
  truncatePreview,
  formatDate,
  isAllNotesFolder,
  isRecentlyDeletedFolder,
  isSpecialFolder as isSpecialFolderCheck,
  DEFAULT_TAG_FILTERS,
} from './NotesListPanelUtils';
import { NotesListPanelHeader } from './NotesListPanelHeader';
import { useNotesListSelection, useNotesListFiltering, useNoteContextMenu } from './hooks';

interface NotesListPanelProps {
  selectedNoteId: string | null;
  onNoteSelect: (noteId: string | null) => void;
  onNoteCreated?: (noteId: string) => void;
  activeSdId?: string | undefined;
  activeSdName?: string | undefined;
  /** Selected folder ID (controlled by parent for window isolation) */
  selectedFolderId: string | null;
  tagFilters?: Record<string, 'include' | 'exclude'>;
  exportTrigger?: 'selected' | 'all' | null;
  onExportComplete?: () => void;
  /** Selected task ID */
  selectedTaskId?: string | null;
  /** Callback when a task is selected */
  onTaskSelect?: (taskId: string | null) => void;
}

export const NotesListPanel: React.FC<NotesListPanelProps> = ({
  selectedNoteId,
  onNoteSelect,
  onNoteCreated,
  activeSdId,
  activeSdName: _activeSdName, // Unused: SD names now come from StorageDirectoryContext
  selectedFolderId,
  tagFilters = DEFAULT_TAG_FILTERS,
  exportTrigger,
  onExportComplete,
  selectedTaskId,
  onTaskSelect,
}) => {
  // Get window state hook for reporting visible notes
  const { reportVisibleNotes } = useWindowState();

  const [notes, setNotes] = useState<Note[]>([]);
  // Note: selectedFolderId is now passed as prop for window isolation
  const [loading, setLoading] = useState(true);

  // Determine folder type for different behaviors (using imported helpers)
  const isAllNotes = isAllNotesFolder(selectedFolderId);
  const isRecentlyDeleted = isRecentlyDeletedFolder(selectedFolderId);
  // isSpecial is only for null (no folder selected) - recently-deleted should show view filter like all-notes
  const isSpecial = isSpecialFolderCheck(selectedFolderId);

  // Fetch tasks: use appropriate hook based on folder type
  const { tasks: folderTasks, loading: folderTasksLoading } = useFolderTasks(
    isSpecial || isAllNotes || isRecentlyDeleted ? null : selectedFolderId
  );
  const { tasks: allTasks, loading: allTasksLoading } = useAllTasks(
    isAllNotes ? (activeSdId ?? null) : null
  );
  const { tasks: deletedTasks, loading: deletedTasksLoading } = useDeletedTasks(
    isRecentlyDeleted ? (activeSdId ?? null) : null
  );
  // Use appropriate tasks based on folder type
  const tasks = isAllNotes ? allTasks : isRecentlyDeleted ? deletedTasks : folderTasks;
  const tasksLoading = isAllNotes
    ? allTasksLoading
    : isRecentlyDeleted
      ? deletedTasksLoading
      : folderTasksLoading;
  const [error, setError] = useState<string | null>(null);
  // Folders for building folder paths - removed, now using StorageDirectoryContext
  const [creating, setCreating] = useState(false);
  // Create Task Dialog state
  const [showCreateTaskDialog, setShowCreateTaskDialog] = useState(false);

  // Storage Directory context for cross-SD folder path display
  const { getSdName, getAllFolders, refresh: refreshStorageDirectories } = useStorageDirectories();
  // Track previous SD ID to detect actual SD changes (not initial load)
  const previousSdIdRef = useRef<string | undefined>(undefined);
  // Debounce timer for re-sorting notes list when modified timestamps change
  const resortTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Debounce timer for re-running search when note events fire during active search
  const reSearchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Use filtering hook for search, view filter, and date filter
  const {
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
    setSearchTasks,
    filteredNotes,
    filteredTasks,
    saveSearchQuery,
    loadSearchQuery,
  } = useNotesListFiltering({ notes, tasks });

  // Use selection hook for multi-select
  const {
    selectedNoteIds,
    setSelectedNoteIds,
    lastSelectedIndexRef,
    handleNoteClick,
    clearSelection,
  } = useNotesListSelection({
    notes: filteredNotes, // Use filtered notes for correct range selection
    onNoteSelect: onNoteSelect,
    selectedFolderId,
  });

  // Task context menu state
  const [taskContextMenu, setTaskContextMenu] = useState<{
    mouseX: number;
    mouseY: number;
    taskId: string;
  } | null>(null);

  // Task delete confirmation dialog state
  const [taskDeleteDialogOpen, setTaskDeleteDialogOpen] = useState(false);
  const [taskToDelete, setTaskToDelete] = useState<string | null>(null);

  // Task move to folder dialog state
  const [taskMoveDialogOpen, setTaskMoveDialogOpen] = useState(false);
  const [taskToMove, setTaskToMove] = useState<string | null>(null);
  const [selectedDestinationFolder, setSelectedDestinationFolder] = useState<string | null>(null);
  const [selectedDestinationSdId, setSelectedDestinationSdId] = useState<string | null>(null);
  const [availableFolders, setAvailableFolders] = useState<
    {
      sdId: string;
      sdName: string;
      folders: {
        id: string;
        name: string;
        parentId: string | null;
      }[];
    }[]
  >([]);

  // Export progress dialog state
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  // Note: selectedFolderId loading is now handled by App.tsx for window isolation

  // Load folders for the active SD (for displaying folder paths in notes list)
  // Folders are now loaded via StorageDirectoryContext - no need for local folder loading
  const loadFolders = useCallback(async () => {
    // Kept as no-op for backward compatibility with useEffect dependencies
  }, []);

  // Perform unified search (notes and tasks)
  const performSearch = useCallback(async (query: string) => {
    setLoading(true);
    setError(null);
    setIsSearching(true);

    try {
      const searchResults = await window.electronAPI.note.searchUnified(query, 50);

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
            color: null,
            parentTaskId: null,
            contentPreview: result.snippet,
            stateName: result.stateName,
            stateColor: result.stateColor,
            isTerminal: false,
            typeName: null,
            childCount: 0,
            hasUncompletedBlockers: false,
            projectSlugPrefix: result.projectSlugPrefix,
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
  }, []);

  // Note: selectedNoteId is now window-local state, not persisted globally

  // Fetch notes for the selected folder
  const fetchNotes = useCallback(
    async (folderId: string | null) => {
      if (!activeSdId) {
        setLoading(true); // Show loading until SD is available
        return;
      }
      setLoading(true);
      setError(null);
      setIsSearching(false);
      setSearchTasks([]); // Clear search result tasks

      try {
        let notesList: Note[];

        if (folderId === 'all-notes' || folderId?.startsWith('all-notes:') || folderId === null) {
          // Fetch all notes for the SD
          notesList = await window.electronAPI.note.list(activeSdId);
        } else {
          // Fetch notes for specific folder
          notesList = await window.electronAPI.note.list(activeSdId, folderId);
        }

        // Filter by tag filters if any (AND logic for includes, AND logic for excludes)
        if (Object.keys(tagFilters).length > 0) {
          // Get all tags to map tag IDs to tag names
          const allTags = await window.electronAPI.tag.getAll();
          const tagIdToName = new Map(allTags.map((t) => [t.id, t.name]));

          // Separate includes and excludes
          const includeTags: string[] = [];
          const excludeTags: string[] = [];
          for (const [tagId, filterType] of Object.entries(tagFilters)) {
            const tagName = tagIdToName.get(tagId)?.toLowerCase();
            if (tagName) {
              if (filterType === 'include') {
                includeTags.push(tagName);
              } else {
                // filterType === 'exclude'
                excludeTags.push(tagName);
              }
            }
          }

          // Filter notes using AND logic
          notesList = notesList.filter((note) => {
            // Extract tags from note content
            const noteTags = extractTags(note.contentText);
            const noteTagsLower = noteTags.map((t) => t.toLowerCase());

            // Check includes: note must have ALL include tags (AND logic)
            const hasAllIncludes = includeTags.every((tag) => noteTagsLower.includes(tag));

            // Check excludes: note must NOT have ANY exclude tags (AND logic - all excludes satisfied)
            const hasNoExcludes = excludeTags.every((tag) => !noteTagsLower.includes(tag));

            return hasAllIncludes && hasNoExcludes;
          });
        }

        // Sort by pinned status first, then by modified date (newest first)
        notesList.sort((a, b) => {
          if (a.pinned !== b.pinned) {
            return a.pinned ? -1 : 1; // Pinned notes come first
          }
          return b.modified - a.modified; // Within each group, sort by modified date
        });

        setNotes(notesList);
      } catch (err) {
        console.error('Failed to fetch notes:', err);
        setError(err instanceof Error ? err.message : 'Failed to load notes');
        setNotes([]);
      } finally {
        setLoading(false);
      }
    },
    [activeSdId, tagFilters]
  );

  // Use note context menu hook
  const {
    contextMenu,
    handleContextMenu,
    handleContextMenuClose,
    deleteDialogOpen,
    handleDeleteFromMenu,
    handleConfirmDelete,
    handleCancelDelete,
    permanentDeleteDialogOpen,
    handlePermanentDeleteFromMenu,
    handleConfirmPermanentDelete,
    handleCancelPermanentDelete,
    handleRestoreFromMenu,
    handleTogglePinFromMenu,
    handleDuplicateFromMenu,
    duplicateDialogOpen,
    duplicateFolders,
    duplicatePreSelectedSdId,
    duplicatePreSelectedFolderId,
    handleDuplicateToFromMenu,
    handleConfirmDuplicate,
    handleCancelDuplicate,
    handleNoteInfoFromMenu,
    moveDialogOpen,
    moveFolders,
    movePreSelectedSdId,
    movePreSelectedFolderId,
    handleMoveToFromMenu,
    handleConfirmMove,
    handleCancelMove,
  } = useNoteContextMenu({
    notes,
    selectedNoteIds,
    selectedNoteId,
    activeSdId,
    selectedFolderId,
    setSelectedNoteIds,
    onNoteSelect,
    fetchNotes,
    setError,
  });

  // Handle task click
  const handleTaskClick = useCallback(
    (task: TaskCache) => {
      // Clear note selection when selecting a task
      onNoteSelect(null);
      // Clear multi-select
      clearSelection();
      // Select the task
      onTaskSelect?.(task.id);
    },
    [onNoteSelect, onTaskSelect, clearSelection]
  );

  // Handle task created
  const handleTaskCreated = useCallback(
    (task: TaskCache) => {
      // Clear note selection and select the new task
      onNoteSelect(null);
      clearSelection();
      onTaskSelect?.(task.id);
    },
    [onNoteSelect, onTaskSelect, clearSelection]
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
    [saveSearchQuery, performSearch, selectedFolderId, fetchNotes]
  );

  // Handle clear search
  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    void saveSearchQuery('');
    setIsSearching(false);
    if (selectedFolderId !== null) {
      void fetchNotes(selectedFolderId);
    }
  }, [saveSearchQuery, selectedFolderId, fetchNotes]);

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
  }, [saveSearchQuery, selectedFolderId, fetchNotes]);

  // Handle note creation
  const handleCreateNote = useCallback(async () => {
    if (creating) return; // Prevent double-clicks
    if (!activeSdId) return; // Wait until SD is loaded

    // Don't allow note creation in Recently Deleted
    if (
      selectedFolderId &&
      (selectedFolderId === 'recently-deleted' || selectedFolderId.startsWith('recently-deleted:'))
    ) {
      return;
    }

    setCreating(true);
    try {
      // Determine folder for new note
      const folderId = selectedFolderId === 'all-notes' ? null : selectedFolderId;

      // Create note via IPC - use the currently active SD
      console.log('[NotesListPanel] Creating note with activeSdId:', activeSdId);
      const noteId = await window.electronAPI.note.create(activeSdId, folderId ?? '', '');

      // Notify parent that a new note was created (for initial formatting)
      onNoteCreated?.(noteId);

      // Select the newly created note
      onNoteSelect(noteId);

      // Refresh notes list to show the new note
      if (selectedFolderId !== null) {
        await fetchNotes(selectedFolderId);
      }
    } catch (err) {
      console.error('Failed to create note:', err);
      setError(err instanceof Error ? err.message : 'Failed to create note');
    } finally {
      setCreating(false);
    }
  }, [creating, selectedFolderId, onNoteSelect, fetchNotes, activeSdId, onNoteCreated]);

  // Load search query and folders on mount (selectedFolderId is passed as prop)
  useEffect(() => {
    void loadSearchQuery();
    void loadFolders();
  }, [loadSearchQuery, loadFolders]);

  // Reload folders and clear search when active SD changes
  // Note: selectedFolderId is managed by parent (App.tsx) for window isolation
  useEffect(() => {
    void loadFolders();

    // Only clear search when SD actually changes (not on initial load)
    // Skip when: previousSdIdRef.current is undefined (first render)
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
  }, [activeSdId, loadFolders, saveSearchQuery, refreshStorageDirectories]);

  // Fetch notes when selected folder, active SD, or tag filters change (only if not searching)
  useEffect(() => {
    if (selectedFolderId !== null && !searchQuery.trim()) {
      void fetchNotes(selectedFolderId);
    }
  }, [selectedFolderId, searchQuery, fetchNotes]);

  // Trigger search when searchQuery changes (loaded from app state)
  useEffect(() => {
    // Skip if no query or folder not loaded yet
    if (!searchQuery.trim() || selectedFolderId === null) return;

    // Skip initial empty state
    if (notes.length === 0 && !loading) {
      void performSearch(searchQuery.trim());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, selectedFolderId]);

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
  }, [performSearch, saveSearchQuery]);

  // Note: Polling removed - selectedFolderId is now passed as prop for window isolation

  // NOTE: We intentionally DON'T clear the selected note when changing folders
  // This allows users to browse folders while keeping their current note open in the editor
  // The notes list will update to show notes in the new folder, but the editor stays put

  // Listen for note updates from other windows
  useEffect(() => {
    // Helper: re-run the active search if searching, otherwise no-op
    const reSearchIfActive = () => {
      const query = searchQueryRef.current.trim();
      if (isSearchingRef.current && query) {
        void performSearch(query);
      }
    };

    // Helper: debounced re-search for frequent events (e.g. title updates)
    const debouncedReSearch = () => {
      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
      }
      reSearchTimeoutRef.current = setTimeout(() => {
        reSearchIfActive();
      }, 500);
    };

    const unsubscribeCreated = window.electronAPI.note.onCreated((data) => {
      console.log('[NotesListPanel] Note created:', data);

      if (isSearchingRef.current) {
        // Re-run search to pick up the new note if it matches
        reSearchIfActive();
        return;
      }

      // Refresh notes if it's in the current folder
      if (
        selectedFolderId === 'all-notes' ||
        (data.folderId != null && selectedFolderId === data.folderId)
      ) {
        void fetchNotes(selectedFolderId);
      }
      // Don't auto-select here - let the creating window handle selection
    });

    const unsubscribeDeleted = window.electronAPI.note.onDeleted((noteId) => {
      console.log('[NotesListPanel] Note deleted:', noteId);

      if (isSearchingRef.current) {
        // Optimistically remove from search results — the note is gone
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
        return;
      }

      // If we're viewing a regular folder (including "All Notes"), remove the note from the list
      // If we're viewing "Recently Deleted", we need to refetch to show the newly deleted note
      if (
        selectedFolderId &&
        (selectedFolderId === 'recently-deleted' ||
          selectedFolderId.startsWith('recently-deleted:'))
      ) {
        // Refresh the Recently Deleted view to show the new note
        void fetchNotes(selectedFolderId);
      } else {
        // Remove from the current view
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
      }
    });

    const unsubscribeRestored = window.electronAPI.note.onRestored((noteId) => {
      console.log('[NotesListPanel] Note restored:', noteId);

      if (isSearchingRef.current) {
        // Re-run search — the restored note may now match
        reSearchIfActive();
        return;
      }

      // If we're viewing "Recently Deleted", remove the note from the list
      // Otherwise, if we're viewing "All Notes" or the note's folder, refetch to show it
      if (
        selectedFolderId &&
        (selectedFolderId === 'recently-deleted' ||
          selectedFolderId.startsWith('recently-deleted:'))
      ) {
        // Remove from Recently Deleted view
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
      } else {
        // Refresh other views to potentially show the restored note
        if (selectedFolderId !== null) {
          void fetchNotes(selectedFolderId);
        }
      }
    });

    const unsubscribePermanentDeleted = window.electronAPI.note.onPermanentDeleted((noteId) => {
      console.log('[NotesListPanel] Note permanently deleted:', noteId);
      // Remove from notes list (should only happen in Recently Deleted view)
      setNotes((prev) => prev.filter((note) => note.id !== noteId));
    });

    const unsubscribeExternal = window.electronAPI.note.onExternalUpdate((data) => {
      console.log('[NotesListPanel] External update:', data);

      if (isSearchingRef.current) {
        // Re-run search to reflect external changes
        reSearchIfActive();
        return;
      }

      // Refresh notes list
      if (selectedFolderId !== null) {
        void fetchNotes(selectedFolderId);
      }
    });

    const unsubscribeTitleUpdated = window.electronAPI.note.onTitleUpdated((data) => {
      // Update title, modified timestamp, and contentPreview in notes list without refetching
      setNotes((prevNotes) => {
        const noteIndex = prevNotes.findIndex((note) => note.id === data.noteId);
        if (noteIndex !== -1) {
          const updatedNotes = [...prevNotes];
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex]!,
            title: data.title,
            modified: data.modified,
            // Update contentPreview if provided (snippet update)
            ...(data.contentPreview !== undefined && { contentPreview: data.contentPreview }),
          };
          return updatedNotes;
        }
        return prevNotes;
      });

      if (isSearchingRef.current) {
        // Title change could affect search matching — debounced re-search
        debouncedReSearch();
      } else {
        // Debounce the re-sort to avoid flicker during rapid edits
        if (resortTimeoutRef.current) {
          clearTimeout(resortTimeoutRef.current);
        }
        resortTimeoutRef.current = setTimeout(() => {
          setNotes((prevNotes) => {
            const sorted = [...prevNotes];
            sorted.sort((a, b) => {
              if (a.pinned !== b.pinned) {
                return a.pinned ? -1 : 1;
              }
              return b.modified - a.modified;
            });
            return sorted;
          });
        }, 500);
      }
    });

    // Listen for modified timestamp updates to re-sort the notes list
    const unsubscribeModifiedUpdated = window.electronAPI.note.onModifiedUpdated((data) => {
      // Update modified timestamp in notes list
      setNotes((prevNotes) => {
        const noteIndex = prevNotes.findIndex((note) => note.id === data.noteId);
        if (noteIndex !== -1) {
          const updatedNotes = [...prevNotes];
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex]!,
            modified: data.modified,
          };
          return updatedNotes;
        }
        return prevNotes;
      });

      // Debounce the re-sort to avoid flicker during rapid edits
      if (resortTimeoutRef.current) {
        clearTimeout(resortTimeoutRef.current);
      }
      resortTimeoutRef.current = setTimeout(() => {
        setNotes((prevNotes) => {
          const sorted = [...prevNotes];
          sorted.sort((a, b) => {
            if (a.pinned !== b.pinned) {
              return a.pinned ? -1 : 1;
            }
            return b.modified - a.modified;
          });
          return sorted;
        });
      }, 500);
    });

    const unsubscribePinned = window.electronAPI.note.onPinned((data) => {
      console.log('[NotesListPanel] Note pin toggled:', data);
      // Update pinned status in notes list and re-sort
      setNotes((prevNotes) => {
        const updated = prevNotes.map((note) =>
          note.id === data.noteId ? { ...note, pinned: data.pinned } : note
        );
        // Re-sort with pinned notes first, then by modified date
        updated.sort((a, b) => {
          if (a.pinned !== b.pinned) {
            return a.pinned ? -1 : 1;
          }
          return b.modified - a.modified;
        });
        return updated;
      });
    });

    const unsubscribeMoved = window.electronAPI.note.onMoved((data) => {
      console.log('[NotesListPanel] Note moved:', data);

      // Remove the moved note from multi-select if it's selected
      setSelectedNoteIds((prev) => {
        if (prev.has(data.noteId)) {
          const newSet = new Set(prev);
          newSet.delete(data.noteId);
          // If this was the last selected note, clear the lastSelectedIndex
          if (newSet.size === 0) {
            lastSelectedIndexRef.current = -1;
          }
          return newSet;
        }
        return prev;
      });

      if (isSearchingRef.current) {
        // Search is global (not folder-scoped), so don't remove the note.
        // Re-run search to reflect the move (e.g., folder path update).
        reSearchIfActive();
        return;
      }

      // Update note in list based on move
      setNotes((prevNotes) => {
        const note = prevNotes.find((n) => n.id === data.noteId);
        if (!note) return prevNotes;

        // Normalize newFolderId: empty string means root (null)
        const newFolderId = data.newFolderId === '' ? null : data.newFolderId;

        // If we're viewing "All Notes" (can be 'all-notes' or 'all-notes:sdId'),
        // keep the note in the list and update its folderId so folder path displays correctly
        if (selectedFolderId === 'all-notes' || selectedFolderId?.startsWith('all-notes:')) {
          return prevNotes.map((n) => (n.id === data.noteId ? { ...n, folderId: newFolderId } : n));
        }

        // If the note is moving OUT of the current folder, remove it
        if (selectedFolderId === data.oldFolderId) {
          return prevNotes.filter((n) => n.id !== data.noteId);
        }

        // If the note is moving INTO the current folder, refresh to show it
        if (selectedFolderId === data.newFolderId) {
          void fetchNotes(selectedFolderId);
        }

        return prevNotes;
      });
    });

    return () => {
      unsubscribeCreated();
      unsubscribeDeleted();
      unsubscribeRestored();
      unsubscribePermanentDeleted();
      unsubscribeExternal();
      unsubscribeTitleUpdated();
      unsubscribeModifiedUpdated();
      unsubscribePinned();
      unsubscribeMoved();
      // Clear the re-sort timer on cleanup
      if (resortTimeoutRef.current) {
        clearTimeout(resortTimeoutRef.current);
        resortTimeoutRef.current = null;
      }
      // Clear the re-search timer on cleanup
      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
        reSearchTimeoutRef.current = null;
      }
      // Clear the search input debounce timer on cleanup
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
    };
  }, [selectedFolderId, fetchNotes, onNoteSelect, performSearch]);

  // Report visible notes to main process for polling group prioritization
  // This helps the sync system prioritize notes that are visible in any window's notes list
  useEffect(() => {
    const visibleNotes = notes.map((note) => ({
      noteId: note.id,
      sdId: note.sdId,
    }));
    reportVisibleNotes(visibleNotes);
  }, [notes, reportVisibleNotes]);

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
  }, [activeSdId, saveSearchQuery]);

  // Clear search when folder selection changes (but not on initial load)
  // This replaces the old folder:selected broadcast listener
  const previousFolderIdRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // Skip initial render (undefined means first render)
    if (previousFolderIdRef.current === undefined) {
      previousFolderIdRef.current = selectedFolderId;
      return;
    }

    // Only clear if the folder actually changed
    if (previousFolderIdRef.current !== selectedFolderId) {
      setSearchQuery('');
      void saveSearchQuery('');
      setIsSearching(false);

      // Cancel any pending search timeout
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }

      previousFolderIdRef.current = selectedFolderId;
    }
  }, [selectedFolderId, saveSearchQuery]);

  // Handle export trigger from app menu
  useEffect(() => {
    if (!exportTrigger) return;

    const runExport = async (): Promise<void> => {
      setIsExporting(true);
      setExportProgress({ current: 0, total: 0, currentNoteName: '' });

      try {
        // Build a complete note title lookup from ALL SDs
        // This ensures cross-SD links resolve to proper titles in exported markdown
        const allSds = await window.electronAPI.sd.list();
        const allNotesForLookup: { id: string; title: string }[] = [];
        for (const sd of allSds) {
          const sdNotes = await window.electronAPI.note.list(sd.id, undefined);
          for (const note of sdNotes) {
            allNotesForLookup.push({ id: note.id, title: note.title });
          }
        }
        const noteTitleLookup = buildNoteTitleLookup(allNotesForLookup);

        if (exportTrigger === 'selected') {
          // Export selected notes (multi-select or current note)
          const noteIdsToExport =
            selectedNoteIds.size > 0
              ? Array.from(selectedNoteIds)
              : selectedNoteId
                ? [selectedNoteId]
                : [];

          if (noteIdsToExport.length === 0) {
            console.log('[Export] No notes selected to export');
            return;
          }

          setExportProgress({ current: 0, total: noteIdsToExport.length, currentNoteName: '' });
          await exportNotes(noteIdsToExport, noteTitleLookup, (progress) => {
            setExportProgress(progress);
          });
        } else {
          // Export all notes in the current SD (exportTrigger === 'all')
          if (!activeSdId) {
            console.log('[Export] No active SD, cannot export all');
            return;
          }

          // Get all folders for this SD
          const foldersData = await window.electronAPI.folder.list(activeSdId);
          const folders: FolderInfo[] = foldersData.map((f) => ({
            id: f.id,
            name: f.name,
            parentId: f.parentId,
          }));

          // Get all notes for this SD (pass undefined to get ALL notes, not just root folder)
          const allNotesInSD = await window.electronAPI.note.list(activeSdId, undefined);

          setExportProgress({ current: 0, total: allNotesInSD.length, currentNoteName: '' });
          await exportAllNotes(activeSdId, folders, allNotesInSD, noteTitleLookup, (progress) => {
            setExportProgress(progress);
          });
        }
      } catch (err) {
        console.error('Failed to export notes:', err);
        setError(err instanceof Error ? err.message : 'Failed to export notes');
      } finally {
        setIsExporting(false);
        setExportProgress(null);
        onExportComplete?.();
      }
    };

    void runExport();
  }, [exportTrigger, selectedNoteIds, selectedNoteId, activeSdId, onExportComplete]);

  // Handle "New Note" from context menu
  const handleNewNoteFromMenu = useCallback(() => {
    handleContextMenuClose();
    void handleCreateNote();
  }, [handleContextMenuClose, handleCreateNote]);

  // Handle export from context menu
  const handleExportFromMenu = useCallback(async () => {
    if (!contextMenu) return;
    handleContextMenuClose();

    // Determine which notes to export
    const noteIdsToExport =
      selectedNoteIds.size > 0 ? Array.from(selectedNoteIds) : [contextMenu.noteId];

    // Build note title lookup for resolving inter-note links
    const noteTitleLookup = buildNoteTitleLookup(notes);

    setIsExporting(true);
    setExportProgress({ current: 0, total: noteIdsToExport.length, currentNoteName: '' });

    try {
      await exportNotes(noteIdsToExport, noteTitleLookup, (progress) => {
        setExportProgress(progress);
      });
    } catch (err) {
      console.error('Failed to export notes:', err);
      setError(err instanceof Error ? err.message : 'Failed to export notes');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  }, [contextMenu, handleContextMenuClose, selectedNoteIds, notes]);

  // Task context menu handlers
  const handleTaskContextMenu = useCallback((event: React.MouseEvent, taskId: string) => {
    event.preventDefault();
    setTaskContextMenu({
      mouseX: event.clientX - 2,
      mouseY: event.clientY - 4,
      taskId,
    });
  }, []);

  const handleTaskContextMenuClose = useCallback(() => {
    setTaskContextMenu(null);
  }, []);

  const handleDeleteTaskFromMenu = useCallback(() => {
    if (taskContextMenu) {
      setTaskToDelete(taskContextMenu.taskId);
      setTaskDeleteDialogOpen(true);
      handleTaskContextMenuClose();
    }
  }, [taskContextMenu, handleTaskContextMenuClose]);

  const handleConfirmTaskDelete = useCallback(async () => {
    if (!taskToDelete) return;

    try {
      await window.electronAPI.task.delete(taskToDelete);
      setTaskDeleteDialogOpen(false);
      setTaskToDelete(null);
    } catch (err) {
      console.error('[NotesListPanel] Failed to delete task:', err);
    }
  }, [taskToDelete]);

  const handleCancelTaskDelete = useCallback(() => {
    setTaskDeleteDialogOpen(false);
    setTaskToDelete(null);
  }, []);

  const handleMoveTaskFromMenu = useCallback(async () => {
    if (!taskContextMenu) return;

    setTaskToMove(taskContextMenu.taskId);
    setTaskMoveDialogOpen(true);
    handleTaskContextMenuClose();

    // Load available folders (reuse the same folder list loading logic as notes)
    try {
      const sds = await window.electronAPI.sd.list();
      const foldersGroupedBySd = await Promise.all(
        sds.map(async (sd) => {
          const allFolders = await window.electronAPI.folder.list(sd.id);
          return {
            sdId: sd.id,
            sdName: sd.name,
            folders: allFolders,
          };
        })
      );
      setAvailableFolders(foldersGroupedBySd);
    } catch (err) {
      console.error('Failed to load folders:', err);
      setError(err instanceof Error ? err.message : 'Failed to load folders');
    }
  }, [taskContextMenu, handleTaskContextMenuClose]);

  const handleConfirmTaskMove = useCallback(async () => {
    if (!taskToMove || selectedDestinationSdId === null) return;

    try {
      const task = tasks.find((t) => t.id === taskToMove);
      if (!task) {
        throw new Error('Task not found');
      }

      // Tasks don't support cross-SD moves yet, only folder moves within same SD
      if (task.sdId !== selectedDestinationSdId) {
        setError('Cannot move tasks across storage directories');
        return;
      }

      // Move task to new folder
      await window.electronAPI.task.move(taskToMove, selectedDestinationFolder);

      setTaskMoveDialogOpen(false);
      setTaskToMove(null);
      setSelectedDestinationFolder(null);
      setSelectedDestinationSdId(null);
    } catch (err) {
      console.error('[NotesListPanel] Failed to move task:', err);
      setError(err instanceof Error ? err.message : 'Failed to move task');
    }
  }, [taskToMove, selectedDestinationFolder, selectedDestinationSdId, tasks]);

  const handleCancelTaskMove = useCallback(() => {
    setTaskMoveDialogOpen(false);
    setTaskToMove(null);
    setSelectedDestinationFolder(null);
    setSelectedDestinationSdId(null);
  }, []);

  // Helper to get folder path for a note including SD name (for cross-SD scenarios)
  // Now uses shared utility from @notecove/shared
  const getNoteFolderPath = (folderId: string | null, sdId: string): string | null => {
    // Use all folders from context (includes folders from all SDs)
    const allFoldersFromContext = getAllFolders();

    // Only include SD name for notes from OTHER SDs (cross-SD scenario)
    // For notes in the active SD, just show folder path without SD name
    const includeSdName = sdId !== activeSdId;

    let sdName: string | undefined = undefined;
    if (includeSdName) {
      // Get SD name from context (works for both active and other SDs)
      sdName = getSdName(sdId);

      // Fallback: if SD name not in context (e.g., newly created SD), use SD ID temporarily
      // This provides graceful degradation until context is refreshed
      if (!sdName) {
        sdName = sdId;
      }
    }

    return getFolderPathForNote(folderId, sdName, allFoldersFromContext);
  };

  return (
    <Box sx={{ height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      <NotesListPanelHeader
        filteredNotesCount={filteredNotes.length}
        filteredTasksCount={filteredTasks.length}
        isSpecialFolder={isSpecial}
        viewFilter={viewFilter}
        dateFilter={dateFilter}
        searchQuery={searchQuery}
        creating={creating}
        searchInputRef={searchInputRef}
        onViewFilterChange={setViewFilter}
        onDateFilterChange={setDateFilter}
        onSearchChange={handleSearchChange}
        onClearSearch={handleClearSearch}
        onCreateNote={() => void handleCreateNote()}
        onCreateTask={() => setShowCreateTaskDialog(true)}
      />

      {/* Multi-select Badge */}
      {selectedNoteIds.size > 0 && (
        <Box
          sx={{
            padding: 1,
            backgroundColor: 'primary.light',
            color: 'primary.contrastText',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {selectedNoteIds.size} {selectedNoteIds.size === 1 ? 'note' : 'notes'} selected
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setSelectedNoteIds(new Set());
              lastSelectedIndexRef.current = -1;
            }}
            sx={{
              color: 'inherit',
              borderColor: 'primary.contrastText',
              '&:hover': {
                borderColor: 'primary.contrastText',
                backgroundColor: 'rgba(255, 255, 255, 0.1)',
              },
            }}
          >
            Clear Selection
          </Button>
        </Box>
      )}

      {/* Notes and Tasks List or Status */}
      <Box sx={{ flexGrow: 1, overflow: 'auto' }} data-testid="notes-list">
        {(loading || tasksLoading) && filteredNotes.length === 0 && filteredTasks.length === 0 ? (
          <Box sx={{ padding: 2 }}>
            <Typography variant="body2" color="text.secondary">
              Loading...
            </Typography>
          </Box>
        ) : error ? (
          <Box sx={{ padding: 2 }}>
            <Typography variant="body2" color="error">
              Error: {error}
            </Typography>
          </Box>
        ) : (
          <>
            {/* Notes Section */}
            {(viewFilter === 'all' || viewFilter === 'notes') && (
              <>
                {/* For special folders, always show "No notes" when empty since tasks aren't available */}
                {filteredNotes.length === 0 && (isSpecial || viewFilter === 'notes') ? (
                  <Box sx={{ padding: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      {isSearching
                        ? 'No results found'
                        : dateFilter !== 'any'
                          ? 'No notes match the date filter'
                          : 'No notes in this folder'}
                    </Typography>
                  </Box>
                ) : filteredNotes.length > 0 ? (
                  <List disablePadding>
                    {filteredNotes.map((note, index) => {
                      const isMultiSelected = selectedNoteIds.has(note.id);
                      const isSingleSelected = selectedNoteId === note.id;
                      return (
                        <DraggableNoteItem
                          key={note.id}
                          note={note}
                          index={index}
                          isMultiSelected={isMultiSelected}
                          isSingleSelected={isSingleSelected}
                          selectedNoteIds={selectedNoteIds}
                          onClick={(event) => {
                            handleNoteClick(note.id, index, event);
                          }}
                          onContextMenu={(e) => {
                            handleContextMenu(e, note.id);
                          }}
                          truncatePreview={truncatePreview}
                          formatDate={formatDate}
                          folderPath={getNoteFolderPath(note.folderId, note.sdId)}
                        />
                      );
                    })}
                  </List>
                ) : null}
              </>
            )}

            {/* Tasks Section - only show for regular folders */}
            {!isSpecial && (viewFilter === 'all' || viewFilter === 'tasks') && (
              <>
                {/* Divider between notes and tasks when showing all */}
                {viewFilter === 'all' && filteredNotes.length > 0 && filteredTasks.length > 0 && (
                  <Divider sx={{ my: 1 }}>
                    <Typography variant="caption" color="text.secondary">
                      Tasks
                    </Typography>
                  </Divider>
                )}
                {filteredTasks.length === 0 && viewFilter === 'tasks' ? (
                  <Box sx={{ padding: 2 }}>
                    <Typography variant="body2" color="text.secondary">
                      {dateFilter !== 'any'
                        ? 'No tasks match the date filter'
                        : 'No tasks in this folder'}
                    </Typography>
                  </Box>
                ) : filteredTasks.length > 0 ? (
                  <Box sx={{ px: 1, py: 0.5 }}>
                    {filteredTasks.map((task) => (
                      <Box key={task.id} sx={{ mb: 1 }}>
                        <DraggableTaskCard
                          task={{ ...task, sdId: task.sdId, folderId: task.folderId }}
                          selected={selectedTaskId === task.id}
                          onClick={() => {
                            handleTaskClick(task);
                          }}
                          onContextMenu={(e) => {
                            handleTaskContextMenu(e, task.id);
                          }}
                        />
                      </Box>
                    ))}
                  </Box>
                ) : null}
              </>
            )}

            {/* Show empty message when both are empty in 'all' filter (regular folders only) */}
            {!isSpecial &&
              viewFilter === 'all' &&
              filteredNotes.length === 0 &&
              filteredTasks.length === 0 && (
                <Box sx={{ padding: 2 }}>
                  <Typography variant="body2" color="text.secondary">
                    {isSearching
                      ? 'No results found'
                      : dateFilter !== 'any'
                        ? 'No items match the date filter'
                        : 'No items in this folder'}
                  </Typography>
                </Box>
              )}
          </>
        )}
      </Box>

      {/* Context Menus */}
      <NoteContextMenu
        open={contextMenu !== null}
        mouseX={contextMenu?.mouseX ?? 0}
        mouseY={contextMenu?.mouseY ?? 0}
        isRecentlyDeletedFolder={
          !!(
            selectedFolderId &&
            (selectedFolderId === 'recently-deleted' ||
              selectedFolderId.startsWith('recently-deleted:'))
          )
        }
        selectedCount={selectedNoteIds.size}
        isPinned={notes.find((n) => n.id === contextMenu?.noteId)?.pinned ?? false}
        onClose={handleContextMenuClose}
        onRestore={handleRestoreFromMenu}
        onPermanentDelete={handlePermanentDeleteFromMenu}
        onNewNote={handleNewNoteFromMenu}
        onTogglePin={handleTogglePinFromMenu}
        onDuplicate={handleDuplicateFromMenu}
        onDuplicateTo={() => void handleDuplicateToFromMenu()}
        onNoteInfo={handleNoteInfoFromMenu}
        onMoveTo={() => void handleMoveToFromMenu()}
        onDelete={handleDeleteFromMenu}
        onExport={() => void handleExportFromMenu()}
      />

      <TaskContextMenu
        open={taskContextMenu !== null}
        mouseX={taskContextMenu?.mouseX ?? 0}
        mouseY={taskContextMenu?.mouseY ?? 0}
        onClose={handleTaskContextMenuClose}
        onMoveTo={() => void handleMoveTaskFromMenu()}
        onDelete={handleDeleteTaskFromMenu}
      />

      {/* Confirmation Dialogs */}
      <DeleteNoteDialog
        open={deleteDialogOpen}
        noteCount={selectedNoteIds.size}
        onCancel={handleCancelDelete}
        onConfirm={() => void handleConfirmDelete()}
      />

      <DeleteTaskDialog
        open={taskDeleteDialogOpen}
        onCancel={handleCancelTaskDelete}
        onConfirm={() => void handleConfirmTaskDelete()}
      />

      <PermanentDeleteDialog
        open={permanentDeleteDialogOpen}
        noteCount={selectedNoteIds.size}
        onCancel={handleCancelPermanentDelete}
        onConfirm={() => void handleConfirmPermanentDelete()}
      />

      {/* Export Progress Dialog */}
      <ExportProgressDialog
        open={isExporting}
        current={exportProgress?.current ?? 0}
        total={exportProgress?.total ?? 0}
        currentNoteName={exportProgress?.currentNoteName ?? ''}
      />

      {/* Move to Folder Dialog */}
      <FolderPickerDialog
        open={moveDialogOpen}
        onClose={handleCancelMove}
        onConfirm={(sdId, folderId) => void handleConfirmMove(sdId, folderId)}
        title={
          selectedNoteIds.size > 0
            ? `Move ${selectedNoteIds.size} Notes to Folder`
            : 'Move Note to Folder'
        }
        confirmLabel="Move"
        folders={moveFolders}
        preSelectedSdId={movePreSelectedSdId}
        preSelectedFolderId={movePreSelectedFolderId}
      />

      {/* Duplicate to Folder Dialog */}
      <FolderPickerDialog
        open={duplicateDialogOpen}
        onClose={handleCancelDuplicate}
        onConfirm={(sdId, folderId) => void handleConfirmDuplicate(sdId, folderId)}
        title="Duplicate Note to Folder"
        confirmLabel="Duplicate"
        folders={duplicateFolders}
        preSelectedSdId={duplicatePreSelectedSdId}
        preSelectedFolderId={duplicatePreSelectedFolderId}
      />

      {/* Task Move to Folder Dialog */}
      <TaskMoveDialog
        open={taskMoveDialogOpen}
        availableFolders={availableFolders}
        task={tasks.find((t) => t.id === taskToMove)}
        selectedSdId={selectedDestinationSdId}
        selectedFolderId={selectedDestinationFolder}
        onSelectionChange={(sdId, folderId) => {
          setSelectedDestinationSdId(sdId);
          setSelectedDestinationFolder(folderId);
        }}
        onCancel={handleCancelTaskMove}
        onConfirm={() => void handleConfirmTaskMove()}
        buildFolderPath={buildFolderPath}
      />

      {/* Create Task Dialog */}
      <CreateTaskDialog
        open={showCreateTaskDialog}
        onClose={() => {
          setShowCreateTaskDialog(false);
        }}
        onCreated={handleTaskCreated}
        defaultFolderId={isSpecial || isAllNotes ? null : selectedFolderId}
        activeSdId={activeSdId}
      />
    </Box>
  );
};
