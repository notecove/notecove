/**
 * FolderTree Component
 *
 * Displays the hierarchical folder structure using @minoru/react-dnd-treeview.
 * Phase 2.4.4: Drag-and-drop reordering using battle-tested react-dnd library.
 */

import { type FC, useEffect, useState, useRef, type MouseEvent } from 'react';
import { Box, Typography, IconButton, Tooltip } from '@mui/material';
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
} from './FolderTreeUtils';
import { FolderTreeNode, FolderDragPreview, DropPlaceholder } from './FolderTreeNode';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import { useFolderDragDrop } from './hooks/useFolderDragDrop';

// App state key for SD order (per-device, not synced)
const SD_ORDER_KEY = 'sdOrder';

export interface FolderTreeProps {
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
  const [treeData, setTreeData] = useState<NodeModel[]>([]);
  const [allFolderIds, setAllFolderIds] = useState<string[]>([]); // For initial expansion
  const [remountCounter, setRemountCounter] = useState(0); // Force remount for expand/collapse all
  const isCollapsedAllRef = useRef(false); // Track if user clicked collapse all (ref for immediate access)
  const isProgrammaticChange = useRef(false); // Track if change is from expand/collapse all buttons
  const previousExpandedLength = useRef(0); // Track previous length to detect initial expansion
  const scrollContainerRef = useRef<HTMLDivElement>(null); // Ref to scroll container
  const savedScrollPosition = useRef<number>(0); // Save scroll position before remount

  // Multi-SD mode state
  const [sds, setSds] = useState<StorageDirectory[]>([]);
  const [foldersBySd, setFoldersBySd] = useState<Map<string, FolderData[]>>(new Map());
  const isMultiSDMode = sdId === undefined;

  // Note count badges state
  const [noteCounts, setNoteCounts] = useState<Map<string, number>>(new Map());
  const [noteCountRefreshTrigger, setNoteCountRefreshTrigger] = useState(0);

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{
    anchorEl: HTMLElement;
    folderId: string;
  } | null>(null);

  // SD context menu state (separate from folder context menu)
  const [sdContextMenu, setSdContextMenu] = useState<{
    anchorEl: HTMLElement;
    sdId: string;
    sdName: string;
  } | null>(null);

  // SD rename dialog state
  const [sdRenameDialog, setSdRenameDialog] = useState<{
    open: boolean;
    sdId: string;
    currentName: string;
    newName: string;
  }>({
    open: false,
    sdId: '',
    currentName: '',
    newName: '',
  });

  // SD rename error snackbar state
  const [sdRenameSnackbar, setSdRenameSnackbar] = useState<{
    open: boolean;
    message: string;
  }>({
    open: false,
    message: '',
  });

