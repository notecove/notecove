/**
 * useFolderDragDrop Hook
 *
 * Handles drag-and-drop operations for the folder tree:
 * - Folder reordering and nesting
 * - SD reordering
 * - Note drops on folders
 * - Task drops on folders
 */

import { useCallback, useState, type MutableRefObject } from 'react';
import type { NodeModel, DropOptions } from '@minoru/react-dnd-treeview';
import type { FolderData, StorageDirectory } from '../FolderTreeUtils';
import { sortSDsByOrder, buildTreeNodes, buildMultiSDTreeNodes } from '../FolderTreeUtils';

const SD_ORDER_KEY = 'sdOrder';

interface UseFolderDragDropOptions {
  treeData: NodeModel[];
  folders: FolderData[];
  sds: StorageDirectory[];
  foldersBySd: Map<string, FolderData[]>;
  isMultiSDMode: boolean;
  sdId: string | undefined;
  activeSdId: string | undefined;
  setTreeData: (data: NodeModel[]) => void;
  setSds: (sds: StorageDirectory[]) => void;
  onRefresh: (() => void) | undefined;
  scrollContainerRef: MutableRefObject<HTMLDivElement | null>;
  savedScrollPosition: MutableRefObject<number>;
}

export interface PendingCrossSDDrop {
  noteIds: string[];
  targetSdId: string;
  actualFolderId: string | null;
  noteCount: number;
}

interface UseFolderDragDropReturn {
  handleDrop: (newTree: NodeModel[], options: DropOptions) => Promise<void>;
  canDrag: (node: NodeModel | undefined) => boolean;
  canDrop: (tree: NodeModel[], options: DropOptions) => boolean;
  handleNoteDrop: (noteIds: string[], targetFolderId: string, sourceSdId?: string) => Promise<void>;
  handleTaskDrop: (taskIds: string[], targetFolderId: string) => Promise<void>;
  /** Non-null when a drag-drop cross-SD move is awaiting user confirmation */
  pendingCrossSDDrop: PendingCrossSDDrop | null;
  confirmCrossSDDrop: () => Promise<void>;
  cancelCrossSDDrop: () => void;
}

