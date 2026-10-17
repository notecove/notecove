/**
 * Kanban Column Component
 *
 * A droppable column in the Kanban board containing task cards.
 * Phase 4: Kanban (Desktop)
 */

import React, { useId, useMemo, useRef } from 'react';
import { useDrop } from 'react-dnd';
import { Box, Typography, Paper } from '@mui/material';
import { describeColumnSort, parseColumnSort } from '@notecove/shared';
import { DraggableTaskCard, ItemTypes, type TaskDragItem } from './DraggableTaskCard';
import type { TaskCardData } from '../TaskCard';
import type { TaskFieldVisibilityConfig } from '../../types/electron';

/** Column configuration */
export interface KanbanColumnConfig {
  id: string;
  name: string;
  stateId?: string;
  filter?: string;
  color?: string;
  /** Card sort (JSON, see ColumnSort in @notecove/shared); absent means manual order */
  sort?: string;
  order: number;
}

/** Task with additional data for the card */
export interface KanbanTask extends TaskCardData {
  taskId: string;
  projectId: string;
}

interface KanbanColumnProps {
  column: KanbanColumnConfig;
  tasks: KanbanTask[];
  selectedTaskId?: string | null;
  /** Whether this is a custom (filter-based) board vs state-based */
  isCustomBoard?: boolean;
  /** For custom boards: check if a task can be dropped in this column */
  canAcceptTask?: (taskId: string, columnId: string) => boolean;
  onTaskClick: (taskId: string, event: React.MouseEvent) => void;
  onTaskDoubleClick?: (taskId: string) => void;
  onTaskContextMenu?: (event: React.MouseEvent, taskId: string) => void;
  onTaskDrop: (taskId: string, columnId: string, stateId: string | null) => void;
  /** Callback for reordering within column (custom boards) */
  onTaskReorder?: (taskId: string, columnId: string, targetIndex: number) => void;
  /** Keyboard alternative to dragging a card to another column (-1 previous, 1 next) */
  onTaskKeyboardMove?: (taskId: string, direction: -1 | 1) => void;
  /** Set of multi-selected task IDs for visual feedback */
  selectedTaskIds?: Set<string>;
  /** Which fields to show on each task card */
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

/**
 * Pure predicate used by the column's useDrop hook (and unit-tested directly).
 *
 * Custom boards define columns via filter expressions, not state mappings, so
 * cross-column drops have no clear semantics. They are banned; only within-
 * column reordering (handled by DraggableTaskCard) is permitted.
 */
export function canDropTask(
  item: TaskDragItem,
  column: KanbanColumnConfig,
  tasks: KanbanTask[],
  isCustomBoard: boolean,
  canAcceptTask: ((taskId: string, columnId: string) => boolean) | undefined
): boolean {
  if (tasks.some((t) => t.taskId === item.taskId)) {
    return false;
  }
  if (isCustomBoard) {
    return canAcceptTask ? canAcceptTask(item.taskId, column.id) : false;
  }
  return item.stateId !== column.stateId;
}

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  tasks,
  selectedTaskId,
  isCustomBoard = false,
  canAcceptTask,
  onTaskClick,
  onTaskDoubleClick,
  onTaskContextMenu,
  onTaskDrop,
  onTaskReorder,
  onTaskKeyboardMove,
  selectedTaskIds,
  fieldVisibility,
}) => {
  const headingId = useId();
  // A sorted column has no manual ordering, so it neither reorders cards nor shows why
  const sortSummary = useMemo(() => {
    const sort = parseColumnSort(column.sort);
    return sort ? describeColumnSort(sort) : null;
  }, [column.sort]);
  // Set up drop zone
  const [{ isOver, canDrop, isDragging }, drop] = useDrop(
    () => ({
      accept: ItemTypes.TASK,
      drop: (item: TaskDragItem) => {
        onTaskDrop(item.taskId, column.id, column.stateId ?? null);
      },
      canDrop: (item: TaskDragItem) =>
        canDropTask(item, column, tasks, isCustomBoard, canAcceptTask),
      collect: (monitor) => ({
        isOver: monitor.isOver(),
        canDrop: monitor.canDrop(),
        isDragging: monitor.getItem() !== null,
      }),
    }),
    [column.id, column.stateId, tasks, isCustomBoard, canAcceptTask, onTaskDrop]
  );

  // Show drop indicator when dragging (even if not directly over)
  const showDropIndicator = isDragging && canDrop;

  // Preserve the column's vertical scroll position across drag operations.
  // The HTML5 drag backend can autoscroll the column while the user drags,
  // leaving scrollTop at 0 after the drop. We save on dragstart (bubbles from
  // the card) and restore on dragend (also bubbles from the drag source).
  const taskListRef = useRef<HTMLDivElement>(null);
  const savedScrollTop = useRef(0);
  const handleDragStart = () => {
    savedScrollTop.current = taskListRef.current?.scrollTop ?? 0;
  };
  const handleDragEnd = () => {
    if (taskListRef.current) {
      taskListRef.current.scrollTop = savedScrollTop.current;
    }
  };

  return (
    <Paper
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      ref={drop as unknown as React.Ref<HTMLDivElement>}
      elevation={0}
      component="section"
      aria-labelledby={headingId}
      data-testid={`kanban-column-${column.stateId || column.id}`}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        minWidth: 280,
        maxWidth: 320,
        width: 300,
        height: '100%',
        backgroundColor: isOver && canDrop ? 'action.hover' : 'background.default',
        border: showDropIndicator ? '2px dashed' : '1px solid',
        borderColor:
          isOver && canDrop ? 'primary.main' : showDropIndicator ? 'primary.light' : 'divider',
        borderRadius: 1,
        transition: 'all 0.2s ease',
        flexShrink: 0,
        // Subtle glow effect when this column can accept drop
        boxShadow: showDropIndicator ? '0 0 8px rgba(25, 118, 210, 0.3)' : 'none',
      }}
    >
      {/* Column Header */}
      <Box
        sx={{
          padding: 1.5,
          borderBottom: '1px solid',
          borderBottomColor: 'divider',
          backgroundColor: column.color ? `${column.color}15` : undefined,
          borderTopLeftRadius: 4,
          borderTopRightRadius: 4,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {/* Color indicator */}
          {column.color && (
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                backgroundColor: column.color,
              }}
            />
          )}
          <Typography
            id={headingId}
            component="h3"
            variant="subtitle2"
            sx={{
              fontWeight: 600,
            }}
          >
            {column.name}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              backgroundColor: 'action.selected',
              borderRadius: 1,
              px: 0.75,
              py: 0.25,
              fontWeight: 500,
            }}
          >
            {tasks.length}
          </Typography>
        </Box>
        {sortSummary && (
          <Typography
            variant="caption"
            color="text.secondary"
            data-testid="column-sort-summary"
            sx={{ display: 'block', mt: 0.5 }}
          >
            {sortSummary}
          </Typography>
        )}
      </Box>

      {/* Task List */}
      <Box
        ref={taskListRef}
        role={tasks.length > 0 ? 'list' : undefined}
        aria-label={tasks.length > 0 ? `${column.name} tasks` : undefined}
        data-testid="task-list-scroll-container"
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        sx={{
          flex: 1,
          padding: 1,
          overflowY: 'auto',
          minHeight: 200,
        }}
      >
        {tasks.length === 0 ? (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: 'text.secondary',
              opacity: 0.5,
            }}
          >
            <Typography variant="body2">No tasks</Typography>
          </Box>
        ) : (
          tasks.map((task, index) => (
            <DraggableTaskCard
              key={task.taskId}
              task={task}
              index={index}
              selected={selectedTaskId === task.taskId}
              isMultiSelected={selectedTaskIds?.has(task.taskId) ?? false}
              onClick={(e) => {
                e.stopPropagation();
                onTaskClick(task.taskId, e);
              }}
              {...(onTaskDoubleClick && {
                onDoubleClick: () => onTaskDoubleClick(task.taskId),
              })}
              {...(onTaskContextMenu && {
                onContextMenu: (e: React.MouseEvent) => onTaskContextMenu(e, task.taskId),
              })}
              {...(onTaskReorder &&
                !sortSummary && {
                  onReorder: (dragTaskId: string, hoverIndex: number) =>
                    onTaskReorder(dragTaskId, column.id, hoverIndex),
                })}
              {...(onTaskKeyboardMove && {
                onKeyboardMove: (direction: -1 | 1) => onTaskKeyboardMove(task.taskId, direction),
              })}
              {...(fieldVisibility && { fieldVisibility })}
            />
          ))
        )}
      </Box>
    </Paper>
  );
};
