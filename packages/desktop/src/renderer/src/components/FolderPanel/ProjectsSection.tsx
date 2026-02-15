/**
 * Projects Section Component
 *
 * Collapsible section in the FolderPanel that lists all projects.
 * Clicking a project opens a dedicated project window.
 * Phase 4: Kanban (Desktop)
 */

import React, { useState } from 'react';
import {
  Box,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Collapse,
  CircularProgress,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  ViewKanban as ProjectIcon,
} from '@mui/icons-material';
import { useProjects } from '../../hooks/useTasks';

export const ProjectsSection: React.FC = () => {
  const [expanded, setExpanded] = useState(true);
  const { projects, loading } = useProjects();

  const handleToggle = () => {
    setExpanded(!expanded);
  };

  const handleProjectClick = async (projectId: string) => {
    // Open project in a dedicated window
    try {
      await window.electronAPI.project.openWindow(projectId);
    } catch (error) {
      console.error('[ProjectsSection] Failed to open project window:', error);
    }
  };

  // Filter out deleted projects and guard against undefined elements
  const activeProjects = projects.filter((p) => p && !p.deleted);

  return (
    <Box sx={{ borderTop: '1px solid', borderColor: 'divider' }}>
      {/* Section Header */}
      <ListItemButton
        onClick={handleToggle}
        sx={{
          py: 1,
          px: 2,
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          {expanded ? (
            <ExpandMoreIcon sx={{ fontSize: 18 }} />
          ) : (
            <ChevronRightIcon sx={{ fontSize: 18 }} />
          )}
        </ListItemIcon>
        <ListItemText
          primary="Projects"
          primaryTypographyProps={{
            variant: 'subtitle2',
            fontWeight: 600,
          }}
        />
        {activeProjects.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            {activeProjects.length}
          </Typography>
        )}
      </ListItemButton>

      {/* Projects List */}
      <Collapse in={expanded} timeout="auto">
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={20} />
          </Box>
        ) : activeProjects.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8rem' }}>
              No projects yet
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ pb: 1 }}>
            {activeProjects.map((project) => (
              <ListItemButton
                key={project.id}
                onClick={() => void handleProjectClick(project.id)}
                sx={{
                  pl: 4,
                  py: 0.5,
                }}
              >
                <ListItemIcon sx={{ minWidth: 28 }}>
                  <ProjectIcon sx={{ fontSize: 16, color: 'primary.main' }} />
                </ListItemIcon>
                <ListItemText
                  primary={project.name}
                  primaryTypographyProps={{
                    variant: 'body2',
                    sx: {
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    },
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        )}
      </Collapse>
    </Box>
  );
};
