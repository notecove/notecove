/**
 * CreateTaskDialog Component
 *
 * Dialog for creating new tasks with project and folder selection.
 * Phase 3.6: Create task flow.
 */

import { useState, useCallback, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Typography,
  CircularProgress,
  type SelectChangeEvent,
} from '@mui/material';
import { useProjects, useProjectStates } from '../../hooks/useTasks';
import type { TaskCache, ProjectCache } from '../../types/electron';

interface CreateTaskDialogProps {
  /** Whether the dialog is open */
  open: boolean;
  /** Callback when the dialog is closed */
  onClose: () => void;
  /** Callback when a task is created, provides the new task */
  onCreated?: (task: TaskCache) => void;
  /** Default folder ID for the new task */
  defaultFolderId?: string | null | undefined;
  /** Active storage directory ID */
  activeSdId?: string | undefined;
}

export function CreateTaskDialog({
  open,
  onClose,
  onCreated,
  defaultFolderId,
  activeSdId,
}: CreateTaskDialogProps) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId ?? null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch projects
  const { projects, loading: projectsLoading } = useProjects();

  // Fetch states for selected project to get the initial state
  const { states } = useProjectStates(projectId || null);

  // Filter projects by active SD if provided
  const availableProjects = activeSdId ? projects.filter((p) => p.sdId === activeSdId) : projects;

  // Auto-select first project if only one is available
  useEffect(() => {
    if (!projectId && availableProjects.length === 1 && availableProjects[0]) {
      setProjectId(availableProjects[0].id);
    }
  }, [availableProjects, projectId]);

  // Update folder when project changes (use project's default folder)
  useEffect(() => {
    if (projectId && !folderId) {
      const project = projects.find((p) => p.id === projectId);
      if (project?.defaultFolderId) {
        setFolderId(project.defaultFolderId);
      }
    }
  }, [projectId, folderId, projects]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setTitle('');
      setProjectId('');
      setFolderId(defaultFolderId ?? null);
      setError(null);
    }
  }, [open, defaultFolderId]);

  const handleCreate = useCallback(async () => {
    if (!title.trim() || !projectId) return;

    setCreating(true);
    setError(null);

    try {
      // Get the first non-terminal state (or first state if all are terminal)
      const initialState = states.find((s) => !s.isTerminal) ?? states[0];

      const task = await window.electronAPI.task.create({
        title: title.trim(),
        projectId,
        folderId: folderId ?? null,
      });

      // If we have an initial state and it's different from the task's state, update it
      if (initialState && task.stateId !== initialState.id) {
        await window.electronAPI.task.updateState(task.id, initialState.id);
      }

      onCreated?.(task);
      onClose();
    } catch (err) {
      console.error('[CreateTaskDialog] Failed to create task:', err);
      setError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setCreating(false);
    }
  }, [title, projectId, folderId, states, onCreated, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && !e.shiftKey && title.trim() && projectId) {
        e.preventDefault();
        void handleCreate();
      }
    },
    [handleCreate, title, projectId]
  );

  const canCreate = title.trim().length > 0 && projectId && !creating;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Create Task</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {/* Title Field */}
          <TextField
            label="Title"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
            }}
            onKeyDown={handleKeyDown}
            autoFocus
            fullWidth
            required
            placeholder="What needs to be done?"
            error={!!error}
            disabled={creating}
          />

          {/* Project Selector */}
          <FormControl fullWidth required disabled={creating}>
            <InputLabel id="project-select-label">Project</InputLabel>
            <Select
              labelId="project-select-label"
              value={projectId}
              label="Project"
              onChange={(e: SelectChangeEvent) => {
                setProjectId(e.target.value);
              }}
            >
              {projectsLoading ? (
                <MenuItem value="" disabled>
                  <CircularProgress size={20} sx={{ mr: 1 }} />
                  Loading projects...
                </MenuItem>
              ) : availableProjects.length === 0 ? (
                <MenuItem value="" disabled>
                  No projects available
                </MenuItem>
              ) : (
                availableProjects.map((project: ProjectCache) => (
                  <MenuItem key={project.id} value={project.id}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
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
                      <Typography>{project.name}</Typography>
                    </Box>
                  </MenuItem>
                ))
              )}
            </Select>
          </FormControl>

          {/* Error Message */}
          {error && (
            <Typography color="error" variant="body2">
              {error}
            </Typography>
          )}

          {/* Hint */}
          {!projectId && availableProjects.length === 0 && !projectsLoading && (
            <Typography variant="body2" color="text.secondary">
              You need to create a project before creating tasks. Go to Settings to create one.
            </Typography>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={creating}>
          Cancel
        </Button>
        <Button
          onClick={() => void handleCreate()}
          variant="contained"
          disabled={!canCreate}
          startIcon={creating ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {creating ? 'Creating...' : 'Create'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
