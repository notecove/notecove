/**
 * Project Window Header Component
 *
 * Header bar for project windows with project name, view toggle, search, filter, create task.
 */

import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Tooltip,
  Button,
  TextField,
  InputAdornment,
} from '@mui/material';
import {
  ViewKanban as KanbanIcon,
  ViewList as ListIcon,
  Add as AddIcon,
  Clear as ClearIcon,
} from '@mui/icons-material';
import { useProject } from '../../hooks/useTasks';
import { CreateTaskDialog } from '../CreateTaskDialog';

interface ProjectWindowHeaderProps {
  /** Project ID */
  projectId: string;
  /** Current view mode */
  viewMode: 'kanban' | 'list';
  /** Callback when view mode toggle is clicked */
  onViewModeToggle: () => void;
  /** Callback when a task is created (to select it) */
  onTaskCreated?: (taskId: string) => void;
  /** Current search query */
  searchQuery?: string;
  /** Callback when search query changes */
  onSearchChange?: (query: string) => void;
  /** Callback when search is cleared */
  onClearSearch?: () => void;
}

export const ProjectWindowHeader: React.FC<ProjectWindowHeaderProps> = ({
  projectId,
  viewMode,
  onViewModeToggle,
  onTaskCreated,
  searchQuery = '',
  onSearchChange,
  onClearSearch,
}) => {
  const { project, loading } = useProject(projectId);
  const [projectName, setProjectName] = useState<string>('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  useEffect(() => {
    if (project) {
      setProjectName(project.name);
    }
  }, [project]);

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        px: 2,
        py: 1.5,
        borderBottom: '1px solid',
        borderColor: 'divider',
        gap: 2,
      }}
    >
      {/* Project Name */}
      <Typography variant="h6" sx={{ flexShrink: 0 }}>
        {loading ? 'Loading...' : projectName || 'Project'}
      </Typography>

      {/* Search Input */}
      <TextField
        size="small"
        placeholder="Search tasks..."
        value={searchQuery}
        onChange={(e) => onSearchChange?.(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && searchQuery) {
            onClearSearch?.();
          }
        }}
        slotProps={{
          htmlInput: {
            'aria-label': 'Search tasks',
          },
          input: {
            endAdornment: searchQuery ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  onClick={onClearSearch}
                  edge="end"
                  aria-label="Clear search"
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : null,
          },
        }}
        sx={{ flex: 1, maxWidth: 300 }}
      />

      {/* Create Task Button */}
      <Button
        variant="contained"
        size="small"
        startIcon={<AddIcon />}
        onClick={() => setCreateDialogOpen(true)}
        disabled={loading || !project}
      >
        New Task
      </Button>

      {/* View Mode Toggle */}
      <Tooltip title={viewMode === 'kanban' ? 'Switch to List view' : 'Switch to Kanban view'}>
        <IconButton onClick={onViewModeToggle} size="small" aria-label="Toggle view mode">
          {viewMode === 'kanban' ? <ListIcon /> : <KanbanIcon />}
        </IconButton>
      </Tooltip>

      {/* Create Task Dialog */}
      <CreateTaskDialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        onCreated={(task) => {
          setCreateDialogOpen(false);
          onTaskCreated?.(task.id);
        }}
        defaultProjectId={projectId}
        activeSdId={project?.sdId}
      />
    </Box>
  );
};
