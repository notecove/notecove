/**
 * Projects Settings Component
 *
 * Manages Projects:
 * - List all projects grouped by storage directory
 * - Add new project
 * - View/edit project settings
 * - Delete/restore projects
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Box,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
  Button,
  Chip,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  CircularProgress,
  Collapse,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import RestoreIcon from '@mui/icons-material/Restore';
import AddIcon from '@mui/icons-material/Add';
import FolderIcon from '@mui/icons-material/Folder';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import SettingsIcon from '@mui/icons-material/Settings';
import { useProjects } from '../../hooks/useTasks';
import type { ProjectCache } from '../../types/electron';
import { CreateProjectDialog } from './CreateProjectDialog';
import { ProjectSettingsPanel } from './ProjectSettingsPanel';

interface StorageDirectory {
  id: string;
  name: string;
}

export const ProjectsSettings: React.FC = () => {
  const [sds, setSds] = useState<StorageDirectory[]>([]);
  const [loadingSds, setLoadingSds] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [projectToDelete, setProjectToDelete] = useState<ProjectCache | null>(null);
  const [purgeDialogOpen, setPurgeDialogOpen] = useState(false);
  const [projectToPurge, setProjectToPurge] = useState<ProjectCache | null>(null);
  const [purging, setPurging] = useState(false);
  const [expandedSds, setExpandedSds] = useState<Set<string>>(new Set());
  const [selectedProject, setSelectedProject] = useState<ProjectCache | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);

  // Fetch projects with or without deleted
  const { projects, loading: projectsLoading } = useProjects(showDeleted);

  // Load Storage Directories
  useEffect(() => {
    const loadSds = async () => {
      try {
        setLoadingSds(true);
        const sdList = await window.electronAPI.sd.list();
        setSds(sdList);
        // Expand all SDs by default
        setExpandedSds(new Set(sdList.map((sd: StorageDirectory) => sd.id)));
      } catch (err) {
        console.error('Failed to load SDs:', err);
        setError('Failed to load Storage Directories');
      } finally {
        setLoadingSds(false);
      }
    };

    void loadSds();
  }, []);

  // Group projects by storage directory
  const projectsBySd = React.useMemo(() => {
    const grouped = new Map<string, ProjectCache[]>();
    for (const project of projects) {
      const existing = grouped.get(project.sdId) ?? [];
      existing.push(project);
      grouped.set(project.sdId, existing);
    }
    return grouped;
  }, [projects]);

  const handleToggleSd = useCallback((sdId: string) => {
    setExpandedSds((prev) => {
      const next = new Set(prev);
      if (next.has(sdId)) {
        next.delete(sdId);
      } else {
        next.add(sdId);
      }
      return next;
    });
  }, []);

  const handleDeleteClick = useCallback((project: ProjectCache) => {
    setProjectToDelete(project);
    setDeleteDialogOpen(true);
  }, []);

  const handleDeleteConfirm = useCallback(async () => {
    if (!projectToDelete) return;

    try {
      setError(null);
      await window.electronAPI.project.delete(projectToDelete.id);
      setDeleteDialogOpen(false);
      setProjectToDelete(null);
    } catch (err) {
      console.error('Failed to delete project:', err);
      setError('Failed to delete project');
    }
  }, [projectToDelete]);

  const handleRestore = useCallback(async (project: ProjectCache) => {
    try {
      setError(null);
      await window.electronAPI.project.restore(project.id);
    } catch (err) {
      console.error('Failed to restore project:', err);
      setError('Failed to restore project');
    }
  }, []);

  const handlePurgeClick = useCallback((project: ProjectCache) => {
    setProjectToPurge(project);
    setPurgeDialogOpen(true);
  }, []);

  const handlePurgeConfirm = useCallback(async () => {
    if (!projectToPurge) return;

    try {
      setError(null);
      setPurging(true);
      await window.electronAPI.project.purge(projectToPurge.id);
      setPurgeDialogOpen(false);
      setProjectToPurge(null);
    } catch (err) {
      console.error('Failed to purge project:', err);
      setError('Failed to purge project');
    } finally {
      setPurging(false);
    }
  }, [projectToPurge]);

  const handleProjectClick = useCallback((project: ProjectCache) => {
    setSelectedProject(project);
  }, []);

  const handleClosePanel = useCallback(() => {
    setSelectedProject(null);
  }, []);

  const loading = loadingSds || projectsLoading;

  if (loading && projects.length === 0) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight={200}>
        <CircularProgress />
      </Box>
    );
  }

  // If a project is selected, show the settings panel
  if (selectedProject) {
    return <ProjectSettingsPanel projectId={selectedProject.id} onClose={handleClosePanel} />;
  }

  return (
    <Box>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
        <Typography variant="h6">Projects</Typography>
        <Box display="flex" gap={1}>
          <Button
            variant="outlined"
            size="small"
            onClick={() => {
              setShowDeleted(!showDeleted);
            }}
          >
            {showDeleted ? 'Hide Deleted' : 'Show Deleted'}
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => {
              setCreateDialogOpen(true);
            }}
          >
            New Project
          </Button>
        </Box>
      </Box>

      {error && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          onClose={() => {
            setError(null);
          }}
        >
          {error}
        </Alert>
      )}

      <Typography variant="body2" color="text.secondary" mb={2}>
        Projects organize your tasks with custom workflows and states. Each project belongs to a
        Storage Directory.
      </Typography>

      {sds.length === 0 ? (
        <Alert severity="info">
          No Storage Directories configured. Add one in the Storage Directories tab first.
        </Alert>
      ) : projects.length === 0 ? (
        <Alert severity="info">No projects yet. Create one to start organizing your tasks.</Alert>
      ) : (
        <Box>
          {sds.map((sd) => {
            const sdProjects = projectsBySd.get(sd.id) ?? [];
            const isExpanded = expandedSds.has(sd.id);

            return (
              <Box key={sd.id} sx={{ mb: 2 }}>
                <Box
                  display="flex"
                  alignItems="center"
                  sx={{
                    cursor: 'pointer',
                    py: 1,
                    px: 1,
                    borderRadius: 1,
                    '&:hover': { bgcolor: 'action.hover' },
                  }}
                  onClick={() => {
                    handleToggleSd(sd.id);
                  }}
                >
                  <FolderIcon sx={{ mr: 1, color: 'text.secondary' }} />
                  <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
                    {sd.name}
                  </Typography>
                  <Chip
                    label={`${sdProjects.length} project${sdProjects.length !== 1 ? 's' : ''}`}
                    size="small"
                    sx={{ mr: 1 }}
                  />
                  {isExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                </Box>

                <Collapse in={isExpanded}>
                  {sdProjects.length === 0 ? (
                    <Typography variant="body2" color="text.secondary" sx={{ pl: 4, py: 1 }}>
                      No projects in this directory
                    </Typography>
                  ) : (
                    <List dense sx={{ pl: 2 }}>
                      {sdProjects.map((project) => (
                        <ListItem
                          key={project.id}
                          sx={{
                            border: 1,
                            borderColor: project.deleted ? 'error.light' : 'divider',
                            borderRadius: 1,
                            mb: 1,
                            opacity: project.deleted ? 0.6 : 1,
                          }}
                        >
                          <ListItemText
                            primary={
                              <Box display="flex" alignItems="center" gap={1}>
                                <Typography
                                  variant="caption"
                                  sx={{
                                    fontFamily: 'monospace',
                                    bgcolor: 'action.selected',
                                    px: 0.5,
                                    borderRadius: 0.5,
                                  }}
                                >
                                  {project.slugPrefix}
                                </Typography>
                                <Typography variant="subtitle2">{project.name}</Typography>
                                {project.deleted && (
                                  <Chip
                                    label="Deleted"
                                    size="small"
                                    color="error"
                                    variant="outlined"
                                  />
                                )}
                              </Box>
                            }
                            secondary={
                              project.description ??
                              `${project.taskCount} task${project.taskCount !== 1 ? 's' : ''}`
                            }
                          />
                          <ListItemSecondaryAction>
                            <Box display="flex" gap={0.5}>
                              {project.deleted ? (
                                <>
                                  <IconButton
                                    edge="end"
                                    aria-label="restore"
                                    onClick={() => {
                                      void handleRestore(project);
                                    }}
                                    size="small"
                                  >
                                    <RestoreIcon />
                                  </IconButton>
                                  <IconButton
                                    edge="end"
                                    aria-label="purge"
                                    onClick={() => {
                                      handlePurgeClick(project);
                                    }}
                                    size="small"
                                    color="error"
                                  >
                                    <DeleteForeverIcon />
                                  </IconButton>
                                </>
                              ) : (
                                <>
                                  <IconButton
                                    edge="end"
                                    aria-label="settings"
                                    onClick={() => {
                                      handleProjectClick(project);
                                    }}
                                    size="small"
                                  >
                                    <SettingsIcon />
                                  </IconButton>
                                  <IconButton
                                    edge="end"
                                    aria-label="delete"
                                    onClick={() => {
                                      handleDeleteClick(project);
                                    }}
                                    size="small"
                                  >
                                    <DeleteIcon />
                                  </IconButton>
                                </>
                              )}
                            </Box>
                          </ListItemSecondaryAction>
                        </ListItem>
                      ))}
                    </List>
                  )}
                </Collapse>
              </Box>
            );
          })}
        </Box>
      )}

      {/* Create Project Dialog */}
      <CreateProjectDialog
        open={createDialogOpen}
        onClose={() => {
          setCreateDialogOpen(false);
        }}
      />

      {/* Delete Project Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => {
          setDeleteDialogOpen(false);
        }}
      >
        <DialogTitle>Delete Project?</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to delete &quot;{projectToDelete?.name}&quot;?
          </Typography>
          <Alert severity="warning" sx={{ mt: 2 }}>
            The project will be marked as deleted but can be restored later. Tasks in this project
            will not be deleted.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDeleteDialogOpen(false);
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handleDeleteConfirm();
            }}
            color="error"
            variant="contained"
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>

      {/* Purge Project Confirmation Dialog */}
      <Dialog
        open={purgeDialogOpen}
        onClose={() => {
          if (!purging) {
            setPurgeDialogOpen(false);
          }
        }}
      >
        <DialogTitle>Permanently Purge Project?</DialogTitle>
        <DialogContent>
          <Typography>
            Are you sure you want to permanently purge &quot;{projectToPurge?.name}&quot;?
          </Typography>
          <Alert severity="error" sx={{ mt: 2 }}>
            This will permanently delete all {projectToPurge?.taskCount ?? 0} task
            {projectToPurge?.taskCount !== 1 ? 's' : ''} in this project and remove the project
            entirely. This action cannot be undone.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setPurgeDialogOpen(false);
            }}
            disabled={purging}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              void handlePurgeConfirm();
            }}
            color="error"
            variant="contained"
            disabled={purging}
          >
            {purging ? 'Purging...' : 'Purge Permanently'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
