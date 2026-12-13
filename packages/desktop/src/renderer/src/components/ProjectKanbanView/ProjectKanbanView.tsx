/**
 * Project Kanban View Component
 *
 * Main view for displaying project tasks in a Kanban board layout.
 * Phase 4: Kanban (Desktop)
 */

import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { generateBase32Id } from '@shared/utils/id-generation';
import {
  Box,
  Button,
  Typography,
  CircularProgress,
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
  Settings as SettingsIcon,
  Add as AddIcon,
  ArrowDropDown as ArrowDropDownIcon,
  Check as CheckIcon,
} from '@mui/icons-material';
import { countMatchingCriteria, type KanbanColumnFilter } from '@notecove/shared';
import { buildAncestorMap, toFilterableTask } from '../../utils/project-adhoc-filter';
import { useNoteTags } from '../../hooks/useNoteTags';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import {
  useResolvedAdhocFilter,
  filterResultMessage,
  type ProjectAdhocFilter,
} from '../../hooks/useProjectAdhocFilter';
import type { KanbanBoardConfig, KanbanColumnConfig } from '@notecove/shared';
import { KanbanBoard, TaskDragLayer } from '../KanbanBoard';
import { BoardSettingsDialog } from '../BoardSettings';
import { TaskContextMenu } from '../NotesListPanel/NotesListPanelContextMenus';
import { DeleteTaskDialog } from '../NotesListPanel/NotesListPanelDialogs';
import { FolderPickerDialog } from '../FolderPickerDialog';
import { MoveToProjectDialog } from '../TaskDetailPanel/MoveToProjectDialog';
import { useTaskContextMenu } from '../NotesListPanel/hooks/useTaskContextMenu';
import {
  useProject,
  useProjectTasks,
  useProjectStates,
  useProjectTypes,
  useProjectBoards,
  useSearchTasks,
  useProjectFieldVisibility,
} from '../../hooks/useTasks';
import { useWindowState } from '../../hooks/useWindowState';

interface ProjectKanbanViewProps {
  /** The project ID to display */
  projectId: string;
  /** Currently selected task ID */
  selectedTaskId: string | null;
  /** Callback when a task is selected */
  onTaskSelect: (taskId: string | null) => void;
  /** Callback when a task is double-clicked (to open detail) */
  onTaskDoubleClick?: (taskId: string) => void;
  /** Hide the project name in the header (used when in project window) */
  hideProjectName?: boolean;
  /** Search query to filter tasks (optional) */
  searchQuery?: string;
  /** Structured ad hoc filter from the filter popover (ANDed with typed operators and column filters) */
  adhocFilter?: KanbanColumnFilter;
  /** Update the ad hoc filter (used by "Focus on subtree" in the task context menu) */
  onAdhocFilterChange?: (filter: KanbanColumnFilter) => void;
  /** Filter state computed once by the project window; when omitted the component computes its own */
  adhoc?: ProjectAdhocFilter;
}

const NO_ADHOC_FILTER: KanbanColumnFilter = {};

