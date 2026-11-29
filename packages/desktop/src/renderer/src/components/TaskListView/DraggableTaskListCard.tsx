/**
 * Draggable Task List Card Component
 *
 * Wraps TaskListCard with drag-and-drop functionality for list view reordering.
 * Phase 5: List View Implementation
 */

import React, { useEffect, useRef } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { Box } from '@mui/material';
import { TaskListCard } from './TaskListCard';
import type { TaskCache, StateConfig, TaskFieldVisibilityConfig } from '../../types/electron';

/** Drag types for react-dnd */
const ItemTypes = {
  LIST_TASK: 'list-task',
};

/** Drag item data */
export interface ListTaskDragItem {
  taskId: string;
  projectId: string;
  index: number;
  title?: string;
  projectSlugPrefix?: string;
  slugShort?: string;
}

interface DraggableTaskListCardProps {
  task: TaskCache;
  state?: StateConfig | undefined;
  isSelected: boolean;
  isCompleted: boolean;
  projectId: string;
  index: number;
  onSelect: () => void;
  onDoubleClick: () => void;
  onReorder: (dragTaskId: string, hoverIndex: number) => void;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  /** Tags associated with this task */
  tags?: { id: string; name: string }[];
  /** Folder path for display */
  folderPath?: string | null;
  /** Which fields to show */
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

export const DraggableTaskListCard: React.FC<DraggableTaskListCardProps> = ({
  task,
  state,
  isSelected,
  isCompleted,
  projectId,
  index,
  onSelect,
  onDoubleClick,
  onReorder,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  tags,
  folderPath,
  fieldVisibility,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [dropPosition, setDropPosition] = React.useState<'before' | 'after' | null>(null);

  // Set up drag
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: ItemTypes.LIST_TASK,
      item: (): ListTaskDragItem => ({
        taskId: task.id,
        projectId,
        index,
        title: task.title,
        projectSlugPrefix: task.projectSlugPrefix,
        slugShort: task.slug?.short,
      }),
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [task.id, projectId, index, task.title, task.projectSlugPrefix]
  );

  // Set up drop for reordering
  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: ItemTypes.LIST_TASK,
      hover: (item: ListTaskDragItem, monitor) => {
        if (!ref.current || item.taskId === task.id) {
          setDropPosition(null);
          return;
        }

        // Determine if we should insert before or after based on mouse position
        const hoverBoundingRect = ref.current.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) {
          setDropPosition(null);
          return;
        }
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        // Show visual indicator
        setDropPosition(hoverClientY < hoverMiddleY ? 'before' : 'after');
      },
      drop: (item: ListTaskDragItem, monitor) => {
        if (!ref.current) return;

        // Don't replace items with themselves
        if (item.taskId === task.id) return;

        // Determine if we should insert before or after based on mouse position
        const hoverBoundingRect = ref.current.getBoundingClientRect();
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) return;
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        // Insert before if in upper half, after if in lower half
        const targetIndex = hoverClientY < hoverMiddleY ? index : index + 1;

        // Perform the reorder
        onReorder(item.taskId, targetIndex);

        // Clear drop indicator
        setDropPosition(null);
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [task.id, index, onReorder]
  );

  // Clear drop indicator when drag leaves
  React.useEffect(() => {
    if (!isOver) {
      setDropPosition(null);
    }
  }, [isOver]);

  // Use empty image as drag preview
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  // Combine drag and drop refs
  drag(drop(ref));

  return (
    <Box
      ref={ref}
      sx={{
        opacity: isDragging ? 0.5 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
        position: 'relative',
        // Drop indicator line
        ...(dropPosition === 'before' && {
          '&::before': {
            content: '""',
            position: 'absolute',
            top: -2,
            left: 0,
            right: 0,
            height: 4,
            backgroundColor: 'primary.main',
            borderRadius: 2,
            zIndex: 10,
          },
        }),
        ...(dropPosition === 'after' && {
          '&::after': {
            content: '""',
            position: 'absolute',
            bottom: -2,
            left: 0,
            right: 0,
            height: 4,
            backgroundColor: 'primary.main',
            borderRadius: 2,
            zIndex: 10,
          },
        }),
      }}
    >
      <TaskListCard
        task={task}
        state={state}
        isSelected={isSelected}
        isCompleted={isCompleted}
        onSelect={onSelect}
        onDoubleClick={onDoubleClick}
        {...(onMoveUp && { onMoveUp })}
        {...(onMoveDown && { onMoveDown })}
        {...(canMoveUp !== undefined && { canMoveUp })}
        {...(canMoveDown !== undefined && { canMoveDown })}
        {...(tags && { tags })}
        {...(folderPath && { folderPath })}
        {...(fieldVisibility && { fieldVisibility })}
      />
    </Box>
  );
};
