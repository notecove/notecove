/**
 * Draggable Task Card Component
 *
 * Wraps TaskCard with drag functionality for drag-and-drop to folders.
 * Supports multi-select visual feedback and multi-drag.
 */

import React, { useEffect } from 'react';
import { useDrag } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { Box } from '@mui/material';
import { TaskCard, type TaskCardData } from '../TaskCard/TaskCard';

// Drag types for react-dnd
export const ItemTypes = {
  NOTE: 'note',
  TASK: 'task',
};

interface DraggableTaskCardProps {
  task: TaskCardData & { sdId: string; folderId: string | null };
  selected?: boolean;
  isMultiSelected?: boolean;
  selectedTaskIds?: Set<string>;
  onClick?: (event: React.MouseEvent) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
}

export const DraggableTaskCard: React.FC<DraggableTaskCardProps> = ({
  task,
  selected,
  isMultiSelected,
  selectedTaskIds,
  onClick,
  onContextMenu,
}) => {
  // Set up drag with preview connector
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: ItemTypes.TASK,
      item: () => {
        // Multi-drag: if this task is part of a multi-selection, drag all selected tasks
        if (selectedTaskIds && selectedTaskIds.size > 0 && selectedTaskIds.has(task.id)) {
          return {
            taskIds: Array.from(selectedTaskIds),
            taskId: task.id,
            sdId: task.sdId,
            taskTitle: task.title || 'Untitled Task',
            count: selectedTaskIds.size,
          };
        }
        // Single drag
        return {
          taskIds: [task.id],
          taskId: task.id,
          sdId: task.sdId,
          taskTitle: task.title || 'Untitled Task',
          count: 1,
        };
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [task.id, task.sdId, task.title, selectedTaskIds]
  );

  // Use empty image as drag preview to prevent browser's default preview
  // Our custom TaskDragLayer will render the preview instead
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <Box
      ref={drag}
      sx={{
        opacity: isDragging ? 0.5 : 1,
        cursor: 'move',
        backgroundColor: isMultiSelected ? 'rgba(33, 150, 243, 0.12)' : 'transparent',
        borderRadius: 1,
        '&:hover': {
          backgroundColor: isMultiSelected ? 'rgba(33, 150, 243, 0.2)' : undefined,
        },
      }}
    >
      <TaskCard
        task={task}
        selected={selected ?? false}
        {...(onClick && { onClick })}
        {...(onContextMenu && { onContextMenu })}
      />
    </Box>
  );
};