export const ProjectKanbanView: React.FC<ProjectKanbanViewProps> = ({
  projectId,
  selectedTaskId,
  onTaskSelect,
  onTaskDoubleClick,
  hideProjectName = false,
  searchQuery = '',
  adhocFilter = NO_ADHOC_FILTER,
  onAdhocFilterChange,
  adhoc: adhocProp,
}) => {
  // Typed operators (state:, tag:, under: ...) and the popover filter narrow the task set;
  // only the remaining free text goes to text search (2+ characters required)
  const adhoc = useResolvedAdhocFilter(adhocProp, projectId, searchQuery, adhocFilter);
  const { apply: applyAdhoc } = adhoc;
  const searchText = adhoc.text;
  const isSearchMode = searchText.length >= 2;
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [boardMenuAnchor, setBoardMenuAnchor] = useState<HTMLElement | null>(null);
  const [boardSettingsOpen, setBoardSettingsOpen] = useState(false);
  const [editingBoard, setEditingBoard] = useState<KanbanBoardConfig | undefined>(undefined);
  const boardCreationAttempted = useRef(false);
  const [initialBoardLoadAttempted, setInitialBoardLoadAttempted] = useState(false);
  // Set just before the select-first-board effect assigns a default so the
  // save effect can skip persisting it: a default fallback isn't a real
  // selection and shouldn't overwrite (or pre-empt) a saved preference.
  const skipNextAutoSelectSaveRef = useRef(false);

  // Board positions state for custom boards
  const [boardPositions, setBoardPositions] = useState<
    Array<{ taskId: string; columnId: string | null; position: number }>
  >([]);
  const [positionsLoading, setPositionsLoading] = useState(false);

  // Fetch project data
  const { project, loading: projectLoading } = useProject(projectId);

  // Always load project tasks — needed for descendant ID computation even in search mode
  const projectTasks = useProjectTasks(projectId);
  const searchTasks = useSearchTasks(isSearchMode ? searchText : '', { projectId });

  // Select the appropriate tasks for display based on mode
  const { tasks: rawTasks, loading: tasksLoading } = isSearchMode
    ? { tasks: searchTasks.tasks, loading: searchTasks.loading }
    : projectTasks;

  // Apply ad hoc filters (typed operators AND popover filter) on top of search results
  const tasks = useMemo(
    () => applyAdhoc(rawTasks.filter((t) => t != null)),
    [rawTasks, applyAdhoc]
  );

  const { states, loading: statesLoading } = useProjectStates(projectId);
  const { types } = useProjectTypes(projectId);
  const typeOrder = React.useMemo(
    () => [...types].sort((a, b) => a.order - b.order).map((t) => t.id),
    [types]
  );
  const { fieldVisibility } = useProjectFieldVisibility(projectId);
  const {
    boards,
    loading: boardsLoading,
    addBoard,
    updateBoard,
    deleteBoard,
  } = useProjectBoards(projectId);

  // Multi-select state
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [boardActionAnnouncement, setBoardActionAnnouncement] = useState<{
    message: string;
    severity: 'status' | 'error';
  }>({ message: '', severity: 'status' });
  const lastClickedTaskIdRef = useRef<string | null>(null);
  const boardContainerRef = useRef<HTMLDivElement>(null);

  // Combine all tasks from both modes for the context menu hook
  const allTasks = useMemo(() => tasks, [tasks]);

  const {
    taskContextMenu,
    handleTaskContextMenu,
    handleTaskContextMenuClose,
    handleTogglePinFromMenu,
    handleOpenInNewWindowFromTaskMenu,
    handleDuplicateTaskFromMenu,
    handleCopyTaskSlug,
    handleCopyTaskLink,
    taskDeleteDialogOpen,
    handleDeleteTaskFromMenu,
    handleConfirmTaskDelete,
    handleCancelTaskDelete,
    taskMoveToProjectDialogOpen,
    taskToMoveToProject,
    handleMoveTaskToProjectFromMenu,
    handleCloseMoveToProjectDialog,
    taskMoveDialogOpen,
    taskToMove,
    availableFolders,
    handleMoveTaskFromMenu,
    handleConfirmTaskMoveWithFolder,
    handleCancelTaskMove,
  } = useTaskContextMenu({
    tasks: allTasks,
    setError,
    selectedTaskIds,
    setSelectedTaskIds,
    onTaskSelect: (taskId: string) => {
      onTaskSelect(taskId);
    },
  });

  // Report visible tasks to main process for polling group prioritization
  const { reportVisibleTasks } = useWindowState();
  useEffect(() => {
    const visibleTasks = tasks.filter(Boolean).map((task) => ({
      taskId: task.id,
      sdId: task.sdId,
    }));
    reportVisibleTasks(visibleTasks);
  }, [tasks, reportVisibleTasks]);

  // Select the active board (use selectedBoardId or default to first)
  const activeBoard = boards.find((b) => b.id === selectedBoardId) ?? boards[0] ?? null;

  // For state-based boards, keep the stored columns (which represent the user's
  // selection of which states to show) but update name/color from current state data.
  // Remove columns whose state has been deleted from the project.
  const boardWithCurrentStates = React.useMemo(() => {
    if (!activeBoard || activeBoard.boardType !== 'state-based') {
      return activeBoard;
    }

    const stateMap = new Map(states.map((s) => [s.id, s]));
    const columns = activeBoard.columns
      .filter((col) => col.stateId && stateMap.has(col.stateId))
      .map((col) => {
        const state = stateMap.get(col.stateId!)!;
        return {
          ...col,
          name: state.name,
          color: state.color,
        };
      });

    return {
      ...activeBoard,
      columns,
    };
  }, [activeBoard, states]);

  // Auto-add columns for newly created states to state-based boards.
  // This persists the change so the memo above picks it up on re-render,
  // and so the user can later remove the column if they don't want it.
  useEffect(() => {
    if (!activeBoard || activeBoard.boardType !== 'state-based' || states.length === 0) return;

    const existingStateIds = new Set(activeBoard.columns.map((c) => c.stateId).filter(Boolean));
    const newStates = states.filter((s) => !existingStateIds.has(s.id));
    if (newStates.length === 0) return;

    const maxOrder = activeBoard.columns.reduce((max, c) => Math.max(max, c.order), -1);
    const newColumns = newStates.map((state, i) => ({
      id: state.id,
      name: state.name,
      stateId: state.id,
      color: state.color,
      order: maxOrder + 1 + i,
    }));

    const updatedColumns = [...activeBoard.columns, ...newColumns];
    void updateBoard(activeBoard.id, { columns: updatedColumns });
  }, [activeBoard, states, updateBoard]);

  // Ancestry (from the unfiltered list) and tags for custom-column filter matching
  const ancestorMap = useMemo(
    () => buildAncestorMap(projectTasks.tasks.filter((t) => t != null)),
    [projectTasks.tasks]
  );
  const tagTaskIds = useMemo(
    () => tasks.filter((t) => t != null && !t.deleted).map((t) => t.id),
    [tasks]
  );
  const tagsMap = useNoteTags(tagTaskIds);

  // Count only tasks that will actually appear in one of the active board's columns.
  // This mirrors the assignment logic in KanbanBoard so the header count matches what's visible.
  const visibleTaskCount = useMemo(() => {
    const nonDeleted = tasks.filter((t) => t != null && !t.deleted);
    if (!boardWithCurrentStates) return nonDeleted.length;

    if (boardWithCurrentStates.boardType === 'state-based') {
      const columnStateIds = new Set(
        boardWithCurrentStates.columns.map((c) => c.stateId).filter(Boolean)
      );
      return nonDeleted.filter((t) => columnStateIds.has(t.stateId)).length;
    }

    // Custom board: count tasks that match at least one column's filter
    const columns = boardWithCurrentStates.columns as KanbanColumnConfig[];
    return nonDeleted.filter((t) => {
      const filterableTask = toFilterableTask(t, { states, ancestors: ancestorMap, tagsMap });
      return columns.some((col) => countMatchingCriteria(filterableTask, col.filter) >= 0);
    }).length;
  }, [tasks, boardWithCurrentStates, states, ancestorMap, tagsMap]);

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
    setInitialBoardLoadAttempted(false);
    setSelectedBoardId(null);
  }, [projectId]);

  // Load persisted board selection on mount / project change (gh#115)
  useEffect(() => {
    let cancelled = false;

    const loadSelectedBoard = async (): Promise<void> => {
      try {
        const savedBoardId = await window.electronAPI.project.getSelectedBoardId(projectId);
        if (cancelled) return;
        if (savedBoardId) {
          setSelectedBoardId(savedBoardId);
        }
        setInitialBoardLoadAttempted(true);
      } catch (error) {
        if (cancelled) return;
        console.error('[ProjectKanbanView] Failed to load selected board:', error);
        setError('Failed to load the saved board selection.');
        setInitialBoardLoadAttempted(true);
      }
    };
    void loadSelectedBoard();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  // Save board selection when it changes (but not on initial load) (gh#115)
  useEffect(() => {
    if (!initialBoardLoadAttempted || selectedBoardId === null) {
      return;
    }
    if (skipNextAutoSelectSaveRef.current) {
      skipNextAutoSelectSaveRef.current = false;
      return;
    }

    const saveSelectedBoard = async (): Promise<void> => {
      try {
        await window.electronAPI.project.setSelectedBoardId(projectId, selectedBoardId);
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to save selected board:', error);
        setError('Failed to save the board selection.');
      }
    };
    void saveSelectedBoard();
  }, [projectId, selectedBoardId, initialBoardLoadAttempted]);

  // Stay in sync with selected-board changes made elsewhere (e.g. CLI/remote) (gh#115)
  useEffect(() => {
    return window.electronAPI.project.onSelectedBoardChanged(
      ({ projectId: changedProjectId, boardId }) => {
        if (changedProjectId === projectId) {
          setSelectedBoardId(boardId);
        }
      }
    );
  }, [projectId]);

  // Select first board when boards load and nothing is selected
  useEffect(() => {
    if (!initialBoardLoadAttempted) {
      return;
    }
    if (boards.length > 0 && selectedBoardId === null) {
      skipNextAutoSelectSaveRef.current = true;
      setSelectedBoardId(boards[0]?.id ?? null);
    }
  }, [boards, selectedBoardId, initialBoardLoadAttempted]);

  // Fetch board positions when active board changes (only for custom boards)
  useEffect(() => {
    const fetchPositions = async () => {
      if (!activeBoard) {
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

    // activeBoard intentionally omitted: only its specific properties are used in this effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
          // Update existing board (exclude only id, send everything else including columns)
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { id, ...updates } = board;
          await updateBoard(board.id, updates);
          setBoardActionAnnouncement({
            message: `Saved board "${board.name}"`,
            severity: 'status',
          });
        } else {
          // Create new board
          await addBoard(board);
          setSelectedBoardId(board.id);
          setBoardActionAnnouncement({
            message: `Created board "${board.name}"`,
            severity: 'status',
          });
        }
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to save board:', error);
        const message = error instanceof Error ? error.message : 'Failed to save board';
        setError(message);
        setBoardActionAnnouncement({ message, severity: 'error' });
      }
    },
    [editingBoard, updateBoard, addBoard]
  );

  const handleDuplicateBoard = useCallback(
    async (board: KanbanBoardConfig) => {
      try {
        await addBoard(board);
        setSelectedBoardId(board.id);
        setBoardActionAnnouncement({
          message: `Duplicated board as "${board.name}"`,
          severity: 'status',
        });
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to duplicate board:', error);
        const message = error instanceof Error ? error.message : 'Failed to duplicate board';
        setError(message);
        setBoardActionAnnouncement({ message, severity: 'error' });
      }
    },
    [addBoard]
  );

  const handleDeleteBoard = useCallback(
    async (boardId: string) => {
      try {
        const deletedBoard = boards.find((b) => b.id === boardId);
        await deleteBoard(boardId);
        // Select another board after deletion
        const remaining = boards.filter((b) => b.id !== boardId);
        if (remaining.length > 0) {
          setSelectedBoardId(remaining[0]!.id);
        }
        setBoardActionAnnouncement({
          message: deletedBoard ? `Deleted board "${deletedBoard.name}"` : 'Deleted board',
          severity: 'status',
        });
      } catch (error) {
        console.error('[ProjectKanbanView] Failed to delete board:', error);
        const message = error instanceof Error ? error.message : 'Failed to delete board';
        setError(message);
        setBoardActionAnnouncement({ message, severity: 'error' });
      }
    },
    [deleteBoard, boards]
  );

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

  // Get ordered task IDs from DOM (matches visual column/card order)
  const getOrderedTaskIds = useCallback((): string[] => {
    if (!boardContainerRef.current) return [];
    const cards = boardContainerRef.current.querySelectorAll('[data-testid^="task-card-"]');
    return Array.from(cards).map((el) => el.getAttribute('data-testid')!.replace('task-card-', ''));
  }, []);

  // Handle task click with multi-select support
  const handleTaskClick = useCallback(
    (taskId: string, event: React.MouseEvent) => {
      const isCmdOrCtrl = event.metaKey || event.ctrlKey;
      const isShift = event.shiftKey;

      if (isCmdOrCtrl) {
        // Cmd/Ctrl+Click: Toggle individual task in multi-selection
        setSelectedTaskIds((prev) => {
          const newSet = new Set(prev);
          if (newSet.has(taskId)) {
            newSet.delete(taskId);
          } else {
            newSet.add(taskId);
          }
          return newSet;
        });
        lastClickedTaskIdRef.current = taskId;
      } else if (isShift && lastClickedTaskIdRef.current) {
        // Shift+Click: Select range between last clicked and current
        const orderedIds = getOrderedTaskIds();
        const lastIndex = orderedIds.indexOf(lastClickedTaskIdRef.current);
        const currentIndex = orderedIds.indexOf(taskId);
        if (lastIndex !== -1 && currentIndex !== -1) {
          const start = Math.min(lastIndex, currentIndex);
          const end = Math.max(lastIndex, currentIndex);
          const rangeIds = orderedIds.slice(start, end + 1);
          setSelectedTaskIds((prev) => {
            const newSet = new Set(prev);
            rangeIds.forEach((id) => newSet.add(id));
            return newSet;
          });
        }
      } else {
        // Normal click: Clear multi-select and select single task
        setSelectedTaskIds(new Set());
        onTaskSelect(taskId);
        lastClickedTaskIdRef.current = taskId;
      }
    },
    [onTaskSelect, getOrderedTaskIds]
  );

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
      <LiveAnnouncement
        message={filterResultMessage(adhoc.active || isSearchMode, visibleTaskCount)}
        data-testid="filter-result-announcement"
      />
      <LiveAnnouncement
        message={boardActionAnnouncement.message}
        severity={boardActionAnnouncement.severity}
        data-testid="board-action-announcement"
      />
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
          {!hideProjectName && (
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
              }}
            >
              {project.name}
            </Typography>
          )}

          {/* Board selector */}
          {boards.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <Chip
                data-testid="board-selector-chip"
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

          <Chip label={`${visibleTaskCount} tasks`} size="small" variant="outlined" />
        </Box>
      </Box>

      {/* Task Multi-select Badge */}
      {selectedTaskIds.size > 0 && (
        <Box
          sx={{
            padding: 1,
            backgroundColor: 'primary.light',
            color: 'primary.contrastText',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: 1,
            borderColor: 'divider',
            flexShrink: 0,
          }}
        >
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {selectedTaskIds.size} {selectedTaskIds.size === 1 ? 'task' : 'tasks'} selected
          </Typography>
          <Button
            size="small"
            variant="outlined"
            onClick={() => setSelectedTaskIds(new Set())}
            sx={{
              color: 'inherit',
              borderColor: 'primary.contrastText',
              '&:hover': {
                borderColor: 'primary.contrastText',
                backgroundColor: 'rgba(255, 255, 255, 0.1)',
              },
            }}
          >
            Clear Selection
          </Button>
        </Box>
      )}

      {/* Main content */}
      <Box ref={boardContainerRef} sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {/* Show "No matching tasks" when search returns empty */}
        {isSearchMode && tasks.length === 0 ? (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              color: 'text.secondary',
            }}
          >
            <Typography variant="h6">No matching tasks</Typography>
          </Box>
        ) : boardWithCurrentStates ? (
          <>
            <TaskDragLayer />
            <KanbanBoard
              board={boardWithCurrentStates}
              tasks={tasks}
              allTasks={projectTasks.tasks.filter((t) => t != null)}
              states={transformedStates}
              projectSlugPrefix={project.slugPrefix}
              projectId={projectId}
              selectedTaskId={selectedTaskId}
              boardPositions={boardPositions}
              onTaskClick={handleTaskClick}
              onTaskStateChange={handleTaskStateChange}
              onTaskPositionChange={handleTaskPositionChange}
              {...(onTaskDoubleClick && { onTaskDoubleClick })}
              onTaskContextMenu={handleTaskContextMenu}
              selectedTaskIds={selectedTaskIds}
              fieldVisibility={fieldVisibility}
              typeOrder={typeOrder}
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
        )}
      </Box>

      {/* Task context menu */}
      <TaskContextMenu
        open={taskContextMenu !== null}
        mouseX={taskContextMenu?.mouseX ?? 0}
        mouseY={taskContextMenu?.mouseY ?? 0}
        isPinned={allTasks.find((t) => t?.id === taskContextMenu?.taskId)?.pinned ?? false}
        selectedCount={selectedTaskIds.size}
        onClose={handleTaskContextMenuClose}
        onTogglePin={handleTogglePinFromMenu}
        onDuplicate={handleDuplicateTaskFromMenu}
        onMoveTo={() => void handleMoveTaskFromMenu()}
        onMoveToProject={handleMoveTaskToProjectFromMenu}
        onDelete={handleDeleteTaskFromMenu}
        onOpenInNewWindow={handleOpenInNewWindowFromTaskMenu}
        onCopySlug={() => void handleCopyTaskSlug()}
        onCopyLink={() => void handleCopyTaskLink()}
        onFocusSubtree={() => {
          if (taskContextMenu?.taskId) {
            onAdhocFilterChange?.({ ...adhocFilter, subtreeTaskId: taskContextMenu.taskId });
            handleTaskContextMenuClose();
          }
        }}
      />

      {/* Delete task confirmation dialog */}
      <DeleteTaskDialog
        open={taskDeleteDialogOpen}
        taskCount={selectedTaskIds.size}
        onCancel={handleCancelTaskDelete}
        onConfirm={() => void handleConfirmTaskDelete()}
      />

      {/* Task move to folder dialog */}
      {(() => {
        const taskToMoveObj = allTasks.find((t) => t?.id === taskToMove);
        const taskSdFolders = availableFolders.filter((sd) => sd.sdId === taskToMoveObj?.sdId);
        const taskCount = selectedTaskIds.size;
        return (
          <FolderPickerDialog
            open={taskMoveDialogOpen}
            title={taskCount > 0 ? `Move ${taskCount} Tasks to Folder` : 'Move Task to Folder'}
            confirmLabel="Move"
            folders={taskSdFolders}
            preSelectedSdId={taskToMoveObj?.sdId}
            preSelectedFolderId={taskToMoveObj?.folderId ?? null}
            onClose={handleCancelTaskMove}
            onConfirm={(sdId, folderId) => void handleConfirmTaskMoveWithFolder(sdId, folderId)}
          />
        );
      })()}

      {/* Move to project dialog */}
      {taskMoveToProjectDialogOpen &&
        taskToMoveToProject &&
        (() => {
          const moveTask = allTasks.find((t) => t?.id === taskToMoveToProject);
          if (!moveTask) return null;
          return (
            <MoveToProjectDialog
              open={taskMoveToProjectDialogOpen}
              task={moveTask}
              currentProject={null}
              onClose={handleCloseMoveToProjectDialog}
              onMoved={() => {
                handleCloseMoveToProjectDialog();
                setSelectedTaskIds(new Set());
              }}
              additionalTaskIds={
                selectedTaskIds.size > 0
                  ? Array.from(selectedTaskIds).filter((id) => id !== moveTask.id)
                  : []
              }
            />
          );
        })()}

      {/* Error display */}
      {error && (
        <Typography
          variant="body2"
          color="error"
          sx={{ position: 'fixed', bottom: 16, left: 16, zIndex: 9999 }}
        >
          {error}
        </Typography>
      )}

      {/* Board settings dialog */}
      <BoardSettingsDialog
        open={boardSettingsOpen}
        onClose={handleCloseSettings}
        actions={{
          onSave: handleSaveBoard,
          onDelete: handleDeleteBoard,
          onDuplicate: handleDuplicateBoard,
        }}
        {...(editingBoard && { board: editingBoard })}
        states={states}
        types={types}
        tasks={adhoc.pickerTasks}
        projectId={projectId}
        isOnlyBoard={boards.length <= 1}
      />
    </Box>
  );
};