  // Drag-and-drop handlers (extracted to hook)
  const { handleDrop, canDrag, canDrop, handleNoteDrop, handleTaskDrop } = useFolderDragDrop({
    treeData,
    folders,
    sds,
    foldersBySd,
    isMultiSDMode,
    sdId,
    activeSdId,
    setTreeData,
    setSds,
    onRefresh,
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

  // Rename dialog state
  const [renameDialog, setRenameDialog] = useState<{
    open: boolean;
    folderId: string;
    currentName: string;
    newName: string;
    error: string | null;
  }>({
    open: false,
    folderId: '',
    currentName: '',
    newName: '',
    error: null,
  });

  // Delete confirmation dialog state
  const [deleteDialog, setDeleteDialog] = useState<{
    open: boolean;
    folderId: string;
    folderName: string;
    sdId: string;
    hasChildren: boolean;
    childCount: number;
    descendantCount: number;
  }>({
    open: false,
    folderId: '',
    folderName: '',
    sdId: '',
    hasChildren: false,
    childCount: 0,
    descendantCount: 0,
  });

  // Trash context menu state (separate from folder context menu)
  const [trashContextMenu, setTrashContextMenu] = useState<{
    anchorEl: HTMLElement;
    sdId: string;
  } | null>(null);

  // Trash counts for Empty Trash menu item
  const [trashNoteCount, setTrashNoteCount] = useState<number>(0);
  const [trashTaskCount, setTrashTaskCount] = useState<number>(0);

  // Empty Trash confirmation dialog state
  const [emptyTrashDialog, setEmptyTrashDialog] = useState<{
    open: boolean;
    sdId: string;
    noteCount: number;
    taskCount: number;
  }>({
    open: false,
    sdId: '',
    noteCount: 0,
    taskCount: 0,
  });

  useEffect(() => {
    const loadData = async (): Promise<void> => {
      try {
        setLoading(true);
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

          // Build tree with SD sections
          const nodes = buildMultiSDTreeNodes(sortedSdList, folderMap, activeSdId);
          setTreeData(nodes);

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
          setTreeData(buildTreeNodes(folderList));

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
      }
    };

    void loadData();
  }, [sdId, refreshTrigger, isMultiSDMode, activeSdId, expandedFolderIds.length, onExpandedChange]);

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

  // Load note counts for badges
  useEffect(() => {
    const loadNoteCounts = async (): Promise<void> => {
      // Guard against tests where electronAPI might not be available

      if (!window.electronAPI?.note) {
        return;
      }

      if (!sds.length && !sdId) {
        return; // No SDs loaded yet
      }

      const counts = new Map<string, number>();

      if (isMultiSDMode) {
        // Multi-SD mode: load counts for each SD
        for (const sd of sds) {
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
      } else if (sdId) {
        // Single SD mode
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

      setNoteCounts(counts);
    };

    void loadNoteCounts();
  }, [folders, foldersBySd, sds, sdId, isMultiSDMode, refreshTrigger, noteCountRefreshTrigger]);

  if (loading) {
    return (
      <Box sx={{ padding: 2 }}>
        <Typography variant="body2" color="text.secondary">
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

  // Context menu handlers
  const handleContextMenu = (event: MouseEvent<HTMLElement>, folderId: string): void => {
    event.preventDefault();
    // No context menu for all-notes
    if (folderId === 'all-notes' || folderId.startsWith('all-notes:')) {
      return;
    }
    // Handle Recently Deleted folders specially
    if (folderId === 'recently-deleted' || folderId.startsWith('recently-deleted:')) {
      // Extract sdId from folderId (format: "recently-deleted:sdId" or just "recently-deleted")
      const sdId = folderId.includes(':')
        ? (folderId.split(':')[1] ?? '')
        : (activeSdId ?? sds[0]?.id ?? '');
      if (sdId) {
        void handleTrashContextMenu(event, sdId);
      }
      return;
    }
    setContextMenu({
      anchorEl: event.currentTarget,
      folderId,
    });
  };

  const handleCloseContextMenu = (): void => {
    setContextMenu(null);
  };

  // Trash context menu handlers
  const handleTrashContextMenu = async (
    event: MouseEvent<HTMLElement>,
    sdId: string
  ): Promise<void> => {
    // Capture anchor element immediately before any async operations
    const anchorEl = event.currentTarget;

    // Show menu immediately with loading state (count 0)
    setTrashNoteCount(0);
    setTrashTaskCount(0);
    setTrashContextMenu({
      anchorEl,
      sdId,
    });

    // Fetch the current trash counts and update
    try {
      const noteCount = await window.electronAPI.note.getDeletedNoteCount(sdId);
      setTrashNoteCount(noteCount);
    } catch (err) {
      console.error('Failed to get deleted note count:', err);
      setTrashNoteCount(0);
    }

    try {
      const taskCount = await window.electronAPI.task.getDeletedTaskCount(sdId);
      setTrashTaskCount(taskCount);
    } catch (err) {
      console.error('Failed to get deleted task count:', err);
      setTrashTaskCount(0);
    }
  };

  const handleCloseTrashContextMenu = (): void => {
    setTrashContextMenu(null);
  };

  const handleEmptyTrashClick = (): void => {
    if (!trashContextMenu) return;
    setEmptyTrashDialog({
      open: true,
      sdId: trashContextMenu.sdId,
      noteCount: trashNoteCount,
      taskCount: trashTaskCount,
    });
    handleCloseTrashContextMenu();
  };

  const handleEmptyTrashConfirm = async (): Promise<void> => {
    try {
      // Empty both notes and tasks
      await Promise.all([
        window.electronAPI.note.emptyTrash(emptyTrashDialog.sdId),
        window.electronAPI.task.emptyTrash(emptyTrashDialog.sdId),
      ]);
      setEmptyTrashDialog({ open: false, sdId: '', noteCount: 0, taskCount: 0 });
      // The lists will update via note:permanentDeleted and task:permanentDeleted events
    } catch (err) {
      console.error('Failed to empty trash:', err);
      setEmptyTrashDialog({ open: false, sdId: '', noteCount: 0, taskCount: 0 });
    }
  };

  const handleEmptyTrashCancel = (): void => {
    setEmptyTrashDialog({ open: false, sdId: '', noteCount: 0, taskCount: 0 });
  };

  // SD context menu handlers
  const handleSdContextMenu = (
    event: MouseEvent<HTMLElement>,
    sdId: string,
    sdName: string
  ): void => {
    event.preventDefault();
    setSdContextMenu({
      anchorEl: event.currentTarget,
      sdId,
      sdName,
    });
  };

  const handleCloseSdContextMenu = (): void => {
    setSdContextMenu(null);
  };

  const handleSdRenameClick = (): void => {
    if (!sdContextMenu) return;
    setSdRenameDialog({
      open: true,
      sdId: sdContextMenu.sdId,
      currentName: sdContextMenu.sdName,
      newName: sdContextMenu.sdName,
    });
    handleCloseSdContextMenu();
  };

  const handleSdRenameConfirm = async (): Promise<void> => {
    const trimmedName = sdRenameDialog.newName.trim();

    // Skip if name hasn't changed
    if (trimmedName === sdRenameDialog.currentName) {
      handleSdRenameCancel();
      return;
    }

    try {
      await window.electronAPI.sd.rename(sdRenameDialog.sdId, trimmedName);
      handleSdRenameCancel();
      // Trigger refresh to reload SD list with new name
      onRefresh?.();
    } catch (err) {
      console.error('Failed to rename SD:', err);
      const message = err instanceof Error ? err.message : 'Failed to rename Storage Directory';
      setSdRenameSnackbar({ open: true, message });
      handleSdRenameCancel();
    }
  };

  const handleSdRenameCancel = (): void => {
    setSdRenameDialog({
      open: false,
      sdId: '',
      currentName: '',
      newName: '',
    });
  };

  const handleSdRenameSnackbarClose = (): void => {
    setSdRenameSnackbar({ open: false, message: '' });
  };

  const handleRenameClick = (): void => {
    if (!contextMenu) return;
    const folder = folders.find((f) => f.id === contextMenu.folderId);
    if (!folder) return;

    setRenameDialog({
      open: true,
      folderId: folder.id,
      currentName: folder.name,
      newName: folder.name,
      error: null,
    });
    handleCloseContextMenu();
  };

  const handleRenameConfirm = async (): Promise<void> => {
    try {
      // Find the folder to get its SD ID
      const folder = folders.find((f) => f.id === renameDialog.folderId);
      if (!folder) {
        throw new Error('Folder not found');
      }

      await window.electronAPI.folder.rename(
        folder.sdId,
        renameDialog.folderId,
        renameDialog.newName
      );
      setRenameDialog({ ...renameDialog, open: false });
      onRefresh?.();
    } catch (err) {
      setRenameDialog({
        ...renameDialog,
        error: err instanceof Error ? err.message : 'Failed to rename folder',
      });
    }
  };

  const handleRenameCancel = (): void => {
    setRenameDialog({
      open: false,
      folderId: '',
      currentName: '',
      newName: '',
      error: null,
    });
  };

  const handleDeleteClick = async (): Promise<void> => {
    if (!contextMenu) return;
    const folder = folders.find((f) => f.id === contextMenu.folderId);
    if (!folder) return;

    // Check if folder has children
    try {
      const childInfo = await window.electronAPI.folder.getChildInfo(folder.sdId, folder.id);
      setDeleteDialog({
        open: true,
        folderId: folder.id,
        folderName: folder.name,
        sdId: folder.sdId,
        hasChildren: childInfo.hasChildren,
        childCount: childInfo.childCount,
        descendantCount: childInfo.descendantCount,
      });
    } catch (err) {
      console.error('Failed to get folder child info:', err);
      // Fallback to simple delete dialog without child info
      setDeleteDialog({
        open: true,
        folderId: folder.id,
        folderName: folder.name,
        sdId: folder.sdId,
        hasChildren: false,
        childCount: 0,
        descendantCount: 0,
      });
    }
    handleCloseContextMenu();
  };

  const handleDeleteConfirm = async (
    mode: 'simple' | 'cascade' | 'reparent' = 'simple'
  ): Promise<void> => {
    try {
      await window.electronAPI.folder.delete(deleteDialog.sdId, deleteDialog.folderId, mode);
      setDeleteDialog({
        open: false,
        folderId: '',
        folderName: '',
        sdId: '',
        hasChildren: false,
        childCount: 0,
        descendantCount: 0,
      });
      onRefresh?.();
    } catch (err) {
      console.error('Failed to delete folder:', err);
      setDeleteDialog({
        open: false,
        folderId: '',
        folderName: '',
        sdId: '',
        hasChildren: false,
        childCount: 0,
        descendantCount: 0,
      });
    }
  };

  const handleDeleteCancel = (): void => {
    setDeleteDialog({
      open: false,
      folderId: '',
      folderName: '',
      sdId: '',
      hasChildren: false,
      childCount: 0,
      descendantCount: 0,
    });
  };

  const handleMoveToTopLevel = async (): Promise<void> => {
    if (!contextMenu) return;
    try {
      // Find the folder to get its SD ID
      const folder = folders.find((f) => f.id === contextMenu.folderId);
      if (!folder) {
        throw new Error('Folder not found');
      }

      await window.electronAPI.folder.move(folder.sdId, contextMenu.folderId, null);
      handleCloseContextMenu();
      onRefresh?.();
    } catch (err) {
      console.error('Failed to move folder:', err);
      handleCloseContextMenu();
    }
  };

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
      {/* Expand/Collapse All Button */}
      <Box sx={{ p: 1, borderBottom: 1, borderColor: 'divider' }}>
        <Tooltip title={allExpanded ? 'Collapse All' : 'Expand All'}>
          <IconButton
            size="small"
            onClick={allExpanded ? handleCollapseAll : handleExpandAll}
            sx={{ ml: 1 }}
          >
            {allExpanded ? (
              <UnfoldLessIcon fontSize="small" />
            ) : (
              <UnfoldMoreIcon fontSize="small" />
            )}
          </IconButton>
        </Tooltip>
      </Box>

      {/* Tree Container */}
      <Box
        ref={scrollContainerRef}
        sx={{
          flex: 1,
          overflow: 'auto',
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
          tree={treeData}
          rootId={0}
          sort={false} // Disable library sorting - we pre-sort in buildTreeNodes/buildMultiSDTreeNodes
          insertDroppableFirst={false} // Don't auto-reorder droppable nodes
          dropTargetOffset={8} // Pixels from edge to trigger reorder vs nest (must be < height/2 to allow nesting)
          onDrop={(tree, options) => void handleDrop(tree, options)}
          canDrag={canDrag}
          canDrop={canDrop}
          initialOpen={
            isCollapsedAllRef.current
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
              onTaskDrop={(taskId, targetFolderId) => {
                void handleTaskDrop(taskId, targetFolderId);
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
        onDelete={() => void handleDeleteClick()}
      />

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
    </Box>
  );
};
