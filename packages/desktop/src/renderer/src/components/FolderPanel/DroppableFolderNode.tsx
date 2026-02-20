/**
 * Droppable Folder Node Component
 *
 * Wraps folder tree nodes with drop functionality to accept note and task drops.
 * Phase 2.5.7.3: Drag & Drop
 */

import React, { type ReactNode } from 'react';
import { useDrop } from 'react-dnd';

// Drag types - must match DraggableNoteItem and DraggableTaskCard
export const ItemTypes = {
  NOTE: 'note',
  TASK: 'task',
};

interface DroppableFolderNodeProps {
  folderId: string;
  folderSdId: string; // SD ID of the folder for cross-SD validation
  children: ReactNode;
  onDrop: (noteIds: string[], targetFolderId: string, sourceSdId?: string) => void;
  onTaskDrop?: (taskIds: string[], targetFolderId: string) => void;
  isSpecial?: boolean; // For "All Notes" and "Recently Deleted" (currently unused but kept for future use)
}

export const DroppableFolderNode: React.FC<DroppableFolderNodeProps> = ({
  folderId,
  folderSdId,
  children,
  onDrop,
  onTaskDrop,
  // isSpecial is kept for future use
}) => {
  // Set up drop zone for notes
  const [{ isOver: isOverNote, canDrop: canDropNote }, noteDrop] = useDrop(
    () => ({
      accept: ItemTypes.NOTE,
      drop: (item: { noteIds: string[]; count: number; sdId?: string }) => {
        // Handle the drop - now includes sdId for cross-SD detection
        onDrop(item.noteIds, folderId, item.sdId);
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
        canDrop: monitor.canDrop(),
      }),
      // Allow drops on all folders including "Recently Deleted" (soft delete)
      canDrop: () => true,
    }),
    [folderId, onDrop]
  );

  // Set up drop zone for tasks
  const [{ isOver: isOverTask, canDrop: canDropTask }, taskDrop] = useDrop<
    { taskIds: string[]; taskId: string; sdId: string; count: number },
    void,
    { isOver: boolean; canDrop: boolean }
  >(
    () => ({
      accept: ItemTypes.TASK,
      drop: (item) => {
        if (onTaskDrop) {
          onTaskDrop(item.taskIds, folderId);
        }
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
        canDrop: monitor.canDrop(),
      }),
      // Prevent cross-SD task moves
      canDrop: (item) => {
        return item.sdId === folderSdId;
      },
    }),
    [folderId, folderSdId, onTaskDrop]
  );

  // Combine refs
  const combinedRef = (el: HTMLDivElement | null) => {
    noteDrop(el);
    taskDrop(el);
  };

  const isActive = (canDropNote && isOverNote) || (canDropTask && isOverTask);

  return (
    <div
      ref={combinedRef}
      style={{
        position: 'relative',
        backgroundColor: isActive ? 'rgba(33, 150, 243, 0.1)' : undefined,
        borderLeft: isActive ? '3px solid #2196f3' : undefined,
      }}
    >
      {children}
    </div>
  );
};
