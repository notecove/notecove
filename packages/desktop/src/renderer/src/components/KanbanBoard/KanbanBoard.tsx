/**
 * Kanban Board Component
 *
 * Main Kanban board displaying columns with draggable task cards.
 * Phase 4: Kanban (Desktop)
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Typography } from '@mui/material';
import {
  countMatchingCriteria,
  getFolderPathForNote,
  parseColumnSort,
  sortTasksByColumnSort,
  type SortableTask,
} from '@notecove/shared';
import type { FolderInfo } from '@notecove/shared';
import { KanbanColumn, type KanbanColumnConfig, type KanbanTask } from './KanbanColumn';
import { useStorageDirectories } from '../../contexts/StorageDirectoryContext';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import { useNoteTags } from '../../hooks/useNoteTags';
import { buildAncestorMap, toFilterableTask } from '../../utils/project-adhoc-filter';
import type { TaskCache, TaskFieldVisibilityConfig } from '../../types/electron';

/** Board position entry from the database */
interface BoardPositionEntry {
  taskId: string;
  columnId: string | null;
  position: number;
}

interface KanbanBoardProps {
  /** Board configuration */
  board: {
    id: string;
    name: string;
    boardType: 'state-based' | 'custom';
    columns: KanbanColumnConfig[];
  };
  /** Tasks to display (may already be narrowed by an ad hoc filter) */
  tasks: TaskCache[];
  /**
   * All tasks of the project, used to resolve ancestry for subtree column filters
   * when `tasks` has been narrowed. Defaults to `tasks`.
   */
  allTasks?: TaskCache[];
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
  /** Board positions for custom boards (taskId -> column/position) */
  boardPositions?: BoardPositionEntry[] | undefined;
  /** Callback when a task is clicked */
  onTaskClick: (taskId: string, event: React.MouseEvent) => void;
  /** Callback when a task is double-clicked */
  onTaskDoubleClick?: (taskId: string) => void;
  /** Callback when a task is right-clicked */
  onTaskContextMenu?: (event: React.MouseEvent, taskId: string) => void;
  /** Callback when task state changes (from drag-drop on state-based boards) */
  onTaskStateChange: (taskId: string, stateId: string) => Promise<void>;
  /** Callback when task position changes (from drag-drop on custom boards) */
  onTaskPositionChange?: (taskId: string, columnId: string, position: number) => Promise<void>;
  /** Set of multi-selected task IDs for visual feedback */
  selectedTaskIds?: Set<string>;
  /** Which fields to show on task cards */
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
  /** Project type IDs in display order, used by columns sorted by type */
  typeOrder?: string[];
}

const NO_TYPE_ORDER: string[] = [];

