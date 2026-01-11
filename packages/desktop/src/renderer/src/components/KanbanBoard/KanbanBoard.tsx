/**
 * Kanban Board Component
 *
 * Main Kanban board displaying columns with draggable task cards.
 * Phase 4: Kanban (Desktop)
 */

import React, { useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import { KanbanColumn, type KanbanColumnConfig, type KanbanTask } from './KanbanColumn';
import type { TaskCache } from '../../types/electron';

interface KanbanBoardProps {
  /** Board configuration */
  board: {
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: KanbanColumnConfig[];
  };
  /** All tasks for this project */
  tasks: TaskCache[];
  /** Project states for mapping */
  states: Array<{
    id: string;
    name: string;
    color: string;
    isTerminal: boolean;
    order: number;
  }>;
  /** Project slug prefix for task slugs */
  projectSlugPrefix: string;
  /** Project ID */
  projectId: string;
  /** Currently selected task */
  selectedTaskId?: string | null;
  /** Callback when a task is clicked */
  onTaskClick: (taskId: string) => void;
  /** Callback when a task is double-clicked */
  onTaskDoubleClick?: (taskId: string) => void;
  /** Callback when task state changes (from drag-drop) */
  onTaskStateChange: (taskId: string, stateId: string) => Promise<void>;
}

/** Map a TaskCache to a KanbanTask with display data */
function mapTaskToKanbanTask(
  task: TaskCache,
  states: KanbanBoardProps['states'],
  projectSlugPrefix: string,
  projectId: string
): KanbanTask {
  const state = states.find((s) => s.id === task.stateId);

  return {
    // TaskCardData fields
    id: task.id,
    title: task.title || 'Untitled Task',
    projectSlugPrefix,
    stateName: state?.name ?? 'Unknown',
    stateColor: state?.color ?? '#888888',
    priority: task.priority,
    typeName: task.typeName ?? null,
    color: task.color ?? null,
    hasUncompletedBlockers: task.hasUncompletedBlockers ?? false,
    childCount: task.childCount ?? 0,
    modified: task.modified,
    isTerminal: state?.isTerminal ?? false,
    // Additional fields for drag
    taskId: task.id,
    projectId,
    stateId: task.stateId,
  };
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  board,
  tasks,
  states,
  projectSlugPrefix,
  projectId,
  selectedTaskId,
  onTaskClick,
  onTaskDoubleClick,
  onTaskStateChange,
}) => {
  // Group tasks by column (based on stateId for state-based boards)
  const tasksByColumn = useMemo(() => {
    const result: Record<string, KanbanTask[]> = {};

    // Initialize all columns with empty arrays
    for (const column of board.columns) {
      result[column.id] = [];
    }

    // Group tasks
    for (const task of tasks) {
      // Skip deleted tasks
      if (task.deleted) continue;

      if (board.boardType === 'state-based') {
        // Find column by stateId
        const column = board.columns.find((c) => c.stateId === task.stateId);
        if (column) {
          const kanbanTask = mapTaskToKanbanTask(task, states, projectSlugPrefix, projectId);
          result[column.id]?.push(kanbanTask);
        }
      } else {
        // Custom boards use filters - not implemented in MVP
        // For now, put all tasks in first column
        const firstColumn = board.columns[0];
        if (firstColumn) {
          const kanbanTask = mapTaskToKanbanTask(task, states, projectSlugPrefix, projectId);
          result[firstColumn.id]?.push(kanbanTask);
        }
      }
    }

    // Sort tasks in each column by modified date (most recent first)
    for (const columnId in result) {
      result[columnId]?.sort((a, b) => b.modified - a.modified);
    }

    return result;
  }, [board.columns, board.boardType, tasks, states, projectSlugPrefix, projectId]);

  // Handle task drop on column
  const handleTaskDrop = async (taskId: string, _columnId: string, stateId: string | null) => {
    if (stateId) {
      await onTaskStateChange(taskId, stateId);
    }
  };

  if (board.columns.length === 0) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          color: 'text.secondary',
        }}
      >
        <Typography variant="body1">No columns configured for this board</Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        gap: 2,
        padding: 2,
        height: '100%',
        overflowX: 'auto',
        alignItems: 'stretch',
      }}
    >
      {board.columns
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((column) => (
          <KanbanColumn
            key={column.id}
            column={column}
            tasks={tasksByColumn[column.id] ?? []}
            selectedTaskId={selectedTaskId ?? null}
            onTaskClick={onTaskClick}
            onTaskDrop={handleTaskDrop}
            {...(onTaskDoubleClick && { onTaskDoubleClick })}
          />
        ))}
    </Box>
  );
};
