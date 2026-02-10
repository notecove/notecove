/**
 * Task List View Component
 *
 * Displays project tasks in a linear list format with enhanced cards.
 * Features drag-to-reorder and auto-sorts completed items to bottom.
 * Phase 5: List View Implementation
 */

import React, { useCallback } from 'react';
import { Box, Typography, CircularProgress } from '@mui/material';
import { generateKeyBetween } from 'fractional-indexing';
import { DraggableTaskListCard } from './DraggableTaskListCard';
import { ListTaskDragLayer } from './ListTaskDragLayer';
import { useProjectTasks, useProjectStates } from '../../hooks/useTasks';
import type { TaskCache } from '../../types/electron';

interface TaskListViewProps {
  /** The project ID to display */
  projectId: string;
  /** Currently selected task ID */
  selectedTaskId: string | null;
  /** Callback when a task is selected */
  onTaskSelect: (taskId: string | null) => void;
  /** Callback when a task is double-clicked (to open detail) */
  onTaskDoubleClick?: (taskId: string) => void;
}

export const TaskListView: React.FC<TaskListViewProps> = ({
  projectId,
  selectedTaskId,
  onTaskSelect,
  onTaskDoubleClick,
}) => {
  const { tasks, loading: tasksLoading } = useProjectTasks(projectId);
  const { states, loading: statesLoading } = useProjectStates(projectId);

  // Create state lookup map
  const stateMap = new Map(states.map((s) => [s.id, s]));

  // Sort tasks: incomplete first (by list_position), then completed at bottom
  // This is the source of truth for display
  const sortedTasks = React.useMemo(() => {
    const incompleteTasks: TaskCache[] = [];
    const completeTasks: TaskCache[] = [];

    tasks.forEach((task) => {
      const state = stateMap.get(task.stateId);
      if (state?.name.toLowerCase() === 'completed' || state?.name.toLowerCase() === 'done') {
        completeTasks.push(task);
      } else {
        incompleteTasks.push(task);
      }
    });

    // Sort each group by list_position (string comparison for fractional indexes)
    // Fall back to creation timestamp if no position set
    const sortFn = (a: TaskCache, b: TaskCache) => {
      const aPos = a.listPosition ?? a.position;
      const bPos = b.listPosition ?? b.position;

      // If both have positions, compare lexicographically
      if (aPos && bPos) {
        return aPos.localeCompare(bPos);
      }

      // If only one has position, it comes first
      if (aPos) return -1;
      if (bPos) return 1;

      // If neither has position, sort by creation timestamp
      return a.created - b.created;
    };

    incompleteTasks.sort(sortFn);
    completeTasks.sort(sortFn);

    return [...incompleteTasks, ...completeTasks];
  }, [tasks, stateMap]);

  // Handle task reordering
  const handleReorder = useCallback(
    (dragTaskId: string, targetIndex: number) => {
      const dragIndex = sortedTasks.findIndex((t) => t.id === dragTaskId);
      if (dragIndex === -1) return;

      // Don't reorder if dropping in the same position
      if (dragIndex === targetIndex || dragIndex === targetIndex - 1) {
        return;
      }

      // Filter out the dragged item to get the correct neighbors
      const tasksWithoutDragged = sortedTasks.filter((t) => t.id !== dragTaskId);

      // Adjust targetIndex to account for removed item
      const adjustedTarget = dragIndex < targetIndex ? targetIndex - 1 : targetIndex;

      // Calculate new fractional index position
      let newPosition: string;

      if (adjustedTarget === 0) {
        // Moving to first position
        const nextTask = tasksWithoutDragged[0];
        const nextPos = nextTask?.listPosition ?? nextTask?.position ?? null;
        newPosition = generateKeyBetween(null, nextPos);
      } else if (adjustedTarget >= tasksWithoutDragged.length) {
        // Moving to last position
        const prevTask = tasksWithoutDragged[tasksWithoutDragged.length - 1];
        const prevPos = prevTask?.listPosition ?? prevTask?.position ?? null;
        newPosition = generateKeyBetween(prevPos, null);
      } else {
        // Moving between two tasks
        const prevTask = tasksWithoutDragged[adjustedTarget - 1];
        const nextTask = tasksWithoutDragged[adjustedTarget];
        const prevPos = prevTask?.listPosition ?? prevTask?.position ?? null;
        const nextPos = nextTask?.listPosition ?? nextTask?.position ?? null;
        newPosition = generateKeyBetween(prevPos, nextPos);
      }

      // Update in database - the hook will trigger a re-render with new data
      void window.electronAPI.task.update(dragTaskId, { listPosition: newPosition });
    },
    [sortedTasks]
  );

  // Handle moving task up in the list
  const handleMoveUp = useCallback(
    (taskId: string) => {
      const currentIndex = sortedTasks.findIndex((t) => t.id === taskId);
      if (currentIndex <= 0) return; // Already at top

      const targetIndex = currentIndex - 1;
      const prevTask = sortedTasks[targetIndex];

      // Calculate new fractional index position to be before the previous task
      let newPosition: string;
      if (targetIndex === 0) {
        // Moving to first position
        const prevPos = prevTask.listPosition ?? prevTask.position ?? null;
        newPosition = generateKeyBetween(null, prevPos);
      } else {
        // Moving between two tasks
        const beforePrevTask = sortedTasks[targetIndex - 1];
        const beforePos = beforePrevTask.listPosition ?? beforePrevTask.position ?? null;
        const prevPos = prevTask.listPosition ?? prevTask.position ?? null;
        newPosition = generateKeyBetween(beforePos, prevPos);
      }

      void window.electronAPI.task.update(taskId, { listPosition: newPosition });
    },
    [sortedTasks]
  );

  // Handle moving task down in the list
  const handleMoveDown = useCallback(
    (taskId: string) => {
      const currentIndex = sortedTasks.findIndex((t) => t.id === taskId);
      if (currentIndex === -1 || currentIndex >= sortedTasks.length - 1) return; // Already at bottom

      const targetIndex = currentIndex + 1;
      const nextTask = sortedTasks[targetIndex];

      // Calculate new fractional index position to be after the next task
      let newPosition: string;
      if (targetIndex >= sortedTasks.length - 1) {
        // Moving to last position
        const nextPos = nextTask.listPosition ?? nextTask.position ?? null;
        newPosition = generateKeyBetween(nextPos, null);
      } else {
        // Moving between two tasks
        const afterNextTask = sortedTasks[targetIndex + 1];
        const nextPos = nextTask.listPosition ?? nextTask.position ?? null;
        const afterPos = afterNextTask.listPosition ?? afterNextTask.position ?? null;
        newPosition = generateKeyBetween(nextPos, afterPos);
      }

      void window.electronAPI.task.update(taskId, { listPosition: newPosition });
    },
    [sortedTasks]
  );

  if (tasksLoading || statesLoading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100%',
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (tasks.length === 0) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100%',
          color: 'text.secondary',
        }}
      >
        <Typography variant="h6" gutterBottom>
          No tasks yet
        </Typography>
        <Typography variant="body2">Create your first task to get started</Typography>
      </Box>
    );
  }

  return (
    <>
      <ListTaskDragLayer />
      <Box
        sx={{
          height: '100%',
          overflow: 'auto',
          p: 2,
        }}
      >
        {sortedTasks.map((task, index) => {
          const state = stateMap.get(task.stateId);
          const isCompleted =
            state?.name.toLowerCase() === 'completed' || state?.name.toLowerCase() === 'done';

          return (
            <DraggableTaskListCard
              key={task.id}
              task={task}
              state={state}
              isSelected={selectedTaskId === task.id}
              isCompleted={isCompleted}
              projectId={projectId}
              index={index}
              onSelect={() => onTaskSelect(task.id)}
              onDoubleClick={() => onTaskDoubleClick?.(task.id)}
              onReorder={handleReorder}
              onMoveUp={() => handleMoveUp(task.id)}
              onMoveDown={() => handleMoveDown(task.id)}
              canMoveUp={index > 0}
              canMoveDown={index < sortedTasks.length - 1}
            />
          );
        })}
      </Box>
    </>
  );
};
