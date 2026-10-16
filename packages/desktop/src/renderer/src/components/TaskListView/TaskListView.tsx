/**
 * Task List View Component
 *
 * Displays project tasks in a linear list format with enhanced cards.
 * Features drag-to-reorder and auto-sorts completed items to bottom.
 * Phase 5: List View Implementation
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
  Box,
  Typography,
  CircularProgress,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  type SelectChangeEvent,
} from '@mui/material';
import { generateKeyBetween } from 'fractional-indexing';
import { DraggableTaskListCard } from './DraggableTaskListCard';
import { ListTaskDragLayer } from './ListTaskDragLayer';
import { getFolderPathForNote } from '@notecove/shared';
import {
  useProjectTasks,
  useProjectStates,
  useProjectTypes,
  useSearchTasks,
  useProjectFieldVisibility,
} from '../../hooks/useTasks';
import { useNoteTags } from '../../hooks/useNoteTags';
import type { KanbanColumnFilter } from '@notecove/shared';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import {
  useResolvedAdhocFilter,
  filterResultMessage,
  type ProjectAdhocFilter,
} from '../../hooks/useProjectAdhocFilter';
import { useStorageDirectories } from '../../contexts/StorageDirectoryContext';
import type { TaskCache } from '../../types/electron';
import { arrayMove } from '../../utils/array-move';

type SortMode = 'manual' | 'created' | 'modified' | 'priority' | 'state' | 'type';

interface TaskListViewProps {
  /** The project ID to display */
  projectId: string;
  /** Currently selected task ID */
  selectedTaskId: string | null;
  /** Callback when a task is selected */
  onTaskSelect: (taskId: string | null) => void;
  /** Callback when a task is double-clicked (to open detail) */
  onTaskDoubleClick?: (taskId: string) => void;
  /** Search query to filter tasks (optional) */
  searchQuery?: string;
  /** Structured ad hoc filter from the filter popover (ANDed with typed operators) */
  adhocFilter?: KanbanColumnFilter;
  /** Filter state computed once by the project window; when omitted the component computes its own */
  adhoc?: ProjectAdhocFilter;
}

const NO_ADHOC_FILTER: KanbanColumnFilter = {};

