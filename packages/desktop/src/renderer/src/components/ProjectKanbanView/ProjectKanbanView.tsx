/**
 * Project Kanban View Component
 *
 * Main view for displaying project tasks in a Kanban board layout.
 * Phase 4: Kanban (Desktop)
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  Box,
  Typography,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Chip,
} from '@mui/material';
import { ViewKanban as KanbanIcon, ViewList as ListIcon } from '@mui/icons-material';
import { KanbanBoard, TaskDragLayer } from '../KanbanBoard';
import {
  useProject,
  useProjectTasks,
  useProjectStates,
  useProjectBoards,
} from '../../hooks/useTasks';

type ViewMode = 'kanban' | 'list';

interface ProjectKanbanViewProps {
  /** The project ID to display */
  projectId: string;
  /** Currently selected task ID */
  selectedTaskId: string | null;
  /** Callback when a task is selected */
  onTaskSelect: (taskId: string | null) => void;
  /** Callback when a task is double-clicked (to open detail) */
  onTaskDoubleClick?: (taskId: string) => void;
}

export const ProjectKanbanView: React.FC<ProjectKanbanViewProps> = ({
  projectId,
  selectedTaskId,
  onTaskSelect,
  onTaskDoubleClick,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('kanban');
  const [creatingBoard, setCreatingBoard] = useState(false);
  const boardCreationAttempted = useRef(false);

  // Fetch project data
  const { project, loading: projectLoading } = useProject(projectId);
  const { tasks, loading: tasksLoading } = useProjectTasks(projectId);
  const { states, loading: statesLoading } = useProjectStates(projectId);
  const { boards, loading: boardsLoading, addBoard } = useProjectBoards(projectId);

  // For MVP, use the first board (default state-based board)
  const activeBoard = boards[0];

  // Auto-create default board for existing projects that don't have one
  useEffect(() => {
    const createDefaultBoard = async () => {
      // Only attempt once per project view, and only if we have states but no boards
      if (
        boardCreationAttempted.current ||
        boardsLoading ||
        statesLoading ||
        boards.length > 0 ||
        states.length === 0
      ) {
        return;
      }

      boardCreationAttempted.current = true;
      setCreatingBoard(true);

      try {
        await addBoard({
          name: 'Main Board',
          boardType: 'state-based',
          columns: states.map((state, index) => ({
            id: crypto.randomUUID(),
            name: state.name,
            stateId: state.id,
            color: state.color,
            order: index,
          })),
        });
        console.log('[ProjectKanbanView] Created default board for existing project');
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to create default board:', error);
      } finally {
        setCreatingBoard(false);
      }
    };

    void createDefaultBoard();
  }, [boards.length, boardsLoading, states, statesLoading, addBoard]);

  // Reset board creation flag when project changes
  useEffect(() => {
    boardCreationAttempted.current = false;
  }, [projectId]);

  // Handle task state change via drag-and-drop
  const handleTaskStateChange = useCallback(async (taskId: string, stateId: string) => {
    try {
      await window.electronAPI.task.update(taskId, { stateId });
    } catch (error) {
      console.error('[ProjectKanbanView] Failed to update task state:', error);
    }
  }, []);

  // Handle task click
  const handleTaskClick = useCallback(
    (taskId: string) => {
      onTaskSelect(taskId);
    },
    [onTaskSelect]
  );

  // Handle view mode change
  const handleViewModeChange = (
    _event: React.MouseEvent<HTMLElement>,
    newMode: ViewMode | null
  ) => {
    if (newMode !== null) {
      setViewMode(newMode);
    }
  };

  // Loading state
  const isLoading =
    projectLoading || tasksLoading || statesLoading || boardsLoading || creatingBoard;

  if (isLoading) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
        }}
      >
        <CircularProgress size={40} />
      </Box>
    );
  }

  if (!project) {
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
        <Typography variant="body1">Project not found</Typography>
      </Box>
    );
  }

  // Transform states to the format expected by KanbanBoard
  const transformedStates = states.map((state) => ({
    id: state.id,
    name: state.name,
    color: state.color,
    isTerminal: state.isTerminal,
    order: state.order,
  }));

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: 2,
          borderBottom: '1px solid',
          borderBottomColor: 'divider',
          flexShrink: 0,
        }}
      >
        {/* Project name and task count */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Typography variant="h6" fontWeight={600}>
            {project.name}
          </Typography>
          <Chip
            label={`${tasks.filter((t) => !t.deleted).length} tasks`}
            size="small"
            variant="outlined"
          />
        </Box>

        {/* View mode toggle */}
        <ToggleButtonGroup value={viewMode} exclusive onChange={handleViewModeChange} size="small">
          <ToggleButton value="kanban" aria-label="Kanban view">
            <KanbanIcon sx={{ fontSize: 18 }} />
          </ToggleButton>
          <ToggleButton value="list" aria-label="List view">
            <ListIcon sx={{ fontSize: 18 }} />
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {/* Main content */}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {viewMode === 'kanban' ? (
          activeBoard ? (
            <>
              <TaskDragLayer />
              <KanbanBoard
                board={activeBoard}
                tasks={tasks}
                states={transformedStates}
                projectSlugPrefix={project.slugPrefix}
                projectId={projectId}
                selectedTaskId={selectedTaskId}
                onTaskClick={handleTaskClick}
                onTaskStateChange={handleTaskStateChange}
                {...(onTaskDoubleClick && { onTaskDoubleClick })}
              />
            </>
          ) : (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                height: '100%',
                color: 'text.secondary',
              }}
            >
              <Typography variant="body1">
                No Kanban board configured. A default board will be created automatically.
              </Typography>
            </Box>
          )
        ) : (
          // List view placeholder (for future implementation)
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: 'text.secondary',
            }}
          >
            <Typography variant="body1">List view coming soon</Typography>
          </Box>
        )}
      </Box>
    </Box>
  );
};
