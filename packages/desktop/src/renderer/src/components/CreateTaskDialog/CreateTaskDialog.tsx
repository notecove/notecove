/**
 * CreateTaskDialog Component
 *
 * Dialog for creating new tasks with project and folder selection.
 * Phase 3.6: Create task flow.
 */

import { useState, useCallback, useEffect, useRef } from 'react';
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
import { useProjects, useProjectStates, useProjectTypes } from '../../hooks/useTasks';
import type { TaskCache, ProjectCache, TypeConfig } from '../../types/electron';
import type { TaskPriority } from '@notecove/shared';

// Priority labels for display
const PRIORITY_LABELS: Record<TaskPriority, string> = {
  1: 'Lowest',
  2: 'Low',
  3: 'Medium',
  4: 'High',
  5: 'Highest',
};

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
  /** Default project ID (project selector will be disabled if provided) */
  defaultProjectId?: string | undefined;
}

export function CreateTaskDialog({
  open,
  onClose,
  onCreated,
  defaultFolderId,
  activeSdId,
  defaultProjectId,
}: CreateTaskDialogProps) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId ?? null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [priority, setPriority] = useState<TaskPriority>(3); // Default to Medium
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ref for the title input to manage focus
  const titleInputRef = useRef<HTMLInputElement>(null);

  // Fetch projects
  const { projects, loading: projectsLoading } = useProjects();

  // Fetch states for selected project to get the initial state
  const { states } = useProjectStates(projectId || null);

  // Fetch types for selected project
  const { types } = useProjectTypes(projectId || null);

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
      setProjectId(defaultProjectId ?? '');
      setFolderId(defaultFolderId ?? null);
      setTypeId(null);
      setPriority(3);
      setError(null);
    }
  }, [open, defaultFolderId, defaultProjectId]);

  // Focus the title input when dialog opens
  useEffect(() => {
    if (open) {
      // Use setTimeout to ensure focus happens after dialog animation
      const timeoutId = setTimeout(() => {
        titleInputRef.current?.focus();
      }, 100);
      return () => clearTimeout(timeoutId);
    }
    return undefined;
  }, [open]);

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
        ...(typeId && { typeId }),
        priority,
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
  }, [title, projectId, folderId, typeId, priority, states, onCreated, onClose]);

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
            inputRef={titleInputRef}
            fullWidth
            required
            placeholder="What needs to be done?"
            error={!!error}
            disabled={creating}
          />

          {/* Project Selector */}
          <FormControl fullWidth required disabled={creating || !!defaultProjectId}>
            <InputLabel id="project-select-label">Project</InputLabel>
            <Select
              labelId="project-select-label"
              value={projectId}
              label="Project"
              onChange={(e: SelectChangeEvent) => {
                setProjectId(e.target.value);
                // Reset type when project changes
                setTypeId(null);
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

          {/* Type and Priority Row */}
          {projectId && (
            <Box sx={{ display: 'flex', gap: 2 }}>
              {/* Type Selector */}
              <FormControl size="small" sx={{ flex: 1 }} disabled={creating}>
                <InputLabel id="type-select-label">Type</InputLabel>
                <Select
                  labelId="type-select-label"
                  value={typeId ?? ''}
                  label="Type"
                  onChange={(e: SelectChangeEvent) => {
                    setTypeId(e.target.value || null);
                  }}
                >
                  <MenuItem value="">
                    <em>None</em>
                  </MenuItem>
                  {types.map((type: TypeConfig) => (
                    <MenuItem key={type.id} value={type.id}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        {type.icon && (
                          <Typography component="span" sx={{ fontSize: '1rem' }}>
                            {type.icon}
                          </Typography>
                        )}
                        <Typography>{type.name}</Typography>
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>

              {/* Priority Selector */}
              <FormControl size="small" sx={{ flex: 1 }} disabled={creating}>
                <InputLabel id="priority-select-label">Priority</InputLabel>
                <Select
                  labelId="priority-select-label"
                  value={priority.toString()}
                  label="Priority"
                  onChange={(e: SelectChangeEvent) => {
                    setPriority(Number(e.target.value) as TaskPriority);
                  }}
                >
                  {([1, 2, 3, 4, 5] as TaskPriority[]).map((p) => (
                    <MenuItem key={p} value={p.toString()}>
                      {PRIORITY_LABELS[p]}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
          )}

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
