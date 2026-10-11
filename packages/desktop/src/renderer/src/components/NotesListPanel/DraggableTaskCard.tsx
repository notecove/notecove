/**
 * Draggable Task Card Component
 *
 * Wraps TaskCard with drag functionality.
 * - Always uses type TASK so both folder-move drops AND reorder drops work
 * - When manual sort: hovering over other tasks triggers reorder; handle shown as visual cue
 * - Dropping on a folder node moves the task (works in any sort mode)
 *
 * Drag items are IMMUTABLE — reorder position is calculated from DOM bounding
 * rects + mouse position (following the KanbanBoard pattern), never by mutating
 * the drag item's index field.
 */

import React, { useRef, useEffect } from 'react';
import { useDrag, useDrop } from 'react-dnd';
import { getEmptyImage } from 'react-dnd-html5-backend';
import { Box } from '@mui/material';
import { DragIndicator as DragIndicatorIcon } from '@mui/icons-material';
import { TaskCard, type TaskCardData } from '../TaskCard/TaskCard';

// Drag types for react-dnd
export const ItemTypes = {
  NOTE: 'note',
  TASK: 'task',
  TASK_REORDER: 'task_reorder',
};

interface DraggableTaskCardProps {
  task: TaskCardData & { sdId: string; folderId: string | null };
  selected?: boolean;
  isMultiSelected?: boolean;
  selectedTaskIds?: Set<string>;
  onClick?: (event: React.MouseEvent) => void;
  onDoubleClick?: () => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  isManualSort?: boolean;
  onReorder?: (dragId: string, hoverId: string) => void;
  /** Called when drag ends. Pass null to signal cancellation (e.g. folder move). */
  onReorderEnd?: (itemId: string | null) => void;
}

const DraggableTaskCardBase: React.FC<DraggableTaskCardProps> = ({
  task,
  selected,
  isMultiSelected,
  selectedTaskIds,
  onClick,
  onDoubleClick,
  onContextMenu,
  isManualSort = false,
  onReorder,
  onReorderEnd,
}) => {
  const ref = useRef<HTMLDivElement>(null);

  // Refs for values that change during drag — prevents hook recreation
  const onReorderEndRef = useRef(onReorderEnd);
  onReorderEndRef.current = onReorderEnd;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const isManualSortRef = useRef(isManualSort);
  isManualSortRef.current = isManualSort;

  // Callback refs — always call the latest version; enables memo to skip these props
  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;
  const onContextMenuRef = useRef(onContextMenu);
  onContextMenuRef.current = onContextMenu;
  const onDoubleClickRef = useRef(onDoubleClick);
  onDoubleClickRef.current = onDoubleClick;

  // selectedTaskIds ref — useDrag item factory reads current value without adding to deps
  const selectedTaskIdsRef = useRef(selectedTaskIds);
  selectedTaskIdsRef.current = selectedTaskIds;

  // Always type TASK so folder drops work. Item is IMMUTABLE after creation.
  const [{ isDragging }, drag, preview] = useDrag(
    () => ({
      type: ItemTypes.TASK,
      item: () => {
        const ids =
          selectedTaskIdsRef.current &&
          selectedTaskIdsRef.current.size > 0 &&
          selectedTaskIdsRef.current.has(task.id)
            ? Array.from(selectedTaskIdsRef.current)
            : [task.id];
        return {
          id: task.id,
          // Folder-move data (used by DroppableFolderNode)
          taskIds: ids,
          taskId: task.id,
          sdId: task.sdId,
          taskTitle: task.title || 'Untitled Task',
          count: ids.length,
        };
      },
      end: (dragItem, monitor) => {
        if (!dragItem) return;
        if (isManualSortRef.current) {
          const result = monitor.getDropResult<{ reorder?: boolean }>();
          const wasFolderDrop = monitor.didDrop() && !result?.reorder;
          onReorderEndRef.current?.(wasFolderDrop ? null : dragItem.id);
        }
      },
      collect: (monitor) => ({
        isDragging: monitor.isDragging(),
      }),
    }),
    [task.id, task.sdId, task.title]
  );

  // Reorder drop zone — accepts TASK, moves drag item to this item's position
  const [{ isOver }, drop] = useDrop(
    () => ({
      accept: ItemTypes.TASK,
      hover: (dragItem: { id: string }) => {
        if (!isManualSortRef.current) return;
        if (dragItem.id === task.id) return;
        onReorderRef.current?.(dragItem.id, task.id);
      },
      drop: () => ({ reorder: true }),
      collect: (monitor) => ({
        isOver: monitor.isOver(),
      }),
    }),
    [task.id]
  );

  // Attach both drag and drop connectors to the container
  drag(drop(ref));

  // Use empty image as drag preview
  useEffect(() => {
    preview(getEmptyImage(), { captureDraggingState: true });
  }, [preview]);

  return (
    <Box
      ref={ref}
      role="listitem"
      sx={{
        opacity: isDragging ? 0.4 : 1,
        cursor: 'move',
        backgroundColor: isMultiSelected ? 'rgba(33, 150, 243, 0.12)' : 'transparent',
        borderRadius: 1,
        borderTop: isOver && isManualSort ? '2px solid' : undefined,
        borderTopColor: isOver && isManualSort ? 'primary.main' : undefined,
        '&:hover': {
          backgroundColor: isMultiSelected ? 'rgba(33, 150, 243, 0.2)' : undefined,
        },
        display: 'flex',
        alignItems: 'stretch',
      }}
    >
      {isManualSort && (
        <Box
          data-testid="task-drag-handle"
          sx={{
            display: 'flex',
            alignItems: 'center',
            px: 0.5,
            cursor: 'grab',
            color: 'text.secondary',
            '&:hover': { color: 'text.primary' },
          }}
        >
          <DragIndicatorIcon fontSize="small" />
        </Box>
      )}
      <Box sx={{ flex: 1 }}>
        <TaskCard
          task={task}
          selected={selected ?? false}
          {...(onClick && { onClick: (e: React.MouseEvent) => onClickRef.current?.(e) })}
          {...(onDoubleClick && { onDoubleClick: () => onDoubleClickRef.current?.() })}
          {...(onContextMenu && {
            onContextMenu: (e: React.MouseEvent) => onContextMenuRef.current?.(e),
          })}
        />
      </Box>
    </Box>
  );
};

function taskCardAreEqual(prev: DraggableTaskCardProps, next: DraggableTaskCardProps): boolean {
  // Callbacks and selectedTaskIds are handled via refs — skip them in comparison.
  // task objects are always constructed inline at the call site, so reference
  // equality always fails — compare the individual fields that affect rendering.
  if (prev.task !== next.task) {
    const p = prev.task;
    const n = next.task;
    if (
      p.id !== n.id ||
      p.title !== n.title ||
      p.modified !== n.modified ||
      p.pinned !== n.pinned ||
      p.stateName !== n.stateName ||
      p.stateColor !== n.stateColor ||
      p.priority !== n.priority ||
      p.isTerminal !== n.isTerminal ||
      p.hasDescription !== n.hasDescription ||
      p.folderPath !== n.folderPath ||
      p.childCount !== n.childCount ||
      p.hasUncompletedBlockers !== n.hasUncompletedBlockers ||
      p.tags !== n.tags ||
      p.typeNames.join(',') !== n.typeNames.join(',')
    ) {
      return false;
    }
  }
  return (
    prev.selected === next.selected &&
    prev.isMultiSelected === next.isMultiSelected &&
    prev.isManualSort === next.isManualSort
  );
}

export const DraggableTaskCard = React.memo(DraggableTaskCardBase, taskCardAreEqual);