export const TaskListView: React.FC<TaskListViewProps> = ({
  projectId,
  selectedTaskId,
  onTaskSelect,
  onTaskDoubleClick,
  searchQuery = '',
  adhocFilter = NO_ADHOC_FILTER,
  adhoc: adhocProp,
}) => {
  // Typed operators and the popover filter narrow the task set; only the remaining
  // free text goes to text search (2+ characters required)
  const adhoc = useResolvedAdhocFilter(adhocProp, projectId, searchQuery, adhocFilter);
  const { apply: applyAdhoc } = adhoc;
  const searchText = adhoc.text;
  const isSearchMode = searchText.length >= 2;

  // Use different hooks based on search mode
  const projectTasks = useProjectTasks(isSearchMode ? null : projectId);
  const searchTasks = useSearchTasks(isSearchMode ? searchText : '', { projectId });

  // Select the appropriate tasks based on mode
  const { tasks: rawTasks, loading: tasksLoading } = isSearchMode
    ? { tasks: searchTasks.tasks, loading: searchTasks.loading }
    : projectTasks;

  // Apply ad hoc filters (typed operators AND popover filter)
  const tasks = useMemo(
    () => applyAdhoc(rawTasks.filter((t) => t != null)),
    [rawTasks, applyAdhoc]
  );

  const { states, loading: statesLoading } = useProjectStates(projectId);
  const { types } = useProjectTypes(projectId);
  const { fieldVisibility } = useProjectFieldVisibility(projectId);
  const [sortMode, setSortMode] = useState<SortMode>('manual');
  const [isMaterializing, setIsMaterializing] = useState(false);

  // Bulk-fetch tags for all visible tasks
  const taskIds = useMemo(
    () => tasks.filter((t) => t != null && !t.deleted).map((t) => t.id),
    [tasks]
  );
  const tagsMap = useNoteTags(taskIds);

  // Get folder context for folder path display
  const { getSdName, getAllFolders } = useStorageDirectories();
  const allFolders = useMemo(() => getAllFolders(), [getAllFolders]);

  // Determine active SD from the first task
  const activeSdId = useMemo(() => {
    const firstTask = tasks.find((t) => t != null && !t.deleted);
    return firstTask?.sdId ?? null;
  }, [tasks]);

  // Helper to compute folder path for a task
  const getTaskFolderPath = useCallback(
    (folderId: string | null, sdId: string): string | null => {
      const includeSdName = activeSdId != null && sdId !== activeSdId;
      const sdName = includeSdName ? (getSdName(sdId) ?? sdId) : undefined;
      return getFolderPathForNote(folderId, sdName, allFolders);
    },
    [activeSdId, getSdName, allFolders]
  );

  // Create state lookup map
  const stateMap = useMemo(() => new Map(states.map((s) => [s.id, s])), [states]);
  const typeMap = useMemo(() => new Map(types.map((t) => [t.id, t])), [types]);

  // Sort tasks: incomplete first, then completed at bottom
  // This is the source of truth for display
  const sortedTasks = React.useMemo(() => {
    const incompleteTasks: TaskCache[] = [];
    const completeTasks: TaskCache[] = [];

    tasks.forEach((task) => {
      // Defensive: skip null/undefined tasks (data integrity issue during sync)
      if (!task || !task.id) {
        console.warn('[TaskListView] Skipping invalid task in tasks array:', task);
        return;
      }

      const state = stateMap.get(task.stateId);
      if (state?.name.toLowerCase() === 'completed' || state?.name.toLowerCase() === 'done') {
        completeTasks.push(task);
      } else {
        incompleteTasks.push(task);
      }
    });

    // Choose sort function based on mode
    let sortFn: (a: TaskCache, b: TaskCache) => number;

    switch (sortMode) {
      case 'manual':
        // Sort by list_position (string comparison for fractional indexes)
        sortFn = (a, b) => {
          const aPos = a.listPosition ?? a.position;
          const bPos = b.listPosition ?? b.position;

          // If both have positions, compare lexicographically (CASE-SENSITIVE for fractional indexing)
          if (aPos && bPos) {
            // Use simple comparison for case-sensitive lexicographic ordering
            // (localeCompare is case-insensitive by default, but fractional indexing needs case sensitivity)
            return aPos < bPos ? -1 : aPos > bPos ? 1 : 0;
          }

          // If only one has position, it comes first
          if (aPos) return -1;
          if (bPos) return 1;

          // If neither has position, sort by creation timestamp
          return a.created - b.created;
        };
        break;

      case 'created':
        // Sort by creation date (newest first)
        sortFn = (a, b) => b.created - a.created;
        break;

      case 'modified':
        // Sort by modified date (newest first)
        sortFn = (a, b) => b.modified - a.modified;
        break;

      case 'priority':
        // Sort by priority (highest first: 1 -> 5, null last)
        sortFn = (a, b) => (a.priority ?? 6) - (b.priority ?? 6);
        break;

      case 'state':
        // Sort by state order
        sortFn = (a, b) => {
          const aState = stateMap.get(a.stateId);
          const bState = stateMap.get(b.stateId);
          const aOrder = aState?.order ?? 999;
          const bOrder = bState?.order ?? 999;
          return aOrder - bOrder;
        };
        break;

      case 'type':
        // Sort by type order
        sortFn = (a, b) => {
          const aType = a.typeId ? typeMap.get(a.typeId) : null;
          const bType = b.typeId ? typeMap.get(b.typeId) : null;
          const aOrder = aType?.order ?? 999;
          const bOrder = bType?.order ?? 999;

          // If both have same order or both null, maintain stability
          if (aOrder === bOrder) {
            return 0;
          }

          // Tasks without type go to end
          if (!aType) return 1;
          if (!bType) return -1;

          return aOrder - bOrder;
        };
        break;

      default:
        sortFn = (a, b) => a.created - b.created;
    }

    // Wrap sort function to always put pinned tasks first within each group
    const pinnedSortFn = (a: TaskCache, b: TaskCache) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return sortFn(a, b);
    };

    incompleteTasks.sort(pinnedSortFn);
    completeTasks.sort(pinnedSortFn);

    const result = [...incompleteTasks, ...completeTasks];
    console.log(
      `[TaskListView] Sorted ${result.length} tasks (mode: ${sortMode}):`,
      result
        .map((t, i) => `${i}:${t.id.substring(0, 8)}(${t.listPosition ?? t.position ?? 'none'})`)
        .join(', ')
    );
    return result;
  }, [tasks, stateMap, typeMap, sortMode]);

  // Handle task reordering
  const handleReorder = useCallback(
    (dragTaskId: string, targetIndex: number) => {
      const dragIndex = sortedTasks.findIndex((t) => t.id === dragTaskId);
      if (dragIndex === -1) return;

      // Don't reorder if dropping in the same position
      if (dragIndex === targetIndex || dragIndex === targetIndex - 1) {
        return;
      }

      // If we're in a sorted mode (not manual), we need to materialize the current
      // visual order by assigning listPositions to all tasks, then apply the drag
      if (sortMode !== 'manual') {
        setIsMaterializing(true);
        // Create new order: current visual order with dragged task moved to target
        const adjustedTarget = dragIndex < targetIndex ? targetIndex - 1 : targetIndex;
        const newOrder = arrayMove(sortedTasks, dragIndex, adjustedTarget);

        // Generate listPositions for all tasks in this new order
        let prevPos: string | null = null;
        const updates: Array<Promise<void>> = [];

        for (const task of newOrder) {
          const newPos = generateKeyBetween(prevPos, null);
          updates.push(
            window.electronAPI.task.update(task.id, { listPosition: newPos }).then(() => {})
          );
          prevPos = newPos;
        }

        // Apply all updates and switch to manual mode
        void Promise.all(updates)
          .then(() => {
            setSortMode('manual');
          })
          .finally(() => {
            setIsMaterializing(false);
          });
      } else {
        // Already in manual mode - just update the dragged task's position
        const tasksWithoutDragged = sortedTasks.filter((t) => t.id !== dragTaskId);
        const adjustedTarget = dragIndex < targetIndex ? targetIndex - 1 : targetIndex;

        let newPosition: string;

        if (adjustedTarget === 0) {
          const nextTask = tasksWithoutDragged[0];
          const nextPos = nextTask?.listPosition ?? nextTask?.position ?? null;
          newPosition = generateKeyBetween(null, nextPos);
        } else if (adjustedTarget >= tasksWithoutDragged.length) {
          const prevTask = tasksWithoutDragged[tasksWithoutDragged.length - 1];
          const prevPos = prevTask?.listPosition ?? prevTask?.position ?? null;
          newPosition = generateKeyBetween(prevPos, null);
        } else {
          const prevTask = tasksWithoutDragged[adjustedTarget - 1];
          const nextTask = tasksWithoutDragged[adjustedTarget];
          const prevPos = prevTask?.listPosition ?? prevTask?.position ?? null;
          const nextPos = nextTask?.listPosition ?? nextTask?.position ?? null;
          newPosition = generateKeyBetween(prevPos, nextPos);
        }

        void window.electronAPI.task.update(dragTaskId, { listPosition: newPosition });
      }
    },
    [sortedTasks, sortMode]
  );

  // Handle moving task up in the list
  const handleMoveUp = useCallback(
    (taskId: string) => {
      const currentIndex = sortedTasks.findIndex((t) => t.id === taskId);
      if (currentIndex <= 0) return; // Already at top

      const currentTask = sortedTasks[currentIndex];
      console.log(
        `[TaskListView] Moving task ${taskId.substring(0, 8)} up from index ${currentIndex}, current listPosition: ${currentTask?.listPosition}, sortMode: ${sortMode}`
      );

      // If we're in a sorted mode, materialize the order first
      if (sortMode !== 'manual') {
        setIsMaterializing(true);
        const newOrder = arrayMove(sortedTasks, currentIndex, currentIndex - 1);

        let prevPos: string | null = null;
        const updates: Array<Promise<void>> = [];

        for (const task of newOrder) {
          const newPos = generateKeyBetween(prevPos, null);
          console.log(
            `[TaskListView] Materializing: task ${task.id.substring(0, 8)} gets position ${newPos}`
          );
          updates.push(
            window.electronAPI.task.update(task.id, { listPosition: newPos }).then(() => {})
          );
          prevPos = newPos;
        }

        void Promise.all(updates)
          .then(() => {
            setSortMode('manual');
          })
          .finally(() => {
            setIsMaterializing(false);
          });
      } else {
        // Already in manual mode
        const targetIndex = currentIndex - 1;
        const prevTask = sortedTasks[targetIndex];
        if (!prevTask) return;

        let newPosition: string;
        if (targetIndex === 0) {
          const prevPos = prevTask.listPosition ?? prevTask.position ?? null;
          console.log(`[TaskListView] Moving to top: prevPos=${prevPos}, newPos will be before it`);
          newPosition = generateKeyBetween(null, prevPos);
        } else {
          const beforePrevTask = sortedTasks[targetIndex - 1];
          const beforePos = beforePrevTask?.listPosition ?? beforePrevTask?.position ?? null;
          const prevPos = prevTask.listPosition ?? prevTask.position ?? null;
          console.log(
            `[TaskListView] Moving between tasks: beforePos=${beforePos}, prevPos=${prevPos}`
          );
          newPosition = generateKeyBetween(beforePos, prevPos);
        }

        console.log(
          `[TaskListView] Updating task ${taskId.substring(0, 8)} to new listPosition: ${newPosition}`
        );
        void window.electronAPI.task.update(taskId, { listPosition: newPosition });
      }
    },
    [sortedTasks, sortMode]
  );

  // Handle moving task down in the list
  const handleMoveDown = useCallback(
    (taskId: string) => {
      const currentIndex = sortedTasks.findIndex((t) => t.id === taskId);
      if (currentIndex === -1 || currentIndex >= sortedTasks.length - 1) return; // Already at bottom

      const currentTask = sortedTasks[currentIndex];
      console.log(
        `[TaskListView] Moving task ${taskId.substring(0, 8)} down from index ${currentIndex}, current listPosition: ${currentTask?.listPosition}, sortMode: ${sortMode}`
      );

      // If we're in a sorted mode, materialize the order first
      if (sortMode !== 'manual') {
        setIsMaterializing(true);
        const newOrder = arrayMove(sortedTasks, currentIndex, currentIndex + 1);

        let prevPos: string | null = null;
        const updates: Array<Promise<void>> = [];

        for (const task of newOrder) {
          const newPos = generateKeyBetween(prevPos, null);
          console.log(
            `[TaskListView] Materializing: task ${task.id.substring(0, 8)} gets position ${newPos}`
          );
          updates.push(
            window.electronAPI.task.update(task.id, { listPosition: newPos }).then(() => {})
          );
          prevPos = newPos;
        }

        void Promise.all(updates)
          .then(() => {
            setSortMode('manual');
          })
          .finally(() => {
            setIsMaterializing(false);
          });
      } else {
        // Already in manual mode
        const targetIndex = currentIndex + 1;
        const nextTask = sortedTasks[targetIndex];
        if (!nextTask) return;

        let newPosition: string;
        if (targetIndex >= sortedTasks.length - 1) {
          const nextPos = nextTask.listPosition ?? nextTask.position ?? null;
          console.log(`[TaskListView] Moving to end: nextPos=${nextPos}, newPos will be after it`);
          newPosition = generateKeyBetween(nextPos, null);
        } else {
          const afterNextTask = sortedTasks[targetIndex + 1];
          const nextPos = nextTask.listPosition ?? nextTask.position ?? null;
          const afterPos = afterNextTask?.listPosition ?? afterNextTask?.position ?? null;
          console.log(
            `[TaskListView] Moving between tasks: nextPos=${nextPos}, afterPos=${afterPos}`
          );
          newPosition = generateKeyBetween(nextPos, afterPos);
        }

        console.log(
          `[TaskListView] Updating task ${taskId.substring(0, 8)} to new listPosition: ${newPosition}`
        );
        void window.electronAPI.task.update(taskId, { listPosition: newPosition });
      }
    },
    [sortedTasks, sortMode]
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
        <LiveAnnouncement
          message={filterResultMessage(adhoc.active || isSearchMode, 0)}
          data-testid="filter-result-announcement"
        />
        {isSearchMode ? (
          <Typography variant="h6">No matching tasks</Typography>
        ) : (
          <>
            <Typography variant="h6" gutterBottom>
              No tasks yet
            </Typography>
            <Typography variant="body2">Create your first task to get started</Typography>
          </>
        )}
      </Box>
    );
  }

  const handleSortChange = (event: SelectChangeEvent) => {
    setSortMode(event.target.value as SortMode);
  };

  return (
    <>
      <LiveAnnouncement
        message={filterResultMessage(adhoc.active || isSearchMode, tasks.length)}
        data-testid="filter-result-announcement"
      />
      <ListTaskDragLayer />
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          overflow: 'hidden',
        }}
      >
        {/* Sort controls header */}
        <Box
          sx={{
            px: 2,
            pt: 2,
            pb: 1,
            borderBottom: '1px solid',
            borderColor: 'divider',
            flexShrink: 0,
          }}
        >
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel id="sort-select-label">Sort by</InputLabel>
            <Select
              labelId="sort-select-label"
              value={sortMode}
              label="Sort by"
              onChange={handleSortChange}
            >
              <MenuItem value="manual">Manual Order</MenuItem>
              <MenuItem value="created">Created Date</MenuItem>
              <MenuItem value="modified">Modified Date</MenuItem>
              <MenuItem value="priority">Priority</MenuItem>
              <MenuItem value="state">State</MenuItem>
              <MenuItem value="type">Type</MenuItem>
            </Select>
          </FormControl>
        </Box>

        {/* Task list */}
        <Box
          sx={{
            flex: 1,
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
                canMoveUp={index > 0 && !isMaterializing}
                canMoveDown={index < sortedTasks.length - 1 && !isMaterializing}
                {...(tagsMap[task.id] && { tags: tagsMap[task.id] })}
                folderPath={getTaskFolderPath(task.folderId ?? null, task.sdId)}
                fieldVisibility={fieldVisibility}
              />
            );
          })}
        </Box>
      </Box>
    </>
  );
};
