/**
 * Project Kanban View Component
 *
 * Main view for displaying project tasks in a Kanban board layout.
 * Phase 4: Kanban (Desktop)
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import { generateBase32Id } from '../../utils/id-generation';
import {
  Box,
  Typography,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Chip,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Divider,
  Tooltip,
} from '@mui/material';
import {
  ViewKanban as KanbanIcon,
  ViewList as ListIcon,
  Settings as SettingsIcon,
  Add as AddIcon,
  ArrowDropDown as ArrowDropDownIcon,
  Check as CheckIcon,
} from '@mui/icons-material';
import type { KanbanBoardConfig } from '@notecove/shared';
import { KanbanBoard, TaskDragLayer } from '../KanbanBoard';
import { BoardSettingsDialog } from '../BoardSettings';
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
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [boardMenuAnchor, setBoardMenuAnchor] = useState<HTMLElement | null>(null);
  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false);
  const [editingBoard, setEditingBoard] = useState<KanbanBoardConfig | undefined>(undefined);
  const boardCreationAttempted = useRef(false);

  // Board positions state for custom boards
  const [boardPositions, setBoardPositions] = useState<
    Array<{ taskId: string; columnId: string | null; position: number }>
  >([]);
  const [positionsLoading, setPositionsLoading] = useState(false);

  // Fetch project data
  const { project, loading: projectLoading } = useProject(projectId);
  const { tasks, loading: tasksLoading } = useProjectTasks(projectId);
  const { states, loading: statesLoading } = useProjectStates(projectId);
  const {
    boards,
    loading: boardsLoading,
    addBoard,
    updateBoard,
    deleteBoard,
  } = useProjectBoards(projectId);

  // Select the active board (use selectedBoardId or default to first)
  const activeBoard = boards.find((b) => b.id === selectedBoardId) ?? boards[0] ?? null;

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
            id: generateBase32Id(),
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

  // Reset board creation flag and selection when project changes
  useEffect(() => {
    boardCreationAttempted.current = false;
    setSelectedBoardId(null);
  }, [projectId]);

  // Select first board when boards load and nothing is selected
  useEffect(() => {
    if (boards.length > 0 && selectedBoardId === null) {
      setSelectedBoardId(boards[0]?.id ?? null);
    }
  }, [boards, selectedBoardId]);

  // Fetch board positions when active board changes (only for custom boards)
  useEffect(() => {
    const fetchPositions = async () => {
      if (!activeBoard || activeBoard.boardType !== 'custom') {
        setBoardPositions([]);
        return;
      }

      setPositionsLoading(true);
      try {
        const positions = await window.electronAPI.task.getBoardPositions(
          projectId,
          activeBoard.id
        );
        setBoardPositions(positions);
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to fetch board positions:', error);
        setBoardPositions([]);
      } finally {
        setPositionsLoading(false);
      }
    };

    void fetchPositions();
  }, [projectId, activeBoard?.id, activeBoard?.boardType]);

  // Board menu handlers
  const handleBoardMenuOpen = useCallback((event: React.MouseEvent<HTMLElement>) => {
    setBoardMenuAnchor(event.currentTarget);
  }, []);

  const handleBoardMenuClose = useCallback(() => {
    setBoardMenuAnchor(null);
  }, []);

  const handleSelectBoard = useCallback((boardId: string) => {
    setSelectedBoardId(boardId);
    setBoardMenuAnchor(null);
  }, []);

  // Board settings handlers
  const handleOpenSettings = useCallback(() => {
    setEditingBoard(activeBoard ?? undefined);
    setBoardSettingsOpen(true);
    setBoardMenuAnchor(null);
  }, [activeBoard]);

  const handleCreateBoard = useCallback(() => {
    setEditingBoard(undefined);
    setBoardSettingsOpen(true);
    setBoardMenuAnchor(null);
  }, []);

  const handleCloseSettings = useCallback(() => {
    setBoardSettingsOpen(false);
    setEditingBoard(undefined);
  }, []);

  const handleSaveBoard = useCallback(
    async (board: KanbanBoardConfig) => {
      try {
        if (editingBoard) {
          // Update existing board
          // Extract only the updatable fields (exclude id and columns which are handled separately)
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { id, columns, ...updates } = board;
          await updateBoard(board.id, updates);
        } else {
          // Create new board
          await addBoard(board);
          setSelectedBoardId(board.id);
        }
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to save board:', error);
      }
    },
    [editingBoard, updateBoard, addBoard]
  );

  // Note: deleteBoard function is available but not yet exposed in UI
  // Will be used when delete functionality is added to BoardSettingsDialog
  void deleteBoard;

  // Handle task state change via drag-and-drop
  const handleTaskStateChange = useCallback(async (taskId: string, stateId: string) => {
    try {
      await window.electronAPI.task.update(taskId, { stateId });
    } catch (error) {
      console.error('[ProjectKanbanView] Failed to update task state:', error);
    }
  }, []);

  // Handle task position change for custom boards (drag-and-drop)
  const handleTaskPositionChange = useCallback(
    async (taskId: string, columnId: string, position: number) => {
      if (!activeBoard) return;

      try {
        await window.electronAPI.task.setBoardPosition({
          taskId,
          projectId,
          boardId: activeBoard.id,
          columnId,
          position,
        });

        // Optimistically update local state
        setBoardPositions((prev) => {
          const filtered = prev.filter((p) => p.taskId !== taskId);
          return [...filtered, { taskId, columnId, position }];
        });
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to update task position:', error);
      }
    },
    [projectId, activeBoard]
  );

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
    projectLoading ||
    tasksLoading ||
    statesLoading ||
    boardsLoading ||
    creatingBoard ||
    positionsLoading;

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
        {/* Project name, board selector, and task count */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Typography variant="h6" fontWeight={600}>
            {project.name}
          </Typography>

          {/* Board selector */}
          {boards.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Chip
                label={activeBoard?.name ?? 'Select Board'}
                size="small"
                onClick={handleBoardMenuOpen}
                onDelete={handleBoardMenuOpen}
                deleteIcon={<ArrowDropDownIcon />}
                sx={{ cursor: 'pointer' }}
              />
              <Menu
                anchorEl={boardMenuAnchor}
                open={Boolean(boardMenuAnchor)}
                onClose={handleBoardMenuClose}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
              >
                {boards.map((board) => (
                  <MenuItem
                    key={board.id}
                    onClick={() => handleSelectBoard(board.id)}
                    selected={board.id === activeBoard?.id}
                  >
                    <ListItemIcon>
                      {board.id === activeBoard?.id && <CheckIcon fontSize="small" />}
                    </ListItemIcon>
                    <ListItemText>{board.name}</ListItemText>
                  </MenuItem>
                ))}
                <Divider />
                <MenuItem onClick={handleCreateBoard}>
                  <ListItemIcon>
                    <AddIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>New Board</ListItemText>
                </MenuItem>
              </Menu>

              {/* Settings button */}
              <Tooltip title="Board settings">
                <IconButton size="small" onClick={handleOpenSettings}>
                  <SettingsIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
            </Box>
          )}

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
                boardPositions={activeBoard.boardType === 'custom' ? boardPositions : undefined}
                onTaskClick={handleTaskClick}
                onTaskStateChange={handleTaskStateChange}
                onTaskPositionChange={handleTaskPositionChange}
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

      {/* Board settings dialog */}
      <BoardSettingsDialog
        open={boardSettingsOpen}
        onClose={handleCloseSettings}
        onSave={(board) => void handleSaveBoard(board)}
        {...(editingBoard && { board: editingBoard })}
        states={states}
        projectId={projectId}
      />
    </Box>
  );
};
