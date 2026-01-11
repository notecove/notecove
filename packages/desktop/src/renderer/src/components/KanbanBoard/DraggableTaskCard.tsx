/**
 * Draggable Task Card Component
 *
 * Wraps a TaskCard with drag functionality for Kanban board.
 * Phase 4: Kanban (Desktop)
 */

import React, { useEffect } from 'react';
import { useDrag } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { Box } from '@mui/material';
import { TaskCard, type TaskCardData } from '../TaskCard';

/** Drag types for react-dnd */
export const ItemTypes = {
  TASK: 'kanban-task',
};

/** Drag item data */
export interface TaskDragItem {
  taskId: string;
  projectId: string;
  stateId: string | null;
  title: string;
}

interface DraggableTaskCardProps {
  task: TaskCardData & {
    /** Original task ID for drag */
    taskId: string;
    /** Project ID for context */
    projectId: string;
    /** Current state ID for drag */
    stateId: string | null;
  };
  selected?: boolean;
  onClick?: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
}

export const DraggableTaskCard: React.FC<DraggableTaskCardProps> = ({
  task,
  selected,
  onClick,
  onDoubleClick,
}) => {
  // Set up drag
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: ItemTypes.TASK,
      item: (): TaskDragItem => ({
        taskId: task.taskId,
        projectId: task.projectId,
        stateId: task.stateId,
        title: task.title || 'Untitled Task',
      }),
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [task.taskId, task.projectId, task.stateId, task.title]
  );

  // Use empty image as drag preview - TaskDragLayer will render the custom preview
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <Box
      ref={drag}
      sx={{
        opacity: isDragging ? 0.5 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
        marginBottom: 1,
      }}
    >
      <TaskCard
        task={task}
        selected={selected ?? false}
        {...(onClick && { onClick })}
        {...(onDoubleClick && { onDoubleClick })}
      />
    </Box>
  );
};
