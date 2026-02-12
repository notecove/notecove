/**
 * Project Window Header Component
 *
 * Header bar for project windows with project name, view toggle, search, filter, create task.
 */

import React, { useState, useEffect } from 'react';
import { Box, Typography, IconButton, Tooltip, Button } from '@mui/material';
import {
  ViewKanban as KanbanIcon,
  ViewList as ListIcon,
  Add as AddIcon,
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
}

export const ProjectWindowHeader: React.FC<ProjectWindowHeaderProps> = ({
  projectId,
  viewMode,
  onViewModeToggle,
  onTaskCreated,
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
      <Typography variant="h6" sx={{ flex: 1 }}>
        {loading ? 'Loading...' : projectName || 'Project'}
      </Typography>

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
