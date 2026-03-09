/**
 * Projects Section Component
 *
 * Collapsible section in the FolderPanel that lists all projects.
 * Panel-managed collapse: the parent controls collapse via react-resizable-panels.
 * Includes:
 * - + button to create new projects
 * - ... overflow menu with "Show Deleted" toggle
 * - Three-dot menu per project item (Edit/Delete for active, Restore/Purge for deleted)
 * - Clicking a project opens a dedicated project window
 */

import React, { useState } from 'react';
import {
  Box,
  Typography,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  ViewKanban as ProjectIcon,
  Add as AddIcon,
  MoreHoriz as MoreHorizIcon,
  MoreVert as MoreVertIcon,
} from '@mui/icons-material';
import { useProjects } from '../../hooks/useTasks';
import { CreateProjectDialog } from '../Settings/CreateProjectDialog';
import { ProjectSettingsDialog } from '../Settings/ProjectSettingsDialog';

export interface ProjectsSectionProps {
  /** Whether the section is collapsed (controlled by parent Panel) */
  collapsed: boolean;
  /** Toggle collapse state (calls parent to collapse/expand the Panel) */
  onToggleCollapse: () => void;
}

export const ProjectsSection: React.FC<ProjectsSectionProps> = ({
  collapsed,
  onToggleCollapse,
}) => {
  const [showDeleted, setShowDeleted] = useState(false);
  const { projects, loading } = useProjects(showDeleted);

  // Create project dialog
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  // Overflow menu (header)
  const [overflowAnchor, setOverflowAnchor] = useState<null | HTMLElement>(null);

  // Per-item three-dot menu
  const [itemMenuAnchor, setItemMenuAnchor] = useState<null | HTMLElement>(null);
  const [itemMenuProject, setItemMenuProject] = useState<{
    id: string;
    name: string;
    deleted: boolean;
  } | null>(null);

  // Edit dialog
  const [editProjectId, setEditProjectId] = useState<string | null>(null);

  // Delete confirmation
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    name: string;
  } | null>(null);

  // Purge confirmation
  const [purgeConfirm, setPurgeConfirm] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const handleToggle = () => {
    onToggleCollapse();
  };

  const handleProjectClick = async (projectId: string) => {
    try {
      await window.electronAPI.project.openWindow(projectId);
    } catch (error) {
      console.error('[ProjectsSection] Failed to open project window:', error);
    }
  };

  // Three-dot menu handlers
  const handleItemMenuOpen = (
    event: React.MouseEvent<HTMLElement>,
    project: { id: string; name: string; deleted: boolean }
  ) => {
    event.stopPropagation();
    setItemMenuAnchor(event.currentTarget);
    setItemMenuProject(project);
  };

  const handleItemMenuClose = () => {
    setItemMenuAnchor(null);
    setItemMenuProject(null);
  };

  const handleEdit = () => {
    if (itemMenuProject) {
      setEditProjectId(itemMenuProject.id);
    }
    handleItemMenuClose();
  };

  const handleDeleteClick = () => {
    if (itemMenuProject) {
      setDeleteConfirm({ id: itemMenuProject.id, name: itemMenuProject.name });
    }
    handleItemMenuClose();
  };

  const handleDeleteConfirm = async () => {
    if (deleteConfirm) {
      try {
        await window.electronAPI.project.delete(deleteConfirm.id);
      } catch (error) {
        console.error('[ProjectsSection] Failed to delete project:', error);
      }
      setDeleteConfirm(null);
    }
  };

  const handleRestore = async () => {
    if (itemMenuProject) {
      try {
        await window.electronAPI.project.restore(itemMenuProject.id);
      } catch (error) {
        console.error('[ProjectsSection] Failed to restore project:', error);
      }
    }
    handleItemMenuClose();
  };

  const handlePurgeClick = () => {
    if (itemMenuProject) {
      setPurgeConfirm({ id: itemMenuProject.id, name: itemMenuProject.name });
    }
    handleItemMenuClose();
  };

  const handlePurgeConfirm = async () => {
    if (purgeConfirm) {
      try {
        await window.electronAPI.project.purge(purgeConfirm.id);
      } catch (error) {
        console.error('[ProjectsSection] Failed to purge project:', error);
      }
      setPurgeConfirm(null);
    }
  };

  // Filter projects for display
  const activeProjects = projects.filter((p) => p && !p.deleted);
  const deletedProjects = projects.filter((p) => p && p.deleted);
  const displayProjects = showDeleted ? [...activeProjects, ...deletedProjects] : activeProjects;

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="projects-section"
    >
      {/* Section Header - fixed height, always visible */}
      <ListItemButton
        onClick={handleToggle}
        sx={{
          py: 0.5,
          px: 2,
          flex: '0 0 auto',
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          {!collapsed ? (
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
          <Typography variant="caption" color="text.secondary" sx={{ mr: 1 }}>
            {activeProjects.length}
          </Typography>
        )}
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            setOverflowAnchor(e.currentTarget);
          }}
          title="Project options"
          sx={{ p: 0.25, mr: 0.5 }}
        >
          <MoreHorizIcon sx={{ fontSize: 18 }} />
        </IconButton>
        <IconButton
          size="small"
          onClick={(e) => {
            e.stopPropagation();
            setCreateDialogOpen(true);
          }}
          title="Create project"
          sx={{ p: 0.25 }}
        >
          <AddIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </ListItemButton>

      {/* Overflow Menu */}
      <Menu
        anchorEl={overflowAnchor}
        open={Boolean(overflowAnchor)}
        onClose={() => setOverflowAnchor(null)}
      >
        <MenuItem
          onClick={() => {
            setShowDeleted(!showDeleted);
            setOverflowAnchor(null);
          }}
        >
          {showDeleted ? 'Hide Deleted' : 'Show Deleted'}
        </MenuItem>
      </Menu>

      {/* Projects List - scrollable content, hidden when panel is collapsed */}
      <Box sx={{ flex: 1, overflow: 'auto', display: collapsed ? 'none' : undefined }}>
        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={20} />
          </Box>
        ) : displayProjects.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8rem' }}>
              No projects yet
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ pb: 1 }}>
            {displayProjects.map((project) => (
              <ListItemButton
                key={project.id}
                onClick={() => void handleProjectClick(project.id)}
                sx={{
                  pl: 4,
                  py: 0.5,
                }}
              >
                <ListItemIcon sx={{ minWidth: 28 }}>
                  <ProjectIcon
                    sx={{
                      fontSize: 16,
                      color: project.deleted ? 'text.disabled' : 'primary.main',
                    }}
                  />
                </ListItemIcon>
                <ListItemText
                  primary={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                      <Typography
                        variant="body2"
                        sx={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          color: project.deleted ? 'text.disabled' : undefined,
                        }}
                      >
                        {project.name}
                      </Typography>
                      {project.deleted && (
                        <Chip
                          label="Deleted"
                          size="small"
                          color="error"
                          variant="outlined"
                          sx={{ height: 18, '& .MuiChip-label': { px: 0.5, fontSize: '0.65rem' } }}
                        />
                      )}
                    </Box>
                  }
                />
                <IconButton
                  size="small"
                  aria-label="Project options"
                  onClick={(e) =>
                    handleItemMenuOpen(e, {
                      id: project.id,
                      name: project.name,
                      deleted: project.deleted,
                    })
                  }
                  sx={{ p: 0.25, opacity: 0.6, '&:hover': { opacity: 1 } }}
                >
                  <MoreVertIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </ListItemButton>
            ))}
          </List>
        )}
      </Box>

      {/* Per-item context menu */}
      <Menu anchorEl={itemMenuAnchor} open={Boolean(itemMenuAnchor)} onClose={handleItemMenuClose}>
        {itemMenuProject &&
          !itemMenuProject.deleted && [
            <MenuItem key="edit" onClick={handleEdit}>
              Edit
            </MenuItem>,
            <MenuItem key="delete" onClick={handleDeleteClick}>
              Delete
            </MenuItem>,
          ]}
        {itemMenuProject &&
          itemMenuProject.deleted && [
            <MenuItem key="restore" onClick={() => void handleRestore()}>
              Restore
            </MenuItem>,
            <MenuItem key="purge" onClick={handlePurgeClick}>
              Purge Forever
            </MenuItem>,
          ]}
      </Menu>

      {/* Create Project Dialog */}
      <CreateProjectDialog open={createDialogOpen} onClose={() => setCreateDialogOpen(false)} />

      {/* Edit Project Dialog */}
      <ProjectSettingsDialog
        open={editProjectId !== null}
        projectId={editProjectId}
        onClose={() => setEditProjectId(null)}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteConfirm !== null} onClose={() => setDeleteConfirm(null)}>
        <DialogTitle>Delete Project</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to delete &quot;{deleteConfirm?.name}&quot;? The project can be
            restored later.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteConfirm(null)}>Cancel</Button>
          <Button onClick={() => void handleDeleteConfirm()} color="error" variant="contained">
            Delete
          </Button>
        </DialogActions>
      </Dialog>

      {/* Purge Confirmation Dialog */}
      <Dialog open={purgeConfirm !== null} onClose={() => setPurgeConfirm(null)}>
        <DialogTitle>Permanently Delete Project</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to permanently delete &quot;{purgeConfirm?.name}&quot;? This will
            permanently delete all tasks in this project. This cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPurgeConfirm(null)}>Cancel</Button>
          <Button onClick={() => void handlePurgeConfirm()} color="error" variant="contained">
            Purge Forever
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
