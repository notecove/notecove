/**
 * Project Window Header Component
 *
 * Header bar for project windows with project name, view toggle, search, filter, create task.
 */

import React, { useState, useEffect } from 'react';
import { Box, Typography, IconButton, Tooltip } from '@mui/material';
import { ViewKanban as KanbanIcon, ViewList as ListIcon } from '@mui/icons-material';
import { useProject } from '../../hooks/useTasks';

interface ProjectWindowHeaderProps {
  /** Project ID */
  projectId: string;
  /** Current view mode */
  viewMode: 'kanban' | 'list';
  /** Callback when view mode toggle is clicked */
  onViewModeToggle: () => void;
}

export const ProjectWindowHeader: React.FC<ProjectWindowHeaderProps> = ({
  projectId,
  viewMode,
  onViewModeToggle,
}) => {
  const { project, loading } = useProject(projectId);
  const [projectName, setProjectName] = useState<string>('');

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

      {/* View Mode Toggle */}
      <Tooltip title={viewMode === 'kanban' ? 'Switch to List view' : 'Switch to Kanban view'}>
        <IconButton onClick={onViewModeToggle} size="small" aria-label="Toggle view mode">
          {viewMode === 'kanban' ? <ListIcon /> : <KanbanIcon />}
        </IconButton>
      </Tooltip>

      {/* TODO Phase 5: Add search, filter, create task buttons here */}
    </Box>
  );
};