export function useFolderDragDrop({
  treeData,
  folders,
  sds,
  foldersBySd,
  isMultiSDMode,
  sdId,
  activeSdId: _activeSdId,
  setTreeData,
  setSds,
  onRefresh,
  scrollContainerRef,
  savedScrollPosition,
}: UseFolderDragDropOptions): UseFolderDragDropReturn {
  // State for cross-SD drag-drop confirmation
  const [pendingCrossSDDrop, setPendingCrossSDDrop] = useState<PendingCrossSDDrop | null>(null);

  const confirmCrossSDDrop = useCallback(async () => {
    if (!pendingCrossSDDrop) return;
    const { noteIds, targetSdId, actualFolderId } = pendingCrossSDDrop;
    setPendingCrossSDDrop(null);
    try {
      await Promise.all(
        noteIds.map((noteId) => window.electronAPI.note.move(noteId, actualFolderId, targetSdId))
      );
      console.log('[FolderTree] Cross-SD move confirmed:', { noteIds, actualFolderId, targetSdId });
    } catch (err) {
      console.error('[FolderTree] Failed to complete cross-SD move:', err);
    }
  }, [pendingCrossSDDrop]);

  const cancelCrossSDDrop = useCallback(() => {
    setPendingCrossSDDrop(null);
  }, []);

  // Control which nodes can be dragged
  const canDrag = useCallback((node: NodeModel | undefined): boolean => {
    if (!node) return false;
    const nodeData = node.data as { isSpecial?: boolean; isSD?: boolean };
    // Allow SD headers to be dragged (for reordering), but not special items
    if (nodeData.isSD) return true;
    return !nodeData.isSpecial;
  }, []);

  // Control where nodes can be dropped
  const canDrop = useCallback(
    (tree: NodeModel[], options: DropOptions): boolean => {
      const { dragSourceId, dropTargetId, relativeIndex } = options;
      const dragSourceStr = String(dragSourceId);
      const dropTargetStr = String(dropTargetId);

      // SD header reordering: SD can only be dropped at root level (reorder among SDs)
      if (dragSourceStr.startsWith('sd:')) {
        // SD can be dropped on spacers (top/bottom) for reordering
        if (dropTargetStr === 'sd-spacer-top' || dropTargetStr === 'sd-spacer-bottom') {
          return true;
        }
        // SD can be dropped at root level (for reordering among SDs)
        if (dropTargetId === 0) {
          return true;
        }
        // SD can be dropped on another SD (edge drop for reordering)
        if (dropTargetStr.startsWith('sd:') && dragSourceStr !== dropTargetStr) {
          return true;
        }
        return false; // Block all other SD drops
      }

      // Can't drag special items (All Notes, Recently Deleted), spacers
      if (
        dragSourceStr.includes('all-notes') ||
        dragSourceStr.includes('recently-deleted') ||
        dragSourceStr.startsWith('sd-spacer')
      ) {
        return false;
      }

      // Can't drop folders on "Recently Deleted" or spacers
      if (dropTargetStr.includes('recently-deleted') || dropTargetStr.startsWith('sd-spacer')) {
        return false;
      }

      // In multi-SD mode, prevent cross-SD drops for folders
      if (isMultiSDMode) {
        const dragNode = tree.find((n) => n.id === dragSourceId);
        const dropNode = tree.find((n) => n.id === dropTargetId);

        if (dragNode && dropNode) {
          const dragSdId = (dragNode.data as { sdId?: string }).sdId;
          let dropSdId = (dropNode.data as { sdId?: string }).sdId;

          // Extract SD ID from special node IDs
          if (!dropSdId && dropTargetStr.includes(':')) {
            const parts = dropTargetStr.split(':');
            dropSdId = parts[1];
          }

          if (dragSdId && dropSdId && dragSdId !== dropSdId) {
            return false; // Cannot drop across SDs
          }
        }
      }

      // Block reordering that would place a folder before "All Notes" or after "Recently Deleted"
      if (relativeIndex !== undefined) {
        const isRootLevelDrop =
          dropTargetId === 0 ||
          dropTargetStr === 'all-notes' ||
          dropTargetStr.startsWith('all-notes:') ||
          dropTargetStr.startsWith('sd:');

        if (isRootLevelDrop) {
          // Dropping at index 0 would place folder before "All Notes" - block this
          if (relativeIndex === 0) {
            return false;
          }

          // Get sibling count at this level to check if dropping after "Recently Deleted"
          let parentId: string | number;
          if (dropTargetId === 0 || dropTargetStr === 'all-notes') {
            parentId = 0;
          } else if (dropTargetStr.startsWith('all-notes:')) {
            const targetSdId = dropTargetStr.split(':')[1];
            parentId = `sd:${targetSdId}`;
          } else if (dropTargetStr.startsWith('sd:')) {
            parentId = dropTargetStr;
          } else {
            parentId = 0;
          }

          const siblings = tree.filter((n) => n.parent === parentId);
          // Last index would be after "Recently Deleted" - block this
          if (relativeIndex >= siblings.length) {
            return false;
          }
        }
      }

      return true;
    },
    [isMultiSDMode]
  );

  // Drag-and-drop handler for folder reordering/nesting
  const handleDrop = useCallback(
    async (newTree: NodeModel[], options: DropOptions): Promise<void> => {
      const { dragSourceId, dropTargetId, relativeIndex } = options;
      const dragSourceStr = String(dragSourceId);
      const dropTargetStr = String(dropTargetId);

      // Handle SD reordering (drop on spacer or between SDs)
      if (dragSourceStr.startsWith('sd:')) {
        const isDropOnSpacer =
          dropTargetStr === 'sd-spacer-top' || dropTargetStr === 'sd-spacer-bottom';
        const isDropOnSD = dropTargetStr.startsWith('sd:');
        const isDropOnRoot = dropTargetId === 0 && relativeIndex !== undefined;

        if (isDropOnSpacer || isDropOnSD || isDropOnRoot) {
          const sdIdToMove = dragSourceStr.replace('sd:', '');
          const currentSdIds = sds.map((sd) => sd.id);
          const currentIndex = currentSdIds.indexOf(sdIdToMove);

          if (currentIndex === -1) {
            console.error('[FolderTree] Cannot find SD to reorder');
            return;
          }

          // Create new order by moving the SD
          const newOrder = [...currentSdIds];
          newOrder.splice(currentIndex, 1);

          // Determine insertion index based on drop target
          let insertIndex: number;
          if (dropTargetStr === 'sd-spacer-top') {
            insertIndex = 0;
          } else if (dropTargetStr === 'sd-spacer-bottom') {
            insertIndex = newOrder.length;
          } else if (relativeIndex !== undefined) {
            insertIndex = Math.max(0, relativeIndex - 1);
          } else {
            insertIndex = newOrder.length;
          }

          newOrder.splice(insertIndex, 0, sdIdToMove);

          console.log(`[FolderTree] Reordering SD ${sdIdToMove} to index ${insertIndex}`, newOrder);

          try {
            await window.electronAPI.appState.set(SD_ORDER_KEY, JSON.stringify(newOrder));
            // Save scroll position before re-render
            if (scrollContainerRef.current) {
              savedScrollPosition.current = scrollContainerRef.current.scrollTop;
            }
            const reorderedSds = sortSDsByOrder(sds, newOrder);
            setSds(reorderedSds);
            const nodes = buildMultiSDTreeNodes(reorderedSds, foldersBySd);
            setTreeData(nodes);
          } catch (err) {
            console.error('Failed to reorder SDs:', err);
          }
          return;
        }
      }

      // Don't allow dragging special items
      if (dragSourceStr.includes('all-notes') || dragSourceStr.includes('recently-deleted')) {
        return;
      }

      // Don't allow dropping folders on "Recently Deleted"
      if (dropTargetStr.includes('recently-deleted')) {
        return;
      }

      // For SD header drops: allow if this is a reorder operation
      if (dropTargetStr.startsWith('sd:')) {
        if (relativeIndex === undefined) {
          return;
        }
      }

      // In multi-SD mode, prevent cross-SD drag operations
      if (isMultiSDMode) {
        const dragNode = newTree.find((n) => n.id === dragSourceId);
        const dropNode = newTree.find((n) => n.id === dropTargetId);

        if (dragNode && dropNode) {
          const dragSdId = (dragNode.data as { sdId?: string }).sdId;
          const dropSdId = (dropNode.data as { sdId?: string }).sdId;

          if (dragSdId && dropSdId && dragSdId !== dropSdId) {
            console.warn('[FolderTree] Cannot drag folders across different SDs');
            return;
          }
        }
      }

      // Get the dragged node to check its current parent
      const dragNode = treeData.find((n) => n.id === dragSourceId);
      if (!dragNode) {
        console.error('[FolderTree] Cannot find dragged node');
        return;
      }

      const currentParentId = dragNode.parent;

      // Ignore drop if target is the same as source
      if (dragSourceId === dropTargetId) {
        return;
      }

      // Determine which SD this operation is for
      const targetSdId = isMultiSDMode ? ((dragNode.data as { sdId?: string }).sdId ?? sdId) : sdId;

      if (!targetSdId) {
        console.error('[FolderTree] Cannot determine SD for folder operation');
        return;
      }

      // Check if this is a reorder operation (same parent, relativeIndex provided)
      const currentParentStr = String(currentParentId);
      const isReorderOperation =
        relativeIndex !== undefined &&
        (currentParentStr === dropTargetStr ||
          (dropTargetStr === 'all-notes' && currentParentStr === '0') ||
          (dropTargetStr.startsWith('all-notes:') && currentParentStr === `sd:${targetSdId}`) ||
          (dropTargetStr === `sd:${targetSdId}` && currentParentStr === `sd:${targetSdId}`));

      try {
        if (isReorderOperation) {
          // relativeIndex is the insertion position in the full sibling list (including special
          // nodes "All Notes" and "Recently Deleted"). reorderFolder expects an index among user
          // folders only. At root and SD-root levels, "All Notes" is always the first child, so
          // we subtract 1. Nested folder parents have no special nodes, so no adjustment needed.
          const hasSpecialNodes = currentParentStr === '0' || currentParentStr.startsWith('sd:');
          const userFolderIndex = hasSpecialNodes ? relativeIndex - 1 : relativeIndex;
          await window.electronAPI.folder.reorder(
            targetSdId,
            String(dragSourceId),
            userFolderIndex
          );
        } else {
          let newParentId: string | null = null;

          if (isMultiSDMode) {
            if (dropTargetStr.startsWith('all-notes:')) {
              newParentId = null;
            } else if (dropTargetStr.startsWith('sd:')) {
              newParentId = null;
            } else if (dropTargetId !== 0) {
              newParentId = dropTargetStr;
            }
          } else {
            if (dropTargetId !== 'all-notes' && dropTargetId !== 0) {
              newParentId = dropTargetStr;
            }
          }

          console.log(
            `[FolderTree] Moving folder ${dragSourceId} to parent ${newParentId} in SD ${targetSdId}`
          );
          await window.electronAPI.folder.move(targetSdId, String(dragSourceId), newParentId);
        }

        // Save scroll position before re-render so the restore effect can use it
        if (scrollContainerRef.current) {
          savedScrollPosition.current = scrollContainerRef.current.scrollTop;
        }
        setTreeData(newTree);
        onRefresh?.();
      } catch (err) {
        console.error('Failed to move/reorder folder:', err);
        // Revert to original tree data on error
        if (isMultiSDMode) {
          const nodes = buildMultiSDTreeNodes(sds, foldersBySd);
          setTreeData(nodes);
        } else {
          setTreeData(buildTreeNodes(folders));
        }
      }
    },
    [
      treeData,
      folders,
      sds,
      foldersBySd,
      isMultiSDMode,
      sdId,
      setTreeData,
      setSds,
      onRefresh,
      scrollContainerRef,
      savedScrollPosition,
    ]
  );

  // Handle note drop on folder
  const handleNoteDrop = useCallback(
    async (noteIds: string[], targetFolderId: string, sourceSdId?: string): Promise<void> => {
      try {
        if (noteIds.length === 0) {
          return;
        }
        const firstNoteId = noteIds[0];
        if (!firstNoteId) {
          return;
        }
        const firstNoteMetadata = await window.electronAPI.note.getMetadata(firstNoteId);
        const isDraggingDeletedNotes = firstNoteMetadata.deleted;

        const effectiveSourceSdId = sourceSdId ?? firstNoteMetadata.sdId;
        console.log('[FolderTree] Note drop:', {
          noteIds,
          targetFolderId,
          sourceSdId: effectiveSourceSdId,
        });

        let targetSdId: string;
        let actualFolderId: string | null = null;

        if (targetFolderId.startsWith('all-notes')) {
          const parts = targetFolderId.split(':');
          targetSdId = parts.length > 1 && parts[1] ? parts[1] : effectiveSourceSdId;
          actualFolderId = null;
        } else if (targetFolderId.startsWith('recently-deleted')) {
          if (!isDraggingDeletedNotes) {
            await Promise.all(noteIds.map((noteId) => window.electronAPI.note.delete(noteId)));
            console.log('[FolderTree] Deleted notes:', noteIds);
          }
          return;
        } else if (targetFolderId.startsWith('sd:')) {
          const parts = targetFolderId.split(':');
          targetSdId = parts.length > 1 && parts[1] ? parts[1] : effectiveSourceSdId;
          actualFolderId = null;
        } else {
          let folderSdId = effectiveSourceSdId;

          for (const [sdIdKey, sdFolders] of foldersBySd.entries()) {
            if (sdFolders.some((f) => f.id === targetFolderId)) {
              folderSdId = sdIdKey;
              break;
            }
          }

          targetSdId = folderSdId;
          actualFolderId = targetFolderId;
        }

        if (isDraggingDeletedNotes && !targetFolderId.startsWith('recently-deleted')) {
          console.log('[FolderTree] Restoring deleted notes:', noteIds);
          await Promise.all(noteIds.map((noteId) => window.electronAPI.note.restore(noteId)));
        }

        const isCrossSD = effectiveSourceSdId !== targetSdId;

        if (isCrossSD) {
          // Show confirmation dialog before proceeding — cross-SD moves are destructive
          // (original note goes to Recently Deleted in source SD)
          setPendingCrossSDDrop({ noteIds, targetSdId, actualFolderId, noteCount: noteIds.length });
          return;
        }

        await Promise.all(
          noteIds.map((noteId) => window.electronAPI.note.move(noteId, actualFolderId))
        );

        console.log('[FolderTree] Moved notes:', { noteIds, actualFolderId });
      } catch (err) {
        console.error('[FolderTree] Failed to move notes:', err);
      }
    },
    [foldersBySd]
  );

  // Handle task drop on folder (supports batch for multi-drag)
  const handleTaskDrop = useCallback(
    async (taskIds: string[], targetFolderId: string): Promise<void> => {
      try {
        if (taskIds.length === 0) return;

        let actualFolderId: string | null = null;

        if (targetFolderId.startsWith('all-notes')) {
          actualFolderId = null;
        } else if (targetFolderId.startsWith('recently-deleted')) {
          await Promise.all(taskIds.map((taskId) => window.electronAPI.task.delete(taskId)));
          console.log('[FolderTree] Deleted tasks:', taskIds);
          return;
        } else if (targetFolderId.startsWith('sd:')) {
          actualFolderId = null;
        } else {
          actualFolderId = targetFolderId;
        }

        await Promise.all(
          taskIds.map((taskId) => window.electronAPI.task.move(taskId, actualFolderId))
        );
        console.log('[FolderTree] Moved tasks:', { taskIds, actualFolderId });
      } catch (err) {
        console.error('[FolderTree] Failed to move tasks:', err);
      }
    },
    []
  );

  return {
    handleDrop,
    canDrag,
    canDrop,
    handleNoteDrop,
    handleTaskDrop,
    pendingCrossSDDrop,
    confirmCrossSDDrop,
    cancelCrossSDDrop,
  };
}