/** Map a TaskCache to a KanbanTask with display data */
function mapTaskToKanbanTask(
  task: TaskCache,
  states: KanbanBoardProps['states'],
  projectSlugPrefix: string,
  projectId: string,
  folders: FolderInfo[],
  getSdName: (sdId: string) => string | undefined,
  activeSdId: string | null,
  tagsMap?: Record<string, { id: string; name: string }[]>
): KanbanTask {
  const state = states.find((s) => s.id === task.stateId);

  // Compute folder path (same logic as NotesListPanel's getNoteFolderPath)
  const includeSdName = activeSdId != null && task.sdId !== activeSdId;
  const sdName = includeSdName ? (getSdName(task.sdId) ?? task.sdId) : undefined;
  const folderPath = getFolderPathForNote(task.folderId, sdName, folders);

  const mapped = {
    // TaskCardData fields
    id: task.id,
    title: task.title || 'Untitled Task',
    projectSlugPrefix,
    slug: task.slug,
    stateId: task.stateId,
    stateName: state?.name ?? 'Unknown',
    stateColor: state?.color ?? '#888888',
    priority: task.priority,
    typeNames: task.typeNames ?? [],
    hasUncompletedBlockers: task.hasUncompletedBlockers ?? false,
    childCount: task.childCount ?? 0,
    modified: task.modified,
    isTerminal: state?.isTerminal ?? false,
    pinned: task.pinned,
    hasDescription: (task.contentPreview || '').trim() !== '',
    folderPath,
    ...(tagsMap?.[task.id] && { tags: tagsMap[task.id] }),
    commentCount: task.commentCount ?? 0,
    // Additional fields for drag
    taskId: task.id,
    projectId,
  };

  console.log(
    `[mapTaskToKanbanTask] Mapped ${task.id.substring(0, 8)}..., title: "${mapped.title}", state: ${task.stateId} -> ${mapped.stateName}, modified: ${task.modified}`
  );

  return mapped;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  board,
  tasks,
  allTasks,
  states,
  projectSlugPrefix,
  projectId,
  selectedTaskId,
  boardPositions,
  onTaskClick,
  onTaskDoubleClick,
  onTaskContextMenu,
  onTaskStateChange,
  onTaskPositionChange,
  selectedTaskIds,
  fieldVisibility,
  typeOrder = NO_TYPE_ORDER,
}) => {
  console.log(
    `[KanbanBoard] Rendered with ${tasks.length} tasks, board: ${board.name}, selected: ${selectedTaskId?.substring(0, 8) ?? 'none'}`
  );

  // Get folder context for folder path display
  const { getSdName, getAllFolders } = useStorageDirectories();
  const allFolders = useMemo(() => getAllFolders(), [getAllFolders]);

  // Determine active SD from the first task (tasks in a project share the same SD)
  const activeSdId = useMemo(() => {
    const firstTask = tasks.find((t) => t != null && !t.deleted);
    return firstTask?.sdId ?? null;
  }, [tasks]);

  // Bulk-fetch tags for all visible tasks
  const taskIds = useMemo(
    () => tasks.filter((t) => t != null && !t.deleted).map((t) => t.id),
    [tasks]
  );
  const tagsMap = useNoteTags(taskIds);

  // Ancestry for subtree column filters (from the unfiltered task list)
  const ancestorMap = useMemo(
    () => buildAncestorMap((allTasks ?? tasks).filter((t) => t != null)),
    [allTasks, tasks]
  );

  // Guard against concurrent reorder operations (hover fires continuously)
  const reorderInProgress = useRef(false);

  // Create a map of positions by taskId for quick lookup
  const positionsByTaskId = useMemo(() => {
    const map = new Map<string, BoardPositionEntry>();
    if (boardPositions) {
      for (const pos of boardPositions) {
        map.set(pos.taskId, pos);
      }
    }
    return map;
  }, [boardPositions]);

  // Group tasks by column (based on stateId for state-based boards)
  const tasksByColumn = useMemo(() => {
    console.log(`[KanbanBoard] Recomputing tasksByColumn with ${tasks.length} tasks`);
    console.log(
      `[KanbanBoard] Board columns:`,
      board.columns.map((c) => ({ id: c.id, name: c.name, stateId: c.stateId }))
    );
    const result: Record<string, KanbanTask[]> = {};

    // Initialize all columns with empty arrays
    for (const column of board.columns) {
      result[column.id] = [];
    }

    // Group tasks
    for (const task of tasks) {
      // Skip null/undefined or deleted tasks
      if (task == null || task.deleted) continue;

      if (board.boardType === 'state-based') {
        // Find column by stateId
        const column = board.columns.find((c) => c.stateId === task.stateId);
        if (column) {
          const kanbanTask = mapTaskToKanbanTask(
            task,
            states,
            projectSlugPrefix,
            projectId,
            allFolders,
            getSdName,
            activeSdId,
            tagsMap
          );
          console.log(
            `[KanbanBoard] Adding task ${task.id.substring(0, 8)}... to column "${column.name}" (stateId: ${column.stateId})`
          );
          result[column.id]?.push(kanbanTask);
        } else {
          console.warn(
            `[KanbanBoard] No column found for task ${task.id.substring(0, 8)}... with stateId: ${task.stateId}`
          );
        }
      } else {
        // Custom boards: build filterable task for filter checking
        const filterableTask = toFilterableTask(task, { states, ancestors: ancestorMap, tagsMap });

        // Check for explicit position first, but verify it still matches the column's filter
        const explicitPosition = positionsByTaskId.get(task.id);

        if (explicitPosition && explicitPosition.columnId) {
          const column = board.columns.find((c) => c.id === explicitPosition.columnId);
          if (column && countMatchingCriteria(filterableTask, column.filter) >= 0) {
            const kanbanTask = mapTaskToKanbanTask(
              task,
              states,
              projectSlugPrefix,
              projectId,
              allFolders,
              getSdName,
              activeSdId
            );
            result[column.id]?.push(kanbanTask);
            continue; // Explicit position is valid and matches filter
          }
        }

        // Fall back to filter matching - task appears in the MOST SPECIFIC matching column
        let bestColumn: KanbanColumnConfig | null = null;
        let bestScore = -1;

        // Sort columns by order to ensure consistent tie-breaking
        const sortedColumns = [...board.columns].sort((a, b) => a.order - b.order);

        for (const column of sortedColumns) {
          const score = countMatchingCriteria(filterableTask, column.filter);
          if (score > bestScore) {
            bestScore = score;
            bestColumn = column;
          }
        }

        if (bestColumn && bestScore >= 0) {
          const kanbanTask = mapTaskToKanbanTask(
            task,
            states,
            projectSlugPrefix,
            projectId,
            allFolders,
            getSdName,
            activeSdId,
            tagsMap
          );
          result[bestColumn.id]?.push(kanbanTask);
        }
      }
    }

    // A column with a sort orders by it (pinned first) and ignores manual positions
    const taskById = new Map(tasks.filter((t) => t != null).map((t) => [t.id, t]));
    const toSortable = (kt: KanbanTask): SortableTask => {
      const t = taskById.get(kt.taskId);
      return {
        priority: t?.priority ?? null,
        createdAt: t?.created ?? 0,
        modifiedAt: t?.modified ?? kt.modified,
        typeIds: t?.typeIds ?? (t?.typeId ? [t.typeId] : []),
        stateId: t?.stateId ?? kt.stateId,
        hashtags: (tagsMap[kt.taskId] ?? []).map((tag) => tag.name),
      };
    };
    const columnSorts = new Map(board.columns.map((c) => [c.id, parseColumnSort(c.sort)]));
    const stateOrder = [...states].sort((a, b) => a.order - b.order).map((s) => s.id);

    // Sort tasks in each column: pinned first, then explicit position, then modified date
    for (const columnId in result) {
      const columnSort = columnSorts.get(columnId);
      const columnTasks = result[columnId];
      if (columnSort && columnTasks) {
        const orderBySort = (items: KanbanTask[]) =>
          sortTasksByColumnSort(items, toSortable, columnSort, typeOrder, stateOrder);
        result[columnId] = [
          ...orderBySort(columnTasks.filter((t) => t.pinned)),
          ...orderBySort(columnTasks.filter((t) => !t.pinned)),
        ];
        continue;
      }
      columnTasks?.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const posA = positionsByTaskId.get(a.taskId);
        const posB = positionsByTaskId.get(b.taskId);
        // Tasks with positions come first, sorted by position
        if (posA && posB) {
          return posA.position - posB.position;
        }
        if (posA) return -1;
        if (posB) return 1;
        // Fall back to modified date (most recent first)
        return b.modified - a.modified;
      });
    }

    return result;
  }, [
    board.columns,
    board.boardType,
    tasks,
    states,
    projectSlugPrefix,
    projectId,
    positionsByTaskId,
    allFolders,
    getSdName,
    activeSdId,
    tagsMap,
    ancestorMap,
    typeOrder,
  ]);

  // Handle task drop on column (from cross-column drop)
  const handleTaskDrop = async (taskId: string, columnId: string, stateId: string | null) => {
    if (board.boardType === 'custom' && onTaskPositionChange) {
      // For custom boards, save the position
      // Calculate a position at the end of the column
      const tasksInColumn = tasksByColumn[columnId] ?? [];
      const lastTask = tasksInColumn[tasksInColumn.length - 1];
      const lastPosition = lastTask ? (positionsByTaskId.get(lastTask.taskId)?.position ?? 0) : 0;
      const newPosition = lastPosition + 1024;

      await onTaskPositionChange(taskId, columnId, newPosition);
    } else if (stateId) {
      // For state-based boards, change the state
      await onTaskStateChange(taskId, stateId);
    }
  };

  // Keyboard alternative to dragging a card between columns (WCAG 2.5.7). State-based boards only:
  // custom boards ban cross-column moves.
  const [announcement, setAnnouncement] = useState('');
  const pendingFocusTaskId = useRef<string | null>(null);
  const sortedColumns = board.columns.slice().sort((a, b) => a.order - b.order);
  const handleKeyboardMove = async (
    taskId: string,
    fromColumnId: string,
    direction: -1 | 1
  ): Promise<void> => {
    const from = sortedColumns.findIndex((c) => c.id === fromColumnId);
    const target = sortedColumns[from + direction];
    if (from < 0 || !target?.stateId) return;
    const task = (tasksByColumn[fromColumnId] ?? []).find((t) => t.taskId === taskId);
    // Set before the call: the card may remount before the promise settles
    pendingFocusTaskId.current = taskId;
    try {
      await handleTaskDrop(taskId, target.id, target.stateId);
      setAnnouncement(`Moved ${task?.title ?? 'task'} to ${target.name}`);
    } catch (error) {
      // Nothing moved: do not announce a move or pull focus on a later unrelated update
      pendingFocusTaskId.current = null;
      console.error('[KanbanBoard] Keyboard move failed:', error);
    }
  };
  // The card remounts in its new column; give it focus back so keyboard users can keep moving it
  useEffect(() => {
    const id = pendingFocusTaskId.current;
    if (!id) return;
    const card = document.querySelector<HTMLElement>(`[data-testid="task-card-${id}"]`);
    if (card) {
      card.focus();
      pendingFocusTaskId.current = null;
    }
  }, [tasksByColumn]);

  // Handle task reordering within a column
  const handleTaskReorder = async (taskId: string, columnId: string, targetIndex: number) => {
    if (!onTaskPositionChange || reorderInProgress.current) return;

    const tasksInColumn = tasksByColumn[columnId] ?? [];

    // Find current task position in the list (if in same column)
    const currentIndex = tasksInColumn.findIndex((t) => t.taskId === taskId);
    if (currentIndex === targetIndex || currentIndex === targetIndex - 1) {
      // No change needed
      return;
    }

    reorderInProgress.current = true;
    try {
      // Ensure all tasks in the column have explicit positions.
      // The sort places positioned tasks before unpositioned ones, so if only the
      // dragged task gets a position it always jumps to the top. Fix by assigning
      // positions to every unpositioned task based on current render order first.
      const unpositioned = tasksInColumn.filter(
        (t) => !positionsByTaskId.has(t.taskId) && t.taskId !== taskId
      );
      if (unpositioned.length > 0) {
        await Promise.all(
          unpositioned.map((t) => {
            const idx = tasksInColumn.indexOf(t);
            return onTaskPositionChange(t.taskId, columnId, (idx + 1) * 1024);
          })
        );
      }

      // Helper: get a task's effective position (explicit or index-based virtual)
      const getPos = (task: KanbanTask, idx: number): number => {
        return positionsByTaskId.get(task.taskId)?.position ?? (idx + 1) * 1024;
      };

      // Calculate new position between adjacent tasks
      let newPosition: number;

      if (targetIndex === 0) {
        // Insert at the beginning
        const firstTask = tasksInColumn[0];
        const firstPosition = firstTask ? getPos(firstTask, 0) : 1024;
        newPosition = firstPosition / 2;
      } else if (targetIndex >= tasksInColumn.length) {
        // Insert at the end
        const lastTask = tasksInColumn[tasksInColumn.length - 1];
        const lastPosition = lastTask ? getPos(lastTask, tasksInColumn.length - 1) : 0;
        newPosition = lastPosition + 1024;
      } else {
        // Insert between two tasks
        const taskBefore = tasksInColumn[targetIndex - 1];
        const taskAfter = tasksInColumn[targetIndex];
        const posBefore = taskBefore ? getPos(taskBefore, targetIndex - 1) : 0;
        const posAfter = taskAfter ? getPos(taskAfter, targetIndex) : posBefore + 2048;
        newPosition = (posBefore + posAfter) / 2;
      }

      await onTaskPositionChange(taskId, columnId, newPosition);
    } finally {
      reorderInProgress.current = false;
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
      <LiveAnnouncement message={announcement} />
      {sortedColumns.map((column) => (
        <KanbanColumn
          key={column.id}
          column={column}
          tasks={tasksByColumn[column.id] ?? []}
          selectedTaskId={selectedTaskId ?? null}
          isCustomBoard={board.boardType === 'custom'}
          onTaskClick={onTaskClick}
          onTaskDrop={(taskId, columnId, stateId) => void handleTaskDrop(taskId, columnId, stateId)}
          {...(board.boardType !== 'custom' && {
            onTaskKeyboardMove: (taskId: string, direction: -1 | 1) => {
              void handleKeyboardMove(taskId, column.id, direction);
            },
          })}
          {...(onTaskDoubleClick && { onTaskDoubleClick })}
          {...(onTaskContextMenu && { onTaskContextMenu })}
          {...(selectedTaskIds && { selectedTaskIds })}
          {...(fieldVisibility && { fieldVisibility })}
          {...(onTaskPositionChange && {
            onTaskReorder: (taskId, columnId, targetIndex) =>
              void handleTaskReorder(taskId, columnId, targetIndex),
          })}
        />
      ))}
    </Box>
  );
};
