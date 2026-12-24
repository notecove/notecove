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

import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  Box,
  Typography,
  List,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  ListItemButton,
  ListItemIcon,
  ListItemText,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  Add as AddIcon,
  MoreHoriz as MoreHorizIcon,
} from '@mui/icons-material';
import { useProjects } from '../../hooks/useTasks';
import { CreateProjectDialog } from '../Settings/CreateProjectDialog';
import { ProjectSettingsDialog } from '../Settings/ProjectSettingsDialog';
import { DraggableProjectItem } from './DraggableProjectItem';

interface ProjectsSectionProps {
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

  // Reorder state: optimistic local ordering during drag
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const localOrderRef = useRef<string[] | null>(null);

  // Filter projects for display
  const activeProjects = useMemo(() => projects.filter((p) => p && !p.deleted), [projects]);
  const baseDisplayProjects = useMemo(() => {
    if (!showDeleted) return activeProjects;
    const deletedProjects = projects.filter((p) => p && p.deleted);
    return [...activeProjects, ...deletedProjects];
  }, [activeProjects, projects, showDeleted]);

  // Apply local reorder if active
  const displayProjects =
    localOrder !== null
      ? localOrder
          .map((id) => baseDisplayProjects.find((p) => p.id === id))
          .filter((p): p is (typeof baseDisplayProjects)[number] => p !== undefined)
      : baseDisplayProjects;

  const handleReorder = useCallback(
    (dragId: string, hoverId: string) => {
      const order = localOrderRef.current ?? baseDisplayProjects.map((p) => p.id);
      const dragIndex = order.indexOf(dragId);
      const hoverIndex = order.indexOf(hoverId);
      if (dragIndex === -1 || hoverIndex === -1 || dragIndex === hoverIndex) return;
      const newOrder = [...order];
      newOrder.splice(dragIndex, 1);
      newOrder.splice(hoverIndex, 0, dragId);
      localOrderRef.current = newOrder; // sync: readable by handleReorderEnd immediately
      setLocalOrder(newOrder);
    },
    [baseDisplayProjects]
  );

  const handleReorderEnd = useCallback(async () => {
    const order = localOrderRef.current;
    if (!order) return;
    localOrderRef.current = null;

    // Find the SD for these projects (all projects in this list share an SD via the active SD)
    const firstProject = projects.find((p) => order.includes(p.id));
    if (!firstProject) {
      setLocalOrder(null);
      return;
    }

    try {
      await window.electronAPI.project.reorder(firstProject.sdId, order);
    } catch (error) {
      console.error('[ProjectsSection] Failed to reorder projects:', error);
    } finally {
      setLocalOrder(null);
    }
  }, [projects]);

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="projects-section"
    >
      {/* Section Header - fixed height, always visible */}
      {/* Buttons are siblings, not children, of the toggle: nested interactive controls are
          not accessible (WCAG 4.1.2) */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flex: '0 0 auto',
          pr: 2,
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemButton
          aria-expanded={!collapsed}
          onClick={handleToggle}
          sx={{
            py: 0.5,
            px: 2,
            flex: 1,
            '&:hover': {
              backgroundColor: 'transparent',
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
            slotProps={{
              primary: {
                component: 'span',
                variant: 'subtitle2',
                sx: { fontWeight: 600 },
              },
            }}
          />
          {activeProjects.length > 0 && (
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                mr: 1,
              }}
            >
              {activeProjects.length}
            </Typography>
          )}
        </ListItemButton>
        <IconButton
          size="small"
          onClick={(e) => {
            setOverflowAnchor(e.currentTarget);
          }}
          title="Project options"
          sx={{ p: 0.5, mr: 0.5 }}
        >
          <MoreHorizIcon sx={{ fontSize: 18 }} />
        </IconButton>
        <IconButton
          size="small"
          onClick={() => {
            setCreateDialogOpen(true);
          }}
          title="Create project"
          sx={{ p: 0.5 }}
        >
          <AddIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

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
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                fontSize: '0.8rem',
              }}
            >
              No projects yet
            </Typography>
          </Box>
        ) : (
          <List dense disablePadding sx={{ pb: 1 }}>
            {displayProjects.map((project, i) => (
              <DraggableProjectItem
                key={project.id}
                project={project}
                index={i}
                onClick={() => void handleProjectClick(project.id)}
                onMenuOpen={(e) =>
                  handleItemMenuOpen(e, {
                    id: project.id,
                    name: project.name,
                    deleted: project.deleted,
                  })
                }
                onReorder={handleReorder}
                onReorderEnd={() => void handleReorderEnd()}
              />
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
