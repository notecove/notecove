/**
 * FolderTree Component
 *
 * Displays the hierarchical folder structure using @minoru/react-dnd-treeview.
 * Phase 2.4.4: Drag-and-drop reordering using battle-tested react-dnd library.
 */

import { type FC, useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Tooltip,
  InputBase,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import {
  EmptyTrashDialog,
  RenameFolderDialog,
  DeleteFolderDialog,
  SDRenameDialog,
  SDRenameSnackbar,
} from './FolderTreeDialogs';
import { FolderContextMenu, TrashContextMenu, SDContextMenu } from './FolderTreeContextMenus';
import { Tree, type NodeModel } from '@minoru/react-dnd-treeview';
import {
  type FolderData,
  type StorageDirectory,
  sortSDsByOrder,
  buildTreeNodes,
  buildMultiSDTreeNodes,
  filterTreeNodes,
  getFolderAndDescendantIds,
} from './FolderTreeUtils';
import { FolderPickerDialog } from '../FolderPickerDialog';
import { FolderTreeNode, FolderDragPreview, DropPlaceholder } from './FolderTreeNode';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import { useFolderDragDrop } from './hooks/useFolderDragDrop';
import { useFolderContextMenu } from './hooks/useFolderContextMenu';
import { useTrashContextMenu } from './hooks/useTrashContextMenu';
import { useSDContextMenu } from './hooks/useSDContextMenu';

// App state key for SD order (per-device, not synced)
const SD_ORDER_KEY = 'sdOrder';

interface FolderTreeProps {
  sdId?: string; // Optional - if not provided, shows all SDs
  selectedFolderId?: string | null;
  expandedFolderIds?: string[];
  onFolderSelect?: (folderId: string | null) => void;
  onExpandedChange?: (expandedIds: string[]) => void;
  refreshTrigger?: number;
  onRefresh?: () => void;
  activeSdId?: string; // For multi-SD mode, which SD is currently active
  onActiveSdChange?: (sdId: string) => void; // Callback when active SD changes
}

export const FolderTree: FC<FolderTreeProps> = ({
  sdId,
  selectedFolderId,
  expandedFolderIds = [],
  onFolderSelect,
  onExpandedChange,
  refreshTrigger = 0,
  onRefresh,
  activeSdId,
  onActiveSdChange,
}) => {
  const [folders, setFolders] = useState<FolderData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [rawTreeData, setRawTreeData] = useState<NodeModel[]>([]);
  const [allFolderIds, setAllFolderIds] = useState<string[]>([]); // For initial expansion
  const [remountCounter, setRemountCounter] = useState(0); // Force remount for expand/collapse all
  const isCollapsedAllRef = useRef(false); // Track if user clicked collapse all (ref for immediate access)
  const isProgrammaticChange = useRef(false); // Track if change is from expand/collapse all buttons
  const previousExpandedLength = useRef(0); // Track previous length to detect initial expansion
  const scrollContainerRef = useRef<HTMLDivElement>(null); // Ref to scroll container
  const savedScrollPosition = useRef<number>(0); // Save scroll position before remount
  const [pendingScrollFolderId, setPendingScrollFolderId] = useState<string | null>(null); // Folder to scroll into view after next render
  const hasLoadedRef = useRef(false); // Track if initial load is done (skip loading spinner on refresh)

  // Multi-SD mode state
  const [sds, setSds] = useState<StorageDirectory[]>([]);
  const [foldersBySd, setFoldersBySd] = useState<Map<string, FolderData[]>>(new Map());
  const isMultiSDMode = sdId === undefined;

  // Refs for event listeners that need current values without stale closures
  const allFlatFoldersRef = useRef<FolderData[]>([]);
  const expandedFolderIdsRef = useRef<string[]>(expandedFolderIds);
  const isMultiSDModeRef = useRef(isMultiSDMode);
  const onExpandedChangeRef = useRef(onExpandedChange);

  // Keep refs in sync with latest state for use in event listeners
  useEffect(() => {
    allFlatFoldersRef.current = isMultiSDMode ? Array.from(foldersBySd.values()).flat() : folders;
  }, [folders, foldersBySd, isMultiSDMode]);

  useEffect(() => {
    expandedFolderIdsRef.current = expandedFolderIds;
  }, [expandedFolderIds]);

  useEffect(() => {
    isMultiSDModeRef.current = isMultiSDMode;
  }, [isMultiSDMode]);

  useEffect(() => {
    onExpandedChangeRef.current = onExpandedChange;
  }, [onExpandedChange]);

  // Derive treeData from rawTreeData + activeSdId (decoration only, no IPC reload)
  const treeData = useMemo(() => {
    if (!isMultiSDMode || rawTreeData.length === 0) return rawTreeData;
    return rawTreeData.map((node) => {
      const data = node.data as { isSD?: boolean; sdId?: string } | undefined;
      if (data?.isSD && data.sdId) {
        return {
          ...node,
          data: { ...data, isActive: data.sdId === activeSdId },
        };
      }
      return node;
    });
  }, [rawTreeData, activeSdId, isMultiSDMode]);

  // Folder search state
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Focus the folder search box when the global shortcut fires.
  // Defer with setTimeout so the panel has time to expand before the focus attempt.
  // Use document.querySelector as the focus mechanism since InputBase's inputRef
  // may not be populated reliably across remounts.
  useEffect(() => {
    const handler = (): void => {
      setTimeout(() => {
        const el =
          searchInputRef.current ??
          document.querySelector<HTMLInputElement>('[aria-label="Filter folders"]');
        el?.focus();
        el?.select();
      }, 50);
    };
    window.addEventListener('notecove:focusFolderSearch', handler);
    return () => window.removeEventListener('notecove:focusFolderSearch', handler);
  }, []);

  // Listen for folder:selected events (e.g., from clicking folder link chips in the editor)
  // Clear search bar, expand ancestor folders, and scroll the selected folder into view
  useEffect(() => {
    return window.electronAPI.folder.onSelected((folderId) => {
      // Clear search so the target folder is not filtered out
      setSearchQuery('');

      // Walk up the parent chain to find all ancestor folder IDs
      const folderMap = new Map(allFlatFoldersRef.current.map((f) => [f.id, f]));
      const ancestorIds: string[] = [];
      let current = folderMap.get(folderId);

      // In multi-SD mode, include the SD node so it expands too
      if (isMultiSDModeRef.current && current?.sdId) {
        ancestorIds.push(`sd:${current.sdId}`);
      }

      while (current?.parentId) {
        ancestorIds.push(current.parentId);
        current = folderMap.get(current.parentId);
      }

      if (ancestorIds.length > 0) {
        const currentExpanded = expandedFolderIdsRef.current;
        const missing = ancestorIds.filter((id) => !currentExpanded.includes(id));
        if (missing.length > 0) {
          const newExpanded = [...currentExpanded, ...missing];
          // Exit "collapsed all" mode so the tree renders with the new expanded state
          isCollapsedAllRef.current = false;
          onExpandedChangeRef.current?.(newExpanded);
          // Force remount so the Tree re-initializes with the updated initialOpen list
          setRemountCounter((prev) => prev + 1);
        }
      }

      // Queue a scroll-into-view for after the next render (avoids fragile setTimeout)
      setPendingScrollFolderId(folderId);
    });
  }, []); // intentionally empty — uses refs for current values

  // Scroll the pending folder into view.
  // @minoru/react-dnd-treeview initialises its open-state via internal useState, so the
  // target node may not be in the DOM on the first post-render tick.  Poll on each animation
  // frame until the element appears (or we give up after ~500 ms).
  useEffect(() => {
    if (!pendingScrollFolderId) return;
    const folderId = pendingScrollFolderId;
    let rafId = 0;
    let attempts = 0;
    const MAX_ATTEMPTS = 30; // ~500 ms at 60 fps

    const tryScroll = () => {
      const el = document.querySelector(`[data-testid="folder-tree-node-${folderId}"]`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        setPendingScrollFolderId(null);
      } else if (attempts++ < MAX_ATTEMPTS) {
        rafId = requestAnimationFrame(tryScroll);
      } else {
        setPendingScrollFolderId(null); // give up
      }
    };

    rafId = requestAnimationFrame(tryScroll);
    return () => cancelAnimationFrame(rafId);
  }, [pendingScrollFolderId]);

  // Compute filtered tree data when search is active
  const { filteredTreeData, searchExpandedIds } = useMemo(() => {
    if (!searchQuery.trim()) {
      return { filteredTreeData: treeData, searchExpandedIds: null };
    }
    const result = filterTreeNodes(treeData, searchQuery);
    return { filteredTreeData: result.filtered, searchExpandedIds: result.expandedIds };
  }, [treeData, searchQuery]);

  // The tree data to actually render
  const effectiveTreeData = filteredTreeData;

  // Note count badges state
  const [noteCounts, setNoteCounts] = useState<Map<string, number>>(new Map());
  const [noteCountRefreshTrigger, setNoteCountRefreshTrigger] = useState(0);
  // Channel count badge refresh trigger (gh#131 Phase 4 UI rework)
  const [channelCountRefreshTrigger, setChannelCountRefreshTrigger] = useState(0);

  // Drag-and-drop handlers (extracted to hook)
  const {
    handleDrop,
    canDrag,
    canDrop,
    handleNoteDrop,
    handleTaskDrop,
    pendingCrossSDDrop,
    confirmCrossSDDrop,
    cancelCrossSDDrop,
  } = useFolderDragDrop({
    treeData,
    folders,
    sds,
    foldersBySd,
    isMultiSDMode,
    sdId,
    activeSdId,
    setTreeData: setRawTreeData,
    setSds,
    onRefresh,
    scrollContainerRef,
    savedScrollPosition,
  });

  // Force remount when expandedFolderIds changes significantly (initial load, expand all, or collapse all)
  useEffect(() => {
    // Remount when going from empty to populated (initial load)
    if (previousExpandedLength.current === 0 && expandedFolderIds.length > 0) {
      setRemountCounter((prev) => prev + 1);
    }
    // Remount when going from populated to empty (collapse all)
    if (
      previousExpandedLength.current > 0 &&
      expandedFolderIds.length === 0 &&
      isCollapsedAllRef.current
    ) {
      setRemountCounter((prev) => prev + 1);
    }
    // Remount when going from some to all (expand all) - check if it's a significant change
    if (
      previousExpandedLength.current > 0 &&
      previousExpandedLength.current < allFolderIds.length &&
      expandedFolderIds.length === allFolderIds.length &&
      !isCollapsedAllRef.current
    ) {
      setRemountCounter((prev) => prev + 1);
    }
    previousExpandedLength.current = expandedFolderIds.length;
  }, [expandedFolderIds, allFolderIds.length]);

  // Save scroll position before remount
  useEffect(() => {
    if (scrollContainerRef.current) {
      savedScrollPosition.current = scrollContainerRef.current.scrollTop;
    }
  }, [remountCounter]);

  // Restore scroll position after remount
  useEffect(() => {
    if (scrollContainerRef.current && savedScrollPosition.current > 0) {
      scrollContainerRef.current.scrollTop = savedScrollPosition.current;
    }
  }, [remountCounter, treeData]);

  // Trash context menu hook
  const {
    trashContextMenu,
    handleTrashContextMenu,
    handleCloseTrashContextMenu,
    trashNoteCount,
    trashTaskCount,
    emptyTrashDialog,
    handleEmptyTrashClick,
    handleEmptyTrashConfirm,
    handleEmptyTrashCancel,
  } = useTrashContextMenu();

  // Folder context menu hook
  const {
    contextMenu,
    handleContextMenu,
    handleCloseContextMenu,
    renameDialog,
    setRenameDialog,
    handleRenameClick,
    handleRenameConfirm,
    handleRenameCancel,
    deleteDialog,
    handleDeleteClick,
    handleDeleteConfirm,
    handleDeleteCancel,
    handleMoveToTopLevel,
    handleCopyFolderId,
    handleCopyFolderLink,
  } = useFolderContextMenu({
    folders,
    activeSdId,
    sds,
    onTrashContextMenu: handleTrashContextMenu,
  });

  // "Move to..." folder picker: the non-drag way to nest a folder (WCAG 2.5.7)
  const [moveFolderTarget, setMoveFolderTarget] = useState<FolderData | null>(null);

  const moveTargetSdFolders = moveFolderTarget
    ? allFlatFoldersRef.current.filter((f) => f.sdId === moveFolderTarget.sdId)
    : [];

  const handleMoveToClick = useCallback((): void => {
    const target = allFlatFoldersRef.current.find((f) => f.id === contextMenu?.folderId) ?? null;
    handleCloseContextMenu();
    setMoveFolderTarget(target);
  }, [contextMenu, handleCloseContextMenu]);

  const handleMoveFolderConfirm = useCallback(
    async (sdId: string, newParentId: string | null): Promise<void> => {
      const target = moveFolderTarget;
      setMoveFolderTarget(null);
      if (!target || sdId !== target.sdId) return;
      try {
        await window.electronAPI.folder.move(target.sdId, target.id, newParentId);
      } catch (err) {
        console.error('Failed to move folder:', err);
      }
    },
    [moveFolderTarget]
  );

  // SD context menu hook
  const {
    sdContextMenu,
    handleSdContextMenu,
    handleCloseSdContextMenu,
    sdRenameDialog,
    setSdRenameDialog,
    handleSdRenameClick,
    sdLockable,
    handleSdLockClick,
    handleSdRenameConfirm,
    handleSdRenameCancel,
    sdRenameSnackbar,
    handleSdRenameSnackbarClose,
  } = useSDContextMenu({ onRefresh });

  useEffect(() => {
    const loadData = async (): Promise<void> => {
      try {
        // Only show loading spinner on initial load — refreshes update data in-place
        // to preserve scroll position
        if (!hasLoadedRef.current) {
          setLoading(true);
        }
        setError(null);

        if (isMultiSDMode) {
          // Multi-SD mode: load all SDs and folders for each SD
          const [sdList, savedOrderJson] = await Promise.all([
            window.electronAPI.sd.list(),
            window.electronAPI.appState.get(SD_ORDER_KEY),
          ]);

          // Sort SDs by saved order (per-device setting)
          const savedOrder: string[] = savedOrderJson
            ? (JSON.parse(savedOrderJson) as string[])
            : [];
          const sortedSdList = sortSDsByOrder(sdList, savedOrder);
          setSds(sortedSdList);

          // Load folders for each SD
          const folderMap = new Map<string, FolderData[]>();
          await Promise.all(
            sortedSdList.map(async (sd) => {
              const folderList = await window.electronAPI.folder.list(sd.id);
              folderMap.set(sd.id, folderList);
            })
          );
          setFoldersBySd(folderMap);

          // Flatten all folders into single array for context menu operations
          const allFolders = Array.from(folderMap.values()).flat();
          setFolders(allFolders);

          // Build tree with SD sections (without activeSdId decoration — useMemo handles that)
          const nodes = buildMultiSDTreeNodes(sortedSdList, folderMap);
          setRawTreeData(nodes);

          // Set all folder IDs + SD IDs for expand all functionality
          const allFolderIds = allFolders.map((f) => f.id);
          const allIds = [...sortedSdList.map((s) => `sd:${s.id}`), ...allFolderIds];
          setAllFolderIds(allIds);

          // For default expansion: expand all folders for better discoverability
          // Users can collapse folders they don't need, and the state persists
          // Don't auto-expand if user explicitly clicked "Collapse All"
          if (expandedFolderIds.length === 0 && !isCollapsedAllRef.current) {
            // Only set default expansion if no saved state - expand everything
            // Call this synchronously so the Tree gets the right initialOpen on first render
            onExpandedChange?.(allIds);
          }

          // Also increment remount counter to ensure Tree re-renders with expanded state
          if (expandedFolderIds.length === 0 && allIds.length > 0 && !isCollapsedAllRef.current) {
            setRemountCounter((prev) => prev + 1);
          }
        } else {
          // Single SD mode: original behavior
          const folderList = await window.electronAPI.folder.list(sdId);
          setFolders(folderList);
          setRawTreeData(buildTreeNodes(folderList));

          // Set all folder IDs for initial expansion (start fully expanded)
          const folderIds = folderList.map((f) => f.id);
          setAllFolderIds(folderIds);

          // Expand all folders on first load (no saved state)
          // Don't auto-expand if user explicitly clicked "Collapse All"
          if (expandedFolderIds.length === 0 && !isCollapsedAllRef.current) {
            onExpandedChange?.(folderIds);
          }
        }
      } catch (err) {
        console.error('Failed to load data:', err);
        setError(err instanceof Error ? err.message : 'Failed to load folders');
      } finally {
        setLoading(false);
        hasLoadedRef.current = true;
      }
    };

    void loadData();

    // expandedFolderIds.length and onExpandedChange are intentionally excluded: they're only
    // used for initial expansion (when length === 0), and including them causes full IPC
    // reloads on every folder expand/collapse, resetting scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdId, refreshTrigger, isMultiSDMode]);

  // Auto-refresh note counts when notes change
  useEffect(() => {
    // Guard against tests where electronAPI might not be available

    if (!window.electronAPI?.note) {
      return;
    }

    const refreshCounts = (): void => {
      // Small delay to let database update, then trigger reload
      setTimeout(() => {
        setNoteCountRefreshTrigger((prev) => prev + 1);
      }, 500); // Delay to ensure DB write completes
    };

    // Subscribe to note events
    const unsubCreated = window.electronAPI.note.onCreated(refreshCounts);
    const unsubDeleted = window.electronAPI.note.onDeleted(refreshCounts);
    const unsubRestored = window.electronAPI.note.onRestored(refreshCounts);
    const unsubPermanentDeleted = window.electronAPI.note.onPermanentDeleted(refreshCounts);
    const unsubMoved = window.electronAPI.note.onMoved(refreshCounts);
    // Also refresh when notes are synced from other instances (may include folder changes)
    const unsubExternalUpdate = window.electronAPI.note.onExternalUpdate(refreshCounts);

    return () => {
      unsubCreated();
      unsubDeleted();
      unsubRestored();
      unsubPermanentDeleted();
      unsubMoved();
      unsubExternalUpdate();
    };
  }, []);

  // Auto-refresh the "Channels" badge count when channels change (gh#131 Phase 4 UI rework)
  useEffect(() => {
    if (!window.electronAPI?.chatChannel) {
      return;
    }

    const refreshChannelCounts = (): void => {
      setTimeout(() => {
        setChannelCountRefreshTrigger((prev) => prev + 1);
      }, 500);
    };

    const unsubCreated = window.electronAPI.chatChannel.onCreated(refreshChannelCounts);
    const unsubDeleted = window.electronAPI.chatChannel.onDeleted(refreshChannelCounts);
    const unsubRestored = window.electronAPI.chatChannel.onRestored(refreshChannelCounts);
    const unsubPermanentDeleted =
      window.electronAPI.chatChannel.onPermanentDeleted(refreshChannelCounts);

    return () => {
      unsubCreated();
      unsubDeleted();
      unsubRestored();
      unsubPermanentDeleted();
    };
  }, []);

  // Load note counts for badges
  useEffect(() => {
    const loadNoteCounts = async (): Promise<void> => {
      // Guard against tests where electronAPI might not be available
      const hasNoteApi = Boolean(window.electronAPI?.note);
      const hasChatChannelApi = Boolean(window.electronAPI?.chatChannel);

      if (!hasNoteApi && !hasChatChannelApi) {
        return;
      }

      if (!sds.length && !sdId) {
        return; // No SDs loaded yet
      }

      const counts = new Map<string, number>();

      if (isMultiSDMode) {
        // Multi-SD mode: load counts for each SD
        for (const sd of sds) {
          if (hasNoteApi) {
            try {
              // "All Notes" for this SD
              const allNotesCount = await window.electronAPI.note.getAllNotesCount(sd.id);
              counts.set(`all-notes:${sd.id}`, allNotesCount);

              // Recently Deleted for this SD
              const deletedCount = await window.electronAPI.note.getDeletedNoteCount(sd.id);
              counts.set(`recently-deleted:${sd.id}`, deletedCount);

              // Each folder in this SD
              const folders = foldersBySd.get(sd.id) ?? [];
              await Promise.all(
                folders.map(async (folder) => {
                  const count = await window.electronAPI.note.getCountForFolder(sd.id, folder.id);
                  counts.set(folder.id, count);
                })
              );
            } catch (err) {
              console.error(`Failed to load note counts for SD ${sd.id}:`, err);
            }
          }

          if (hasChatChannelApi) {
            try {
              const channelsForSd = await window.electronAPI.chatChannel.list(sd.id);
              counts.set(`channels:${sd.id}`, channelsForSd.length);
            } catch (err) {
              console.error(`Failed to load channel count for SD ${sd.id}:`, err);
            }
          }
        }
      } else if (sdId) {
        // Single SD mode
        if (hasNoteApi) {
          try {
            // "All Notes"
            const allNotesCount = await window.electronAPI.note.getAllNotesCount(sdId);
            counts.set('all-notes', allNotesCount);

            // Recently Deleted
            const deletedCount = await window.electronAPI.note.getDeletedNoteCount(sdId);
            counts.set('recently-deleted', deletedCount);

            // Each folder
            await Promise.all(
              folders.map(async (folder) => {
                const count = await window.electronAPI.note.getCountForFolder(sdId, folder.id);
                counts.set(folder.id, count);
              })
            );
          } catch (err) {
            console.error('Failed to load note counts:', err);
          }
        }

        if (hasChatChannelApi) {
          try {
            const channels = await window.electronAPI.chatChannel.list(sdId);
            counts.set('channels', channels.length);
          } catch (err) {
            console.error('Failed to load channel count:', err);
          }
        }
      }

      setNoteCounts(counts);
    };

    void loadNoteCounts();
  }, [
    folders,
    foldersBySd,
    sds,
    sdId,
    isMultiSDMode,
    refreshTrigger,
    noteCountRefreshTrigger,
    channelCountRefreshTrigger,
  ]);

  // Search handlers (must be before early returns to satisfy Rules of Hooks)
  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setRemountCounter((prev) => prev + 1);
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    setRemountCounter((prev) => prev + 1);
  }, []);

  const handleSearchKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClearSearch();
        searchInputRef.current?.blur();
      }
    },
    [handleClearSearch]
  );

  const isSearchActive = searchQuery.trim().length > 0;
  const noSearchResults = isSearchActive && effectiveTreeData.length === 0;

  if (loading) {
    return (
      <Box sx={{ padding: 2 }}>
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          Loading folders...
        </Typography>
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={{ padding: 2 }}>
        <Typography variant="body2" color="error">
          Error: {error}
        </Typography>
      </Box>
    );
  }

  // Handle tree item selection
  const handleSelect = (node: NodeModel): void => {
    const nodeId = String(node.id);
    const nodeData = node.data as { isSD?: boolean; sdId?: string; isSpecial?: boolean };

    console.log('[FolderTree] handleSelect called:', {
      nodeId,
      isSD: nodeData.isSD,
      sdId: nodeData.sdId,
      isMultiSDMode,
      hasOnActiveSdChange: !!onActiveSdChange,
    });

    // If clicking an SD header, toggle its expansion (don't activate it or change notes pane)
    if (nodeData.isSD) {
      console.log('[FolderTree] SD header clicked - toggling expansion');
      const isExpanded = expandedFolderIds.includes(nodeId);
      handleToggle(nodeId, !isExpanded);
      return;
    }

    // In multi-SD mode, track which SD this folder belongs to and update active SD
    if (isMultiSDMode && onActiveSdChange) {
      // Extract SD ID from the folder or special node
      let newActiveSdId: string | undefined;

      if (nodeId.includes(':')) {
        // Special nodes like "all-notes:sd-id" or "recently-deleted:sd-id"
        const parts = nodeId.split(':');
        newActiveSdId = parts[1];
      } else if (nodeData.sdId) {
        // Regular folder with sdId in data
        newActiveSdId = nodeData.sdId;
      }

      if (newActiveSdId && newActiveSdId !== activeSdId) {
        onActiveSdChange(newActiveSdId);
      }
    }

    onFolderSelect?.(nodeId);
  };

  // Handle expand/collapse
  const handleToggle = (nodeId: string | number, isOpen: boolean): void => {
    const id = String(nodeId);
    let newExpanded: string[];

    if (isOpen) {
      newExpanded = [...expandedFolderIds, id];
      // If user is expanding a node, exit "collapsed all" mode
      isCollapsedAllRef.current = false;
    } else {
      newExpanded = expandedFolderIds.filter((fid) => fid !== id);
    }

    onExpandedChange?.(newExpanded);
  };

  // Expand all folders
  const handleExpandAll = (): void => {
    isProgrammaticChange.current = true;
    isCollapsedAllRef.current = false;
    // Don't call setRemountCounter here - the useEffect will trigger remount
    // after the parent updates expandedFolderIds, ensuring the Tree gets the right props
    onExpandedChange?.(allFolderIds);
  };

  // Collapse all folders
  const handleCollapseAll = (): void => {
    isProgrammaticChange.current = true;
    isCollapsedAllRef.current = true;
    // Don't call setRemountCounter here - the useEffect will trigger remount
    // after the parent updates expandedFolderIds, ensuring the Tree gets the right props
    onExpandedChange?.([]);
  };

  // Determine if all folders are expanded (but not if user explicitly collapsed all)
  // allExpanded = true means show "Collapse All" button
  // allExpanded = false means show "Expand All" button
  // Simple logic: if isCollapsedAllRef is true, we're collapsed. Otherwise, we're expanded.
  // This is set by the Expand/Collapse All buttons and reset when user manually expands a folder.
  const allExpanded = !isCollapsedAllRef.current;

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Toolbar: Expand/Collapse + Search */}
      <Box
        sx={{
          px: 1,
          py: 0.5,
          borderBottom: 1,
          borderColor: 'divider',
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
        }}
      >
        <Tooltip title={allExpanded ? 'Collapse All' : 'Expand All'}>
          <IconButton size="small" onClick={allExpanded ? handleCollapseAll : handleExpandAll}>
            {allExpanded ? (
              <UnfoldLessIcon fontSize="small" />
            ) : (
              <UnfoldMoreIcon fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            bgcolor: 'action.hover',
            borderRadius: 1,
            px: 0.75,
            py: 0.25,
          }}
        >
          <SearchIcon sx={{ fontSize: 16, color: 'text.secondary', mr: 0.5 }} />
          <InputBase
            inputRef={searchInputRef}
            placeholder="Filter folders..."
            value={searchQuery}
            onChange={handleSearchChange}
            onKeyDown={handleSearchKeyDown}
            inputProps={{ 'aria-label': 'Filter folders' }}
            sx={{
              flex: 1,
              fontSize: '0.8125rem',
              '& input': { p: 0 },
            }}
          />
          {isSearchActive && (
            <IconButton size="small" onClick={handleClearSearch} sx={{ p: 0.25 }}>
              <ClearIcon sx={{ fontSize: 14 }} />
            </IconButton>
          )}
        </Box>
      </Box>

      {/* No results message */}
      {noSearchResults && (
        <Box sx={{ p: 2, textAlign: 'center' }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            No matching folders
          </Typography>
        </Box>
      )}

      {/* Tree Container */}
      <Box
        ref={scrollContainerRef}
        sx={{
          flex: 1,
          overflow: 'auto',
          display: noSearchResults ? 'none' : 'block',
          '& ul': {
            listStyleType: 'none',
            paddingLeft: 0,
            margin: 0,
          },
          '& li': {
            listStyleType: 'none',
          },
        }}
      >
        <Tree
          key={`tree-${remountCounter}`} // Force remount when expand/collapse all is clicked
          tree={effectiveTreeData}
          rootId={0}
          sort={false} // Disable library sorting - we pre-sort in buildTreeNodes/buildMultiSDTreeNodes
          insertDroppableFirst={false} // Don't auto-reorder droppable nodes
          dropTargetOffset={8} // Pixels from edge to trigger reorder vs nest (must be < height/2 to allow nesting)
          onDrop={(tree, options) => void handleDrop(tree, options)}
          canDrag={isSearchActive ? () => false : canDrag}
          canDrop={isSearchActive ? () => false : canDrop}
          initialOpen={
            searchExpandedIds
              ? searchExpandedIds
              : isCollapsedAllRef.current
                ? []
                : expandedFolderIds.length > 0
                  ? expandedFolderIds
                  : allFolderIds.length > 0
                    ? allFolderIds
                    : []
          }
          onChangeOpen={(newOpenIds) => {
            // Skip callback if this is a programmatic change (expand/collapse all)
            if (isProgrammaticChange.current) {
              isProgrammaticChange.current = false; // Reset flag
              return;
            }
            // Sync library's internal state with our parent component (but don't trigger remount)
            onExpandedChange?.(newOpenIds.map(String));
          }}
          dragPreviewRender={(monitorProps) => <FolderDragPreview text={monitorProps.item.text} />}
          placeholderRender={(_node, { depth }) => <DropPlaceholder depth={depth} />}
          render={(node, { depth, onToggle, isDropTarget, handleRef }) => (
            <FolderTreeNode
              node={node}
              depth={depth}
              isDropTarget={isDropTarget}
              handleRef={handleRef}
              onToggle={onToggle}
              selectedFolderId={selectedFolderId}
              expandedFolderIds={expandedFolderIds}
              treeData={treeData}
              noteCounts={noteCounts}
              isMultiSDMode={isMultiSDMode}
              activeSdId={activeSdId}
              onSelect={handleSelect}
              onContextMenu={handleContextMenu}
              onSdContextMenu={handleSdContextMenu}
              onToggleExpand={handleToggle}
              onNoteDrop={(noteIds, targetFolderId, sourceSdId) => {
                void handleNoteDrop(noteIds, targetFolderId, sourceSdId);
              }}
              onTaskDrop={(taskIds, targetFolderId) => {
                void handleTaskDrop(taskIds, targetFolderId);
              }}
            />
          )}
        />
      </Box>

      {/* Context Menus */}
      <FolderContextMenu
        anchorEl={contextMenu?.anchorEl ?? null}
        open={contextMenu !== null}
        onClose={handleCloseContextMenu}
        onRename={handleRenameClick}
        onMoveToTopLevel={() => void handleMoveToTopLevel()}
        onMoveTo={handleMoveToClick}
        onDelete={() => void handleDeleteClick()}
        onCopyId={() => void handleCopyFolderId()}
        onCopyLink={() => void handleCopyFolderLink()}
      />

      {moveFolderTarget && (
        <FolderPickerDialog
          open
          onClose={() => setMoveFolderTarget(null)}
          onConfirm={(sdId, parentId) => void handleMoveFolderConfirm(sdId, parentId)}
          title={`Move "${moveFolderTarget.name}" to...`}
          confirmLabel="Move"
          folders={[
            {
              sdId: moveFolderTarget.sdId,
              sdName: sds.find((sd) => sd.id === moveFolderTarget.sdId)?.name ?? '',
              folders: moveTargetSdFolders.filter((f) => !f.deleted),
            },
          ]}
          preSelectedSdId={moveFolderTarget.sdId}
          preSelectedFolderId={moveFolderTarget.parentId}
          disabledFolderIds={getFolderAndDescendantIds(moveTargetSdFolders, moveFolderTarget.id)}
        />
      )}

      <TrashContextMenu
        anchorEl={trashContextMenu?.anchorEl ?? null}
        open={trashContextMenu !== null}
        itemCount={trashNoteCount + trashTaskCount}
        onClose={handleCloseTrashContextMenu}
        onEmptyTrash={handleEmptyTrashClick}
      />

      <SDContextMenu
        anchorEl={sdContextMenu?.anchorEl ?? null}
        open={sdContextMenu !== null}
        onClose={handleCloseSdContextMenu}
        onRename={handleSdRenameClick}
        lockable={sdLockable}
        onLock={() => void handleSdLockClick()}
      />

      {/* Dialogs */}
      <EmptyTrashDialog
        open={emptyTrashDialog.open}
        noteCount={emptyTrashDialog.noteCount}
        taskCount={emptyTrashDialog.taskCount}
        onCancel={handleEmptyTrashCancel}
        onConfirm={() => void handleEmptyTrashConfirm()}
      />

      <RenameFolderDialog
        open={renameDialog.open}
        currentName={renameDialog.currentName}
        newName={renameDialog.newName}
        error={renameDialog.error}
        onNameChange={(name) => setRenameDialog({ ...renameDialog, newName: name })}
        onCancel={handleRenameCancel}
        onConfirm={() => void handleRenameConfirm()}
      />

      <DeleteFolderDialog
        open={deleteDialog.open}
        folderName={deleteDialog.folderName}
        hasChildren={deleteDialog.hasChildren}
        descendantCount={deleteDialog.descendantCount}
        onCancel={handleDeleteCancel}
        onConfirmReparent={() => void handleDeleteConfirm('reparent')}
        onConfirmCascade={() => void handleDeleteConfirm('cascade')}
      />

      <SDRenameDialog
        open={sdRenameDialog.open}
        newName={sdRenameDialog.newName}
        onNameChange={(name) => setSdRenameDialog({ ...sdRenameDialog, newName: name })}
        onCancel={handleSdRenameCancel}
        onConfirm={() => void handleSdRenameConfirm()}
      />

      <SDRenameSnackbar
        open={sdRenameSnackbar.open}
        message={sdRenameSnackbar.message}
        onClose={handleSdRenameSnackbarClose}
      />

      <Dialog
        open={pendingCrossSDDrop !== null}
        onClose={cancelCrossSDDrop}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Move to Different Storage Directory?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Moving to a different Storage Directory will create a new copy of{' '}
            {pendingCrossSDDrop && pendingCrossSDDrop.noteCount > 1
              ? `these ${pendingCrossSDDrop.noteCount} notes`
              : 'this note'}{' '}
            in the target location. The original{' '}
            {pendingCrossSDDrop && pendingCrossSDDrop.noteCount > 1 ? 'notes' : 'note'} will be
            moved to Recently Deleted.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={cancelCrossSDDrop}>Cancel</Button>
          <Button onClick={() => void confirmCrossSDDrop()} variant="contained" color="warning">
            Move Anyway
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
