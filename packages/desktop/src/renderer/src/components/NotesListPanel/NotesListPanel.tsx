/**
 * Notes List Panel Component
 *
 * Displays a list of notes filtered by the selected folder.
 * Phase 2.5.1: Basic read-only display.
 */

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Box,
  Typography,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
} from '@mui/material';
import { DeleteNoteDialog, DeleteTaskDialog, PermanentDeleteDialog } from './NotesListPanelDialogs';
import { NoteContextMenu, TaskContextMenu } from './NotesListPanelContextMenus';
import { DraggableNoteItem } from './DraggableNoteItem';
import { getFolderPathForNote, formatTaskSlug } from '@notecove/shared';
import { openNoteCard, openTaskCard } from '../../utils/open-card';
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
import { MoveToProjectDialog } from '../TaskDetailPanel/MoveToProjectDialog';
import type { TaskCache } from '../../types/electron';
import {
  type Note,
  truncatePreview,
  formatDate,
  isAllNotesFolder,
  isRecentlyDeletedFolder,
  isSmartFolder as isSmartFolderCheck,
  isSpecialFolder as isSpecialFolderCheck,
  DEFAULT_TAG_FILTERS,
} from './NotesListPanelUtils';
import { useSmartFolderResults } from '../../hooks/useSmartFolderResults';
import { type SmartFolderItemData } from './DraggableSmartFolderItem';
import { calculateReorderPositions } from '@notecove/shared';
import { NotesListPanelHeader } from './NotesListPanelHeader';
import {
  useNotesListSelection,
  useTasksListSelection,
  useIntermixedSelection,
  useNotesListFiltering,
  useNoteContextMenu,
  useNoteEvents,
  useTaskSearchEvents,
  useTaskContextMenu,
  useNotesData,
  useAutoScrollOnDrag,
} from './hooks';
import type { IntermixedEntry } from './hooks';
import { useNoteTags } from '../../hooks/useNoteTags';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

interface NotesListPanelProps {
  selectedNoteId: string | null;
  onNoteSelect: (noteId: string | null) => void;
  onNoteCreated?: (noteId: string) => void;
  activeSdId?: string | undefined;
  activeSdName?: string | undefined;
  /** Selected folder ID (controlled by parent for window isolation) */
  selectedFolderId: string | null;
  tagFilters?: Record<string, 'include' | 'exclude'>;
  exportTrigger?: 'selected' | 'all' | 'selected-docx' | null;
  onExportComplete?: () => void;
  /** Selected task ID */
  selectedTaskId?: string | null;
  /** Callback when a task is selected */
  onTaskSelect?: (taskId: string | null) => void;
  /** Opens the Advanced Search dialog */
  onOpenAdvancedSearch?: () => void;
}

// Unified item descriptor for the virtual list. Exactly one "view" is active
// at any time; this memo selects which items to show and tags them so the
// render loop can dispatch to the right component.
export type VEntry =
  | { k: 'note'; note: Note; idx: number }
  | { k: 'task'; task: TaskCache; idx: number }
  | { k: 'mixed-note'; note: Note; midx: number }
  | { k: 'mixed-task'; task: TaskCache; midx: number }
  | { k: 'smart-note'; item: SmartFolderItemData; sidx: number }
  | { k: 'smart-task'; item: SmartFolderItemData; sidx: number };

/**
 * Stable per-item key for the virtualizer, keyed by item id rather than array
 * index. Without this, @tanstack/react-virtual defaults to index-based keys,
 * so when two items swap order (e.g. their `modified` timestamps settle a few
 * ms apart right after creation) React sees the index-keyed rows as changed
 * identity and fully unmounts+remounts them — which can race with in-flight
 * pointer events (e.g. Playwright's click actionability check re-probing a
 * detached DOM node) and cause a click to be dispatched twice.
 */
