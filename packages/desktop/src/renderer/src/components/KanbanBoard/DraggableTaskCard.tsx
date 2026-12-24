/**
 * Draggable Task Card Component
 *
 * Wraps a TaskCard with drag functionality for Kanban board.
 * Supports both cross-column moves and within-column reordering.
 * Phase 4: Kanban (Desktop)
 */

import React, { useEffect, useRef } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { Box } from '@mui/material';
import { TaskCard, type TaskCardData } from '../TaskCard';
import type { TaskFieldVisibilityConfig } from '../../types/electron';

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
  /** Index in the column for reordering */
  index: number;
  selected?: boolean;
  /** Whether this task is part of a multi-selection */
  isMultiSelected?: boolean;
  onClick?: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  /** Callback for reordering within column */
  onReorder?: (dragTaskId: string, hoverIndex: number) => void;
  /** Keyboard alternative to dragging between columns: -1 = previous column, 1 = next */
  onKeyboardMove?: (direction: -1 | 1) => void;
  /** Which fields to show */
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

export const DraggableTaskCard: React.FC<DraggableTaskCardProps> = ({
  task,
  index,
  selected,
  isMultiSelected,
  onClick,
  onDoubleClick,
  onContextMenu,
  onReorder,
  onKeyboardMove,
  fieldVisibility,
}) => {
  const ref = useRef<HTMLDivElement>(null);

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

  // Set up drop for reordering within column
  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: ItemTypes.TASK,
      hover: (item: TaskDragItem, monitor) => {
        if (!ref.current || !onReorder) return;

        // Don't replace items with themselves
        if (item.taskId === task.taskId) return;

        // Determine rectangle on screen
        const hoverBoundingRect = ref.current.getBoundingClientRect();
        // Get vertical middle
        const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;
        // Determine mouse position
        const clientOffset = monitor.getClientOffset();
        if (!clientOffset) return;
        // Get pixels to the top
        const hoverClientY = clientOffset.y - hoverBoundingRect.top;

        // Only perform the move when the mouse has crossed half of the item's height
        // When dragging downwards, only move when the cursor is below 50%
        // When dragging upwards, only move when the cursor is above 50%
        if (hoverClientY < hoverMiddleY) {
          // Mouse is in upper half - insert before this item
          onReorder(item.taskId, index);
        } else {
          // Mouse is in lower half - insert after this item
          onReorder(item.taskId, index + 1);
        }
      },
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [task.taskId, index, onReorder]
  );

  // Use empty image as drag preview - TaskDragLayer will render the custom preview
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  // Combine drag and drop refs
  drag(drop(ref));

  return (
    <Box
      ref={ref}
      role="listitem"
      onContextMenu={onContextMenu}
      sx={{
        opacity: isDragging ? 0.5 : 1,
        cursor: isDragging ? 'grabbing' : 'grab',
        marginBottom: 1,
        borderTop: isOver ? '2px solid' : 'none',
        borderTopColor: 'primary.main',
        paddingTop: isOver ? 0.5 : 0,
        transition: 'padding-top 0.1s ease',
      }}
    >
      <TaskCard
        task={task}
        selected={selected || isMultiSelected || false}
        focusable
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onClick?.(event as unknown as React.MouseEvent);
          } else if (event.altKey && onKeyboardMove) {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              onKeyboardMove(-1);
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              onKeyboardMove(1);
            }
          }
        }}
        {...(onClick && { onClick })}
        {...(onDoubleClick && { onDoubleClick })}
        {...(fieldVisibility && { fieldVisibility })}
      />
    </Box>
  );
};
