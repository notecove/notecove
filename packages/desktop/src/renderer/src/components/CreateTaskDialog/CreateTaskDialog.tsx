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
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
  Typography,
  CircularProgress,
  type SelectChangeEvent,
} from '@mui/material';
import { EmojiTextField } from '../EmojiTextField/EmojiTextField';
import { useProjects, useProjectStates, useProjectTypes } from '../../hooks/useTasks';
import type { TaskCache, ProjectCache, TypeConfig, StateConfig } from '../../types/electron';
import type { TaskPriority } from '@notecove/shared';
import { getIconForType } from '../Settings/TypeConfigList';

// Priority labels for display
const PRIORITY_LABELS: Record<TaskPriority, string> = {
  1: 'Highest',
  2: 'High',
  3: 'Medium',
  4: 'Low',
  5: 'Lowest',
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
  /** Default state ID for the new task (overrides first non-terminal state) */
  defaultStateId?: string | undefined;
  /** Parent task ID — when provided, the new task will be created as a subtask */
  defaultParentTaskId?: string | undefined;
}

export function CreateTaskDialog({
  open,
  onClose,
  onCreated,
  defaultFolderId,
  activeSdId,
  defaultProjectId,
  defaultStateId,
  defaultParentTaskId,
}: CreateTaskDialogProps) {
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState<string>('');
  const [folderId, setFolderId] = useState<string | null>(defaultFolderId ?? null);
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [stateId, setStateId] = useState<string | null>(null);
  const [priority, setPriority] = useState<TaskPriority>(3); // Default to Medium
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Initialize stateId when states load or project changes:
  // Use defaultStateId if it's valid for this project, else first non-terminal state.
  useEffect(() => {
    if (!projectId || states.length === 0) {
      setStateId(null);
      return;
    }
    if (defaultStateId && states.some((s) => s.id === defaultStateId)) {
      setStateId(defaultStateId);
    } else {
      const firstNonTerminal = states.find((s) => !s.isTerminal) ?? states[0];
      setStateId(firstNonTerminal?.id ?? null);
    }
  }, [projectId, states, defaultStateId]);

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      setTitle('');
      setProjectId(defaultProjectId ?? '');
      setFolderId(defaultFolderId ?? null);
      setTypeIds([]);
      setStateId(null); // will be re-set by the stateId effect once states load
      setPriority(3);
      setError(null);
    }
  }, [open, defaultFolderId, defaultProjectId]);

  const handleCreate = useCallback(async () => {
    if (!title.trim() || !projectId) return;

    setCreating(true);
    setError(null);

    try {
      const task = await window.electronAPI.task.create({
        title: title.trim(),
        projectId,
        folderId: folderId ?? null,
        ...(typeIds.length > 0 && { typeIds }),
        priority,
        ...(stateId && { stateId }),
        ...(defaultParentTaskId && { parentTaskId: defaultParentTaskId }),
      });

      onCreated?.(task);
      onClose();
    } catch (err) {
      console.error('[CreateTaskDialog] Failed to create task:', err);
      setError(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setCreating(false);
    }
  }, [
    title,
    projectId,
    folderId,
    typeIds,
    stateId,
    priority,
    defaultParentTaskId,
    onCreated,
    onClose,
  ]);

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
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="create-task-dialog-title"
    >
      <DialogTitle id="create-task-dialog-title">Create Task</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {/* Title Field */}
          <EmojiTextField
            label="Title"
            value={title}
            onChange={setTitle}
            onKeyDown={handleKeyDown}
            // Opened by a user action; moving focus to the field is the expected behavior
            // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
            autoFocus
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
                setTypeIds([]);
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
                  multiple
                  value={typeIds}
                  label="Type"
                  onChange={(e) => {
                    setTypeIds(e.target.value as string[]);
                  }}
                  renderValue={(selected) => {
                    if (selected.length === 0) return <em>None</em>;
                    return selected
                      .map((id) => {
                        const type = types.find((t: TypeConfig) => t.id === id);
                        return type ? type.name : id;
                      })
                      .join(', ');
                  }}
                >
                  {types.map((type: TypeConfig) => (
                    <MenuItem key={type.id} value={type.id}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ display: 'flex', fontSize: '1rem' }}>
                          {getIconForType(type.icon)}
                        </Box>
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

          {/* State Selector */}
          {projectId && states.length > 0 && (
            <FormControl size="small" fullWidth disabled={creating}>
              <InputLabel id="state-select-label">State</InputLabel>
              <Select
                labelId="state-select-label"
                value={stateId ?? ''}
                label="State"
                onChange={(e: SelectChangeEvent) => {
                  setStateId(e.target.value || null);
                }}
              >
                {states.map((state: StateConfig) => (
                  <MenuItem key={state.id} value={state.id}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Box
                        sx={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          bgcolor: state.color,
                          flexShrink: 0,
                        }}
                      />
                      <Typography>{state.name}</Typography>
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}

          {/* Error Message */}
          {error && (
            <Typography color="error" variant="body2">
              {error}
            </Typography>
          )}

          {/* Hint */}
          {!projectId && availableProjects.length === 0 && !projectsLoading && (
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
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