export function getVirtualEntryKey(entry: VEntry | undefined, index: number): string | number {
  if (!entry) return index;
  switch (entry.k) {
    case 'note':
    case 'mixed-note':
      return `note-${entry.note.id}`;
    case 'task':
    case 'mixed-task':
      return `task-${entry.task.id}`;
    case 'smart-note':
    case 'smart-task':
      return `${entry.k}-${entry.item.id}`;
    default:
      return index;
  }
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
  onOpenAdvancedSearch,
}) => {
  // Get window state hook for reporting visible notes and tasks
  const { reportVisibleNotes, reportVisibleTasks } = useWindowState();

  // Notes state is managed here to allow proper integration with filtering hook
  const [notes, setNotes] = useState<Note[]>([]);

  // Determine folder type for different behaviors (using imported helpers)
  const isAllNotes = isAllNotesFolder(selectedFolderId);
  const isRecentlyDeleted = isRecentlyDeletedFolder(selectedFolderId);
  // isSpecial is only for null (no folder selected) - recently-deleted should show view filter like all-notes
  const isSpecial = isSpecialFolderCheck(selectedFolderId);
  const isSmartFolderView = isSmartFolderCheck(selectedFolderId);

  // Smart folder results
  const smartFolderIdForHook =
    isSmartFolderView && selectedFolderId ? selectedFolderId.replace('smart-folder:', '') : null;
  const {
    items: smartFolderItems,
    smartFolder: smartFolderMetadata,
    loading: smartFolderLoading,
  } = useSmartFolderResults(smartFolderIdForHook);

  // Note: Smart folder drag-reorder is not currently supported because
  // DraggableNoteItem and DraggableTaskCard have separate DnD types and
  // can't be intermixed for cross-type reordering.

  // Convert raw smart folder items to SmartFolderItemData
  const smartFolderItemData: SmartFolderItemData[] = useMemo(() => {
    return smartFolderItems.map((item) => {
      const itemType = (item.item_type as 'note' | 'task') || 'note';
      const base: SmartFolderItemData = {
        id: item.id,
        itemType,
        title: item.title || 'Untitled',
        sdId: item.sd_id || '',
        folderId: (item['folder_id'] as string) || null,
        contentPreview: (item['content_preview'] as string) || '',
        created: (item['created'] as number) || 0,
        modified: (item['modified'] as number) || 0,
        pinned: !!(item['pinned'] as boolean | number),
        deleted: false,
        listPosition: (item['list_position'] as string) || null,
        folderListPosition: (item['folder_list_position'] as string) || null,
      };
      // Add task-specific fields when available
      if (itemType === 'task') {
        base.projectId = (item['project_id'] as string) || '';
        base.stateId = (item['state_id'] as string) || '';
        base.stateName = (item['state_name'] as string) || '';
        base.stateColor = (item['state_color'] as string) || '#999';
        base.isTerminal = !!(item['is_terminal'] as boolean | number);
        base.priority = ((item['priority'] as number) || 3) as 1 | 2 | 3 | 4 | 5;
        base.typeNames = item['type_names_json']
          ? (JSON.parse(item['type_names_json'] as string) as string[])
          : [];
        base.color = (item['color'] as string) || null;
        base.childCount = (item['child_count'] as number) || 0;
        base.hasUncompletedBlockers = !!((item['uncompleted_blocker_count'] as number) || 0);
        base.projectSlugPrefix = (item['project_slug_prefix'] as string) || '';
        base.taskListPosition = (item['task_list_position'] as string) || null;
        base.taskPosition = (item['task_position'] as string) || null;
        base.parentTaskId = (item['parent_task_id'] as string) || null;
        base.typeId = (item['type_id'] as string) || null;
      }
      return base;
    });
  }, [smartFolderItems]);

  // Build tag filter for task hooks from tagFilters Record
  const taskTagFilter = useMemo(() => {
    if (Object.keys(tagFilters).length === 0) return undefined;
    const includeTagIds: string[] = [];
    const excludeTagIds: string[] = [];
    for (const [tagId, filterType] of Object.entries(tagFilters)) {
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
  }, [tagFilters]);

  // Fetch tasks: use appropriate hook based on folder type
  const {
    tasks: folderTasks,
    loading: folderTasksLoading,
    refresh: refreshFolderTasks,
  } = useFolderTasks(
    isSpecial || isAllNotes || isRecentlyDeleted || isSmartFolderView ? null : selectedFolderId,
    taskTagFilter
  );
  const { tasks: allTasks, loading: allTasksLoading } = useAllTasks(
    isAllNotes ? (activeSdId ?? null) : null,
    taskTagFilter
  );
  const { tasks: deletedTasks, loading: deletedTasksLoading } = useDeletedTasks(
    isRecentlyDeleted ? (activeSdId ?? null) : null,
    taskTagFilter
  );
  // Use appropriate tasks based on folder type
  const tasks = isAllNotes ? allTasks : isRecentlyDeleted ? deletedTasks : folderTasks;
  const tasksLoading = isAllNotes
    ? allTasksLoading
    : isRecentlyDeleted
      ? deletedTasksLoading
      : folderTasksLoading;
  // Folders for building folder paths - removed, now using StorageDirectoryContext
  const [creating, setCreating] = useState(false);
  // Create Task Dialog state
  const [showCreateTaskDialog, setShowCreateTaskDialog] = useState(false);

  // Storage Directory context for cross-SD folder path display
  const { getSdName, getAllFolders, refresh: refreshStorageDirectories } = useStorageDirectories();

  // Use filtering hook for search, view filter, and date filter
  const {
    viewFilter,
    setViewFilter,
    dateFilter,
    setDateFilter,
    sortOption,
    setSortOption,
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
  } = useNotesListFiltering({ notes, tasks, selectedFolderId });

  // Apply viewFilter, dateFilter, searchQuery, and sortOption to smart folder items
  const displayedSmartFolderItems = useMemo(() => {
    let items = [...smartFolderItemData];

    // Apply view filter
    if (viewFilter === 'notes') {
      items = items.filter((i) => i.itemType === 'note');
    } else if (viewFilter === 'tasks') {
      items = items.filter((i) => i.itemType === 'task');
    }

    // Apply date filter
    if (dateFilter !== 'any') {
      const now = Date.now();
      const cutoffs: Record<string, number> = {
        today: now - 24 * 60 * 60 * 1000,
        week: now - 7 * 24 * 60 * 60 * 1000,
        month: now - 30 * 24 * 60 * 60 * 1000,
        quarter: now - 90 * 24 * 60 * 60 * 1000,
      };
      const cutoff = cutoffs[dateFilter];
      if (cutoff) {
        items = items.filter((i) => i.modified >= cutoff);
      }
    }

    // Apply search filter
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      items = items.filter(
        (i) => i.title.toLowerCase().includes(q) || i.contentPreview.toLowerCase().includes(q)
      );
    }

    // Apply sort
    items.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      switch (sortOption) {
        case 'modified-desc':
          return b.modified - a.modified;
        case 'modified-asc':
          return a.modified - b.modified;
        case 'title-asc':
          return (a.title || '').localeCompare(b.title || '');
        case 'title-desc':
          return (b.title || '').localeCompare(a.title || '');
        case 'manual': {
          const aPos = a.listPosition;
          const bPos = b.listPosition;
          if (aPos && bPos) return aPos.localeCompare(bPos);
          if (aPos && !bPos) return -1;
          if (!aPos && bPos) return 1;
          return b.modified - a.modified;
        }
        default:
          return b.modified - a.modified;
      }
    });

    return items;
  }, [smartFolderItemData, viewFilter, dateFilter, searchQuery, sortOption]);

  // Folder-view manual sort: detect manual mode from sortOption
  const isFolderManualSort = !isSmartFolderView && sortOption === 'manual';

  // Optimistic reorder state for folder-view notes and tasks
  const [reorderedNotes, setReorderedNotes] = useState<Note[] | null>(null);
  const [reorderedTasks, setReorderedTasks] = useState<TaskCache[] | null>(null);
  const noteReorderInProgressRef = useRef(false);
  const taskReorderInProgressRef = useRef(false);

  // Pending positions for notes/tasks — used to safely reset reorderInProgressRef
  // once the data refresh includes our persisted position.
  const pendingNotePositionRef = useRef<{ itemId: string; position: string } | null>(null);
  const pendingTaskPositionRef = useRef<{ itemId: string; position: string } | null>(null);

  // Refs so drop handlers always read latest arrays (React batches setState,
  // so the closure captured by useCallback can be one render behind)
  const reorderedNotesRef = useRef(reorderedNotes);
  reorderedNotesRef.current = reorderedNotes;
  const reorderedTasksRef = useRef(reorderedTasks);
  reorderedTasksRef.current = reorderedTasks;
  const filteredNotesRef = useRef(filteredNotes);
  filteredNotesRef.current = filteredNotes;
  const filteredTasksRef = useRef(filteredTasks);
  filteredTasksRef.current = filteredTasks;

  // Hard reset optimistic reorder on folder change — prevents stale state from
  // blocking folder navigation
  useEffect(() => {
    setReorderedNotes(null);
    setReorderedTasks(null);
    noteReorderInProgressRef.current = false;
    taskReorderInProgressRef.current = false;
    pendingNotePositionRef.current = null;
    pendingTaskPositionRef.current = null;
  }, [selectedFolderId]);

  // Reset optimistic reorder when underlying data changes. If a reorder is
  // in progress, wait until the refreshed data includes our persisted position.
  useEffect(() => {
    if (pendingNotePositionRef.current) {
      const { itemId, position } = pendingNotePositionRef.current;
      const item = filteredNotes.find((n) => n.id === itemId);
      if (item?.folderListPosition === position) {
        pendingNotePositionRef.current = null;
        noteReorderInProgressRef.current = false;
        setReorderedNotes(null);
      }
    } else if (!noteReorderInProgressRef.current) {
      setReorderedNotes(null);
    }
  }, [filteredNotes]);
  useEffect(() => {
    if (pendingTaskPositionRef.current) {
      const { itemId, position } = pendingTaskPositionRef.current;
      const item = filteredTasks.find((t) => t.id === itemId);
      if (item?.folderListPosition === position) {
        pendingTaskPositionRef.current = null;
        taskReorderInProgressRef.current = false;
        setReorderedTasks(null);
      }
    } else if (!taskReorderInProgressRef.current) {
      setReorderedTasks(null);
    }
  }, [filteredTasks]);

  const displayedNotes = reorderedNotes ?? filteredNotes;
  const displayedTasks = reorderedTasks ?? filteredTasks;

  // tagsMap is computed after useVirtualizer so it only fetches tags for visible items.

  // Intermixed list: merge notes and tasks into a single sorted list
  // Each item is tagged with its type so we can render the right component
  type IntermixedItem =
    { type: 'note'; item: Note; index: number } | { type: 'task'; item: TaskCache; index: number };

  const intermixedItems = useMemo((): IntermixedItem[] => {
    if (viewFilter !== 'all' || isSpecial) return [];
    const merged: IntermixedItem[] = [
      ...displayedNotes.map((item, index) => ({ type: 'note' as const, item, index })),
      ...displayedTasks.map((item, index) => ({ type: 'task' as const, item, index })),
    ];
    // Sort using the same logic as useNotesListFiltering.sortItems
    merged.sort((a, b) => {
      // Pinned items always first
      if (a.item.pinned !== b.item.pinned) return a.item.pinned ? -1 : 1;

      switch (sortOption) {
        case 'modified-desc':
          return b.item.modified - a.item.modified;
        case 'modified-asc':
          return a.item.modified - b.item.modified;
        case 'created-desc':
          return b.item.created - a.item.created;
        case 'created-asc':
          return a.item.created - b.item.created;
        case 'title-asc':
          return a.item.title.localeCompare(b.item.title, undefined, { sensitivity: 'base' });
        case 'title-desc':
          return b.item.title.localeCompare(a.item.title, undefined, { sensitivity: 'base' });
        case 'manual': {
          const aPos = (a.item as Record<string, unknown>)['folderListPosition'] as
            string | null | undefined;
          const bPos = (b.item as Record<string, unknown>)['folderListPosition'] as
            string | null | undefined;
          if (aPos && bPos) return aPos.localeCompare(bPos);
          if (aPos && !bPos) return -1;
          if (!aPos && bPos) return 1;
          return b.item.modified - a.item.modified;
        }
        default:
          return b.item.modified - a.item.modified;
      }
    });
    return merged;
  }, [displayedNotes, displayedTasks, viewFilter, isSpecial, sortOption]);

  // Reorder hover handler for folder-view notes (visual only — no IPC).
  // Uses ID-based lookup instead of index mutation.
  const handleNoteReorder = useCallback(
    (dragId: string, hoverId: string) => {
      const items = [...(reorderedNotesRef.current ?? filteredNotesRef.current)];
      const dragIdx = items.findIndex((n) => n.id === dragId);
      if (dragIdx === -1) return;
      const [dragged] = items.splice(dragIdx, 1);
      if (!dragged) return;
      const hoverIdx = items.findIndex((n) => n.id === hoverId);
      if (hoverIdx === -1) return;
      items.splice(hoverIdx, 0, dragged);
      setReorderedNotes(items);
      noteReorderInProgressRef.current = true;
    },
    [] // Stable — reads from refs
  );

  // Reorder drop handler for folder-view notes (persist via IPC).
  // Uses calculateReorderPositions for on-demand neighbor position assignment.
  const handleNoteReorderEnd = useCallback(
    (itemId: string | null) => {
      // null = drag was handled by another drop target (e.g. folder move).
      // Reset optimistic state so the list refreshes.
      if (!itemId) {
        noteReorderInProgressRef.current = false;
        setReorderedNotes(null);
        return;
      }

      // No reorder happened (item dropped in place) — nothing to persist
      if (!noteReorderInProgressRef.current) return;

      const items = reorderedNotesRef.current ?? filteredNotesRef.current;
      const idx = items.findIndex((n) => n.id === itemId);
      if (idx === -1) {
        noteReorderInProgressRef.current = false;
        setReorderedNotes(null);
        return;
      }

      const { dragPosition, neighborUpdates } = calculateReorderPositions(items, idx);

      // Update local state with all new positions (drag + neighbors)
      const updatedItems = [...items];
      for (const { index, position } of neighborUpdates) {
        const item = updatedItems[index]!;
        updatedItems[index] = { ...item, folderListPosition: position };
      }
      updatedItems[idx] = { ...updatedItems[idx]!, folderListPosition: dragPosition };
      setReorderedNotes(updatedItems);

      // Persist all positions via IPC
      for (const { index, position } of neighborUpdates) {
        void window.electronAPI.note.updateFolderListPosition(items[index]!.id, position);
      }

      pendingNotePositionRef.current = { itemId, position: dragPosition };
      void window.electronAPI.note.updateFolderListPosition(itemId, dragPosition).catch(() => {
        pendingNotePositionRef.current = null;
        noteReorderInProgressRef.current = false;
      });
    },
    [] // Stable — reads from refs
  );

  // Reorder hover handler for folder-view tasks (visual only — no IPC).
  // Uses ID-based lookup instead of index mutation.
  const handleTaskReorder = useCallback(
    (dragId: string, hoverId: string) => {
      const items = [...(reorderedTasksRef.current ?? filteredTasksRef.current)];
      const dragIdx = items.findIndex((t) => t.id === dragId);
      if (dragIdx === -1) return;
      const [dragged] = items.splice(dragIdx, 1);
      if (!dragged) return;
      const hoverIdx = items.findIndex((t) => t.id === hoverId);
      if (hoverIdx === -1) return;
      items.splice(hoverIdx, 0, dragged);
      setReorderedTasks(items);
      taskReorderInProgressRef.current = true;
    },
    [] // Stable — reads from refs
  );

  // Reorder drop handler for folder-view tasks (persist via IPC).
  // Uses calculateReorderPositions for on-demand neighbor position assignment.
  const handleTaskReorderEnd = useCallback(
    (itemId: string | null) => {
      // null = drag was handled by another drop target (e.g. folder move).
      if (!itemId) {
        taskReorderInProgressRef.current = false;
        setReorderedTasks(null);
        return;
      }

      // No reorder happened (item dropped in place) — nothing to persist
      if (!taskReorderInProgressRef.current) return;

      const items = reorderedTasksRef.current ?? filteredTasksRef.current;
      const idx = items.findIndex((t) => t.id === itemId);
      if (idx === -1) {
        taskReorderInProgressRef.current = false;
        setReorderedTasks(null);
        return;
      }

      const { dragPosition, neighborUpdates } = calculateReorderPositions(items, idx);

      // Update local state with all new positions (drag + neighbors)
      const updatedItems = [...items];
      for (const { index, position } of neighborUpdates) {
        const item = updatedItems[index]!;
        updatedItems[index] = { ...item, folderListPosition: position };
      }
      updatedItems[idx] = { ...updatedItems[idx]!, folderListPosition: dragPosition };
      setReorderedTasks(updatedItems);

      // Persist all positions via IPC
      for (const { index, position } of neighborUpdates) {
        void window.electronAPI.task.update(items[index]!.id, { folderListPosition: position });
      }

      pendingTaskPositionRef.current = { itemId, position: dragPosition };
      void window.electronAPI.task
        .update(itemId, { folderListPosition: dragPosition })
        .catch(() => {
          pendingTaskPositionRef.current = null;
          taskReorderInProgressRef.current = false;
        });
    },
    [] // Stable — reads from refs
  );

  // Use notes data hook for fetching and searching
  const {
    loading,
    error,
    setError,
    performSearch,
    fetchNotes,
    handleSearchChange,
    handleClearSearch,
  } = useNotesData({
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
  });

  // Use selection hook for note multi-select
  const {
    selectedNoteIds,
    setSelectedNoteIds,
    lastSelectedIndexRef,
    handleNoteClick: rawHandleNoteClick,
    clearSelection: clearNoteSelection,
  } = useNotesListSelection({
    notes: filteredNotes, // Use filtered notes for correct range selection
    onNoteSelect: onNoteSelect,
    selectedFolderId,
  });

  // Use selection hook for task multi-select
  const {
    selectedTaskIds,
    setSelectedTaskIds,
    lastSelectedIndexRef: lastSelectedTaskIndexRef,
    handleTaskClick: rawHandleTaskMultiClick,
    clearSelection: clearTaskSelection,
  } = useTasksListSelection({
    tasks: filteredTasks,
    onTaskSelect: (taskId: string) => {
      // Normal task click: clear note selection and select the task
      onNoteSelect(null);
      clearNoteSelection();
      onTaskSelect?.(taskId);
    },
    selectedFolderId,
  });

  // Wrapped note click: also clears task selection
  const handleNoteClick = useCallback(
    (noteId: string, index: number, event: React.MouseEvent) => {
      clearTaskSelection();
      rawHandleNoteClick(noteId, index, event);
    },
    [clearTaskSelection, rawHandleNoteClick]
  );

  // Double-click on note/task: open minimal layout as a tab or window per openIn preference
  const handleNoteDoubleClick = useCallback(
    (noteId: string) => {
      onNoteSelect(noteId);
      void openNoteCard(noteId);
    },
    [onNoteSelect]
  );

  const handleTaskDoubleClick = useCallback((taskId: string) => {
    void openTaskCard(taskId);
  }, []);

  // Convenience: clear all selection (notes + tasks)
  const clearSelection = useCallback(() => {
    clearNoteSelection();
    clearTaskSelection();
  }, [clearNoteSelection, clearTaskSelection]);

  // Compute simplified entries for intermixed selection (smart folder + intermixed views)
  const intermixedEntries = useMemo((): IntermixedEntry[] => {
    if (isSmartFolderView) {
      return displayedSmartFolderItems.map((item) => ({
        type: item.itemType,
        id: item.id,
      }));
    }
    if (viewFilter === 'all' && !isSpecial) {
      return intermixedItems.map((entry) => ({
        type: entry.type,
        id: entry.item.id,
      }));
    }
    return [];
  }, [isSmartFolderView, displayedSmartFolderItems, viewFilter, isSpecial, intermixedItems]);

  // Use intermixed selection for cross-type shift-click in mixed views
  const { handleClick: handleIntermixedClick } = useIntermixedSelection({
    items: intermixedEntries,
    setSelectedNoteIds,
    setSelectedTaskIds,
    onNoteSelect,
    onTaskSelect: (taskId: string) => {
      onTaskSelect?.(taskId);
    },
    selectedFolderId,
  });

  // Use task context menu hook
  const {
    taskContextMenu,
    handleTaskContextMenu,
    handleTaskContextMenuClose,
    handleTogglePinFromMenu: handleToggleTaskPinFromMenu,
    handleDuplicateTaskFromMenu,
    handleOpenInNewWindowFromTaskMenu,
    handleOpenInNewTabFromTaskMenu,
    handleCopyTaskSlug,
    handleCopyTaskLink,
    taskDeleteDialogOpen,
    handleDeleteTaskFromMenu,
    handleConfirmTaskDelete,
    handleCancelTaskDelete,
    taskMoveDialogOpen,
    taskToMove,
    availableFolders,
    handleMoveTaskFromMenu,
    handleConfirmTaskMoveWithFolder,
    handleCancelTaskMove,
    taskMoveToProjectDialogOpen,
    taskToMoveToProject,
    handleMoveTaskToProjectFromMenu,
    handleCloseMoveToProjectDialog,
  } = useTaskContextMenu({
    tasks,
    setError,
    selectedTaskIds,
    setSelectedTaskIds,
    onTaskSelect: (taskId: string) => {
      onNoteSelect(null);
      clearNoteSelection();
      onTaskSelect?.(taskId);
    },
  });

  // Export progress dialog state
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const [isExporting, setIsExporting] = useState(false);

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
    moveDialogOpen,
    moveFolders,
    movePreSelectedSdId,
    movePreSelectedFolderId,
    handleMoveToFromMenu,
    handleConfirmMove,
    handleCancelMove,
    crossSDConfirmOpen,
    handleConfirmCrossSDMove,
    handleCancelCrossSDMove,
    handleOpenInNewWindowFromMenu,
    handleOpenInNewTabFromMenu,
    handleCopyNoteId,
    handleCopyNoteLink,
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
      const noteId = await window.electronAPI.note.create(activeSdId, folderId, '');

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
  }, [creating, selectedFolderId, onNoteSelect, fetchNotes, activeSdId, onNoteCreated, setError]);

  // Listen for notecove:createNote event (triggered by Cmd+N menu shortcut)
  useEffect(() => {
    const handler = (): void => {
      void handleCreateNote();
    };
    window.addEventListener('notecove:createNote', handler);
    return () => {
      window.removeEventListener('notecove:createNote', handler);
    };
  }, [handleCreateNote]);

  // Load search query on mount (selectedFolderId is passed as prop)
  useEffect(() => {
    void loadSearchQuery();
  }, [loadSearchQuery]);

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

  // NOTE: We intentionally DON'T clear the selected note when changing folders
  // This allows users to browse folders while keeping their current note open in the editor
  // The notes list will update to show notes in the new folder, but the editor stays put

  // Listen for note updates from other windows via hook
  useNoteEvents({
    selectedFolderId,
    fetchNotes,
    performSearch,
    setNotes,
    setSelectedNoteIds,
    lastSelectedIndexRef,
    isSearchingRef,
    searchQueryRef,
    searchTimeoutRef,
  });

  // Keep task search results live during an active search (GH #66) — the non-search
  // task list already live-updates via useTasks.ts, but the unified search list has no
  // equivalent wiring.
  useTaskSearchEvents({
    performSearch,
    isSearchingRef,
    searchQueryRef,
  });

  // Report visible notes to main process for polling group prioritization
  // This helps the sync system prioritize notes that are visible in any window's notes list
  useEffect(() => {
    const visibleNotes = notes.map((note) => ({
      noteId: note.id,
      sdId: note.sdId,
    }));
    reportVisibleNotes(visibleNotes);
  }, [notes, reportVisibleNotes]);

  // Report visible tasks to main process for polling group prioritization
  useEffect(() => {
    const visibleTasks = filteredTasks.map((task) => ({
      taskId: task.id,
      sdId: task.sdId,
    }));
    reportVisibleTasks(visibleTasks);
  }, [filteredTasks, reportVisibleTasks]);

  // Handle export trigger from app menu
  useEffect(() => {
    if (!exportTrigger) return;

    // DOCX export: handled by main process IPC (no progress dialog needed)
    if (exportTrigger === 'selected-docx') {
      const noteIdsToExport =
        selectedNoteIds.size > 0
          ? Array.from(selectedNoteIds)
          : selectedNoteId
            ? [selectedNoteId]
            : [];

      if (noteIdsToExport.length === 0) {
        console.log('[Export] No notes selected for DOCX export');
        onExportComplete?.();
        return;
      }

      void window.electronAPI.export
        .notesToDocx(noteIdsToExport)
        .then((result) => {
          if (result && !result.success) {
            console.error('[Export] DOCX export errors:', result.errors);
          }
        })
        .finally(() => {
          onExportComplete?.();
        });
      return;
    }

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
  }, [exportTrigger, selectedNoteIds, selectedNoteId, activeSdId, onExportComplete, setError]);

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
  }, [contextMenu, handleContextMenuClose, selectedNoteIds, notes, setError]);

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

  // ---------------------------------------------------------------------------
  // Virtual list setup
  // ---------------------------------------------------------------------------

  // Scroll container ref — passed to useVirtualizer + useAutoScrollOnDrag
  const listContainerRef = useRef<HTMLDivElement>(null);

  const virtualEntries = useMemo((): VEntry[] => {
    if (isSmartFolderView) {
      if (smartFolderLoading || displayedSmartFolderItems.length === 0) return [];
      return displayedSmartFolderItems.map((item, sidx) =>
        item.itemType === 'note'
          ? { k: 'smart-note' as const, item, sidx }
          : { k: 'smart-task' as const, item, sidx }
      );
    }
    // Non-smart: gated by loading/error at render time; return [] while loading
    if ((loading || tasksLoading) && filteredNotes.length === 0 && filteredTasks.length === 0) {
      return [];
    }
    if (error) return [];

    if (viewFilter === 'all' && !isSpecial) {
      return intermixedItems.map((entry, midx) =>
        entry.type === 'note'
          ? { k: 'mixed-note' as const, note: entry.item, midx }
          : { k: 'mixed-task' as const, task: entry.item, midx }
      );
    }
    if (viewFilter === 'notes') {
      return displayedNotes.map((note, idx) => ({ k: 'note' as const, note, idx }));
    }
    if (viewFilter === 'tasks' && !isSpecial) {
      return displayedTasks.map((task, idx) => ({ k: 'task' as const, task, idx }));
    }
    // Special folders (all-notes, recently-deleted): notes only
    if (viewFilter === 'all' && isSpecial) {
      return displayedNotes.map((note, idx) => ({ k: 'note' as const, note, idx }));
    }
    return [];
  }, [
    isSmartFolderView,
    smartFolderLoading,
    displayedSmartFolderItems,
    loading,
    tasksLoading,
    filteredNotes,
    filteredTasks,
    error,
    viewFilter,
    isSpecial,
    intermixedItems,
    displayedNotes,
    displayedTasks,
  ]);

  const virtualizer = useVirtualizer({
    count: virtualEntries.length,
    getScrollElement: () => listContainerRef.current,
    getItemKey: (index) => getVirtualEntryKey(virtualEntries[index], index),
    estimateSize: () => 90,
    overscan: 5,
    // Provide a large initial rect so items render before the ResizeObserver
    // fires — this ensures tests (JSDOM, 0px container) still see all items,
    // and eliminates the flash-of-empty in production on first mount.
    initialRect: { width: 800, height: 10000 },
  });

  // Auto-scroll the notes list when user drags an item near the top/bottom edge
  useAutoScrollOnDrag(listContainerRef);

  // Lazy tag loading: derive IDs from currently-rendered virtual items only.
  // The IPC batch is proportional to the visible window (~15 items) rather than
  // the full list (100+ items). useNoteTags serialises the ID list internally
  // so it won't refetch unless the visible set actually changes.
  const visibleItemIds = virtualizer.getVirtualItems().map((vItem) => {
    const entry = virtualEntries[vItem.index];
    if (!entry) return null;
    switch (entry.k) {
      case 'note':
      case 'mixed-note':
        return entry.note.id;
      case 'task':
      case 'mixed-task':
        return entry.task.id;
      case 'smart-note':
      case 'smart-task':
        return entry.item.id;
      default:
        return null;
    }
  });
  const tagsMap = useNoteTags(visibleItemIds.filter((id): id is string => id !== null));

  // Render a single virtual entry. Defined here (not in JSX) to keep the render
  // loop readable; still captures component state/handlers via closure.
  const renderEntry = (entry: VEntry): React.ReactNode => {
    switch (entry.k) {
      case 'smart-note': {
        const { item, sidx } = entry;
        return (
          <DraggableNoteItem
            note={{
              id: item.id,
              title: item.title,
              sdId: item.sdId,
              folderId: item.folderId,
              created: item.created,
              modified: item.modified,
              deleted: item.deleted,
              pinned: item.pinned,
              contentPreview: item.contentPreview,
              contentText: '',
            }}
            isMultiSelected={selectedNoteIds.has(item.id)}
            isSingleSelected={selectedNoteId === item.id}
            selectedNoteIds={selectedNoteIds}
            onClick={(event) => {
              handleIntermixedClick('note', item.id, sidx, event);
            }}
            onContextMenu={(e) => {
              handleContextMenu(e, item.id);
            }}
            onDoubleClick={() => handleNoteDoubleClick(item.id)}
            truncatePreview={truncatePreview}
            formatDate={formatDate}
            folderPath={getNoteFolderPath(item.folderId, item.sdId)}
            {...(tagsMap[item.id] && { tags: tagsMap[item.id] })}
          />
        );
      }
      case 'smart-task': {
        const { item, sidx } = entry;
        return (
          <Box sx={{ px: 1, py: 0.5 }}>
            <DraggableTaskCard
              task={{
                id: item.id,
                title: item.title,
                sdId: item.sdId,
                folderId: item.folderId,
                projectSlugPrefix: item.projectSlugPrefix || '',
                slug: formatTaskSlug(item.projectSlugPrefix || '', item.id, 3),
                stateId: item.stateId || '',
                stateName: item.stateName || '',
                stateColor: item.stateColor || '#999',
                priority: item.priority || 3,
                typeNames: item.typeNames ?? [],
                hasUncompletedBlockers: item.hasUncompletedBlockers || false,
                childCount: item.childCount || 0,
                modified: item.modified,
                isTerminal: item.isTerminal || false,
                pinned: item.pinned,
                hasDescription: (item.contentPreview || '').trim() !== '',
                folderPath: getNoteFolderPath(item.folderId, item.sdId),
                ...(tagsMap[item.id] && { tags: tagsMap[item.id] }),
              }}
              selected={selectedTaskId === item.id}
              isMultiSelected={selectedTaskIds.has(item.id)}
              selectedTaskIds={selectedTaskIds}
              onClick={(event) => {
                handleIntermixedClick('task', item.id, sidx, event);
              }}
              onContextMenu={(e) => {
                handleTaskContextMenu(e, item.id);
              }}
              onDoubleClick={() => handleTaskDoubleClick(item.id)}
            />
          </Box>
        );
      }
      case 'mixed-note': {
        const { note, midx } = entry;
        return (
          <DraggableNoteItem
            note={note}
            isMultiSelected={selectedNoteIds.has(note.id)}
            isSingleSelected={selectedNoteId === note.id}
            selectedNoteIds={selectedNoteIds}
            onClick={(event) => {
              handleIntermixedClick('note', note.id, midx, event);
            }}
            onContextMenu={(e) => {
              handleContextMenu(e, note.id);
            }}
            onDoubleClick={() => handleNoteDoubleClick(note.id)}
            truncatePreview={truncatePreview}
            formatDate={formatDate}
            folderPath={getNoteFolderPath(note.folderId, note.sdId)}
            {...(tagsMap[note.id] && { tags: tagsMap[note.id] })}
            isManualSort={isFolderManualSort}
            onReorder={handleNoteReorder}
            onReorderEnd={handleNoteReorderEnd}
          />
        );
      }
      case 'mixed-task': {
        const { task, midx: _midx } = entry;
        return (
          <Box sx={{ px: 1, py: 0.5 }}>
            <DraggableTaskCard
              task={{
                ...task,
                sdId: task.sdId,
                folderId: task.folderId,
                hasDescription: (task.contentPreview || '').trim() !== '',
                folderPath: getNoteFolderPath(task.folderId, task.sdId),
                ...(tagsMap[task.id] && { tags: tagsMap[task.id] }),
              }}
              selected={selectedTaskId === task.id}
              isMultiSelected={selectedTaskIds.has(task.id)}
              selectedTaskIds={selectedTaskIds}
              onClick={(event) => {
                handleIntermixedClick('task', task.id, _midx, event);
              }}
              onContextMenu={(e) => {
                handleTaskContextMenu(e, task.id);
              }}
              onDoubleClick={() => handleTaskDoubleClick(task.id)}
              isManualSort={isFolderManualSort}
              onReorder={handleTaskReorder}
              onReorderEnd={handleTaskReorderEnd}
            />
          </Box>
        );
      }
      case 'note': {
        const { note, idx } = entry;
        return (
          <DraggableNoteItem
            note={note}
            isMultiSelected={selectedNoteIds.has(note.id)}
            isSingleSelected={selectedNoteId === note.id}
            selectedNoteIds={selectedNoteIds}
            onClick={(event) => {
              handleNoteClick(note.id, idx, event);
            }}
            onContextMenu={(e) => {
              handleContextMenu(e, note.id);
            }}
            onDoubleClick={() => handleNoteDoubleClick(note.id)}
            truncatePreview={truncatePreview}
            formatDate={formatDate}
            folderPath={getNoteFolderPath(note.folderId, note.sdId)}
            {...(tagsMap[note.id] && { tags: tagsMap[note.id] })}
            isManualSort={isFolderManualSort}
            onReorder={handleNoteReorder}
            onReorderEnd={handleNoteReorderEnd}
          />
        );
      }
      case 'task': {
        const { task, idx } = entry;
        return (
          <Box sx={{ px: 1, py: 0.5 }}>
            <DraggableTaskCard
              task={{
                ...task,
                sdId: task.sdId,
                folderId: task.folderId,
                hasDescription: (task.contentPreview || '').trim() !== '',
                folderPath: getNoteFolderPath(task.folderId, task.sdId),
                ...(tagsMap[task.id] && { tags: tagsMap[task.id] }),
              }}
              selected={selectedTaskId === task.id}
              isMultiSelected={selectedTaskIds.has(task.id)}
              selectedTaskIds={selectedTaskIds}
              onClick={(event) => {
                rawHandleTaskMultiClick(task.id, idx, event);
              }}
              onContextMenu={(e) => {
                handleTaskContextMenu(e, task.id);
              }}
              onDoubleClick={() => handleTaskDoubleClick(task.id)}
              isManualSort={isFolderManualSort}
              onReorder={handleTaskReorder}
              onReorderEnd={handleTaskReorderEnd}
            />
          </Box>
        );
      }
    }
  };

  return (
    <Box sx={{ height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
      {/* Header */}
      {isSmartFolderView && smartFolderMetadata ? (
        <NotesListPanelHeader
          filteredNotesCount={displayedSmartFolderItems.filter((i) => i.itemType === 'note').length}
          filteredTasksCount={displayedSmartFolderItems.filter((i) => i.itemType === 'task').length}
          isSpecialFolder={false}
          isSmartFolder={true}
          viewFilter={viewFilter}
          dateFilter={dateFilter}
          sortOption={sortOption}
          searchQuery={searchQuery}
          creating={false}
          searchInputRef={searchInputRef}
          onViewFilterChange={setViewFilter}
          onDateFilterChange={setDateFilter}
          onSortOptionChange={setSortOption}
          onSearchChange={handleSearchChange}
          onClearSearch={handleClearSearch}
          onCreateNote={() => {}}
          onCreateTask={() => {}}
          {...(onOpenAdvancedSearch ? { onOpenAdvancedSearch } : {})}
        />
      ) : (
        <NotesListPanelHeader
          filteredNotesCount={filteredNotes.length}
          filteredTasksCount={filteredTasks.length}
          isSpecialFolder={isSpecial}
          viewFilter={viewFilter}
          dateFilter={dateFilter}
          sortOption={sortOption}
          searchQuery={searchQuery}
          creating={creating}
          searchInputRef={searchInputRef}
          onViewFilterChange={setViewFilter}
          onDateFilterChange={setDateFilter}
          onSortOptionChange={setSortOption}
          onSearchChange={handleSearchChange}
          onClearSearch={handleClearSearch}
          onCreateNote={() => void handleCreateNote()}
          onCreateTask={() => setShowCreateTaskDialog(true)}
          {...(onOpenAdvancedSearch ? { onOpenAdvancedSearch } : {})}
        />
      )}

      {/* Note Multi-select Badge */}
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

      {/* Task Multi-select Badge */}
      {selectedTaskIds.size > 0 && (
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
            {selectedTaskIds.size} {selectedTaskIds.size === 1 ? 'task' : 'tasks'} selected
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={() => {
              setSelectedTaskIds(new Set());
              lastSelectedTaskIndexRef.current = -1;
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

      <LiveAnnouncement
        data-testid="notes-list-announcement"
        message={
          !isSearching || loading || tasksLoading
            ? ''
            : filteredNotes.length + filteredTasks.length === 0
              ? 'No results'
              : `${filteredNotes.length + filteredTasks.length} ${filteredNotes.length + filteredTasks.length === 1 ? 'result' : 'results'}`
        }
      />

      {/* Notes and Tasks List or Status */}
      <Box ref={listContainerRef} sx={{ flexGrow: 1, overflow: 'auto' }} data-testid="notes-list">
        {virtualEntries.length === 0 ? (
          // Empty / loading / error states
          <Box sx={{ padding: 2 }}>
            {error && !isSmartFolderView ? (
              <Typography variant="body2" color="error">
                Error: {error}
              </Typography>
            ) : (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                {isSmartFolderView
                  ? smartFolderLoading
                    ? 'Loading...'
                    : 'No items match this smart folder\u2019s filters'
                  : (loading || tasksLoading) &&
                      filteredNotes.length === 0 &&
                      filteredTasks.length === 0
                    ? 'Loading...'
                    : viewFilter === 'tasks' && !isSpecial
                      ? dateFilter !== 'any'
                        ? 'No tasks match the date filter'
                        : 'No tasks in this folder'
                      : viewFilter === 'notes'
                        ? isSearching
                          ? 'No results found'
                          : dateFilter !== 'any'
                            ? 'No notes match the date filter'
                            : 'No notes in this folder'
                        : isSearching
                          ? 'No results found'
                          : dateFilter !== 'any'
                            ? 'No items match the date filter'
                            : 'No items in this folder'}
              </Typography>
            )}
          </Box>
        ) : (
          // Virtualized item list — one absolute-positioned row per virtual item
          <div
            role="list"
            aria-label="Notes and tasks"
            style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}
          >
            {virtualizer.getVirtualItems().map((vItem) => {
              const entry = virtualEntries[vItem.index];
              if (!entry) return null;
              return (
                <div
                  key={vItem.key}
                  role="presentation"
                  data-index={vItem.index}
                  ref={(el) => {
                    virtualizer.measureElement(el);
                    // Only the visible window is in the DOM, so tell assistive tech the real list
                    // size and position (WCAG 1.3.1). Rows render their own listitem element.
                    el?.querySelector<HTMLElement>('li, [role="listitem"]')?.setAttribute(
                      'aria-setsize',
                      String(virtualEntries.length)
                    );
                    el?.querySelector<HTMLElement>('li, [role="listitem"]')?.setAttribute(
                      'aria-posinset',
                      String(vItem.index + 1)
                    );
                  }}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  {renderEntry(entry)}
                </div>
              );
            })}
          </div>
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
        onTogglePin={handleTogglePinFromMenu}
        onDuplicate={handleDuplicateFromMenu}
        onDuplicateTo={() => void handleDuplicateToFromMenu()}
        onMoveTo={() => void handleMoveToFromMenu()}
        onDelete={handleDeleteFromMenu}
        onExport={() => void handleExportFromMenu()}
        onOpenInNewWindow={handleOpenInNewWindowFromMenu}
        onOpenInNewTab={handleOpenInNewTabFromMenu}
        onCopyId={() => void handleCopyNoteId()}
        onCopyLink={() => void handleCopyNoteLink()}
      />

      <TaskContextMenu
        open={taskContextMenu !== null}
        mouseX={taskContextMenu?.mouseX ?? 0}
        mouseY={taskContextMenu?.mouseY ?? 0}
        isPinned={tasks.find((t) => t.id === taskContextMenu?.taskId)?.pinned ?? false}
        selectedCount={selectedTaskIds.size}
        onClose={handleTaskContextMenuClose}
        onTogglePin={handleToggleTaskPinFromMenu}
        onDuplicate={handleDuplicateTaskFromMenu}
        onMoveTo={() => void handleMoveTaskFromMenu()}
        onMoveToProject={handleMoveTaskToProjectFromMenu}
        onDelete={handleDeleteTaskFromMenu}
        onOpenInNewWindow={handleOpenInNewWindowFromTaskMenu}
        onOpenInNewTab={handleOpenInNewTabFromTaskMenu}
        onCopySlug={() => void handleCopyTaskSlug()}
        onCopyLink={() => void handleCopyTaskLink()}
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
        taskCount={selectedTaskIds.size}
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

      {/* Cross-SD Move Confirmation Dialog */}
      <Dialog open={crossSDConfirmOpen} onClose={handleCancelCrossSDMove} maxWidth="xs" fullWidth>
        <DialogTitle>Move to Different Storage Directory?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Moving to a different Storage Directory will create a new copy of{' '}
            {selectedNoteIds.size > 1 ? `these ${selectedNoteIds.size} notes` : 'this note'} in the
            target location. The original {selectedNoteIds.size > 1 ? 'notes' : 'note'} will be
            moved to Recently Deleted.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCancelCrossSDMove}>Cancel</Button>
          <Button
            onClick={() => void handleConfirmCrossSDMove()}
            variant="contained"
            color="warning"
          >
            Move Anyway
          </Button>
        </DialogActions>
      </Dialog>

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

      {/* Task Move to Folder Dialog — uses FolderPickerDialog tree widget */}
      {(() => {
        const taskToMoveObj = tasks.find((t) => t.id === taskToMove);
        // Only show folders from the task's SD (no cross-SD moves for tasks)
        const taskSdFolders = availableFolders.filter((sd) => sd.sdId === taskToMoveObj?.sdId);
        const taskCount = selectedTaskIds.size;
        return (
          <FolderPickerDialog
            open={taskMoveDialogOpen}
            title={taskCount > 0 ? `Move ${taskCount} Tasks to Folder` : 'Move Task to Folder'}
            confirmLabel="Move"
            folders={taskSdFolders}
            preSelectedSdId={taskToMoveObj?.sdId}
            preSelectedFolderId={taskToMoveObj?.folderId ?? null}
            onClose={handleCancelTaskMove}
            onConfirm={(sdId, folderId) => void handleConfirmTaskMoveWithFolder(sdId, folderId)}
          />
        );
      })()}

      {/* Move to Project Dialog */}
      {taskMoveToProjectDialogOpen &&
        taskToMoveToProject &&
        (() => {
          const moveTask = tasks.find((t) => t.id === taskToMoveToProject);
          if (!moveTask) return null;
          return (
            <MoveToProjectDialog
              open={taskMoveToProjectDialogOpen}
              task={moveTask}
              currentProject={null}
              onClose={handleCloseMoveToProjectDialog}
              onMoved={() => {
                handleCloseMoveToProjectDialog();
                refreshFolderTasks();
                setSelectedTaskIds(new Set());
              }}
              additionalTaskIds={
                selectedTaskIds.size > 0
                  ? Array.from(selectedTaskIds).filter((id) => id !== moveTask.id)
                  : []
              }
            />
          );
        })()}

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
