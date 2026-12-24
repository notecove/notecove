/**
 * Move to Project Dialog
 *
 * Allows moving a task to a different project within the same SD.
 * Handles state/type mapping with user overrides when auto-mapping fails.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  CircularProgress,
} from '@mui/material';
import type { TaskCache, ProjectCache, StateConfig, TypeConfig } from '../../types/electron';

interface MoveToProjectDialogProps {
  open: boolean;
  task: TaskCache;
  currentProject: ProjectCache | null;
  onClose: () => void;
  onMoved: () => void;
  /** Additional task IDs for batch move (state/type mapping derived from primary task) */
  additionalTaskIds?: string[];
}

interface TargetProjectData {
  project: ProjectCache;
  states: StateConfig[];
  types: TypeConfig[];
}

export function MoveToProjectDialog({
  open,
  task,
  currentProject,
  onClose,
  onMoved,
  additionalTaskIds = [],
}: MoveToProjectDialogProps) {
  const [projects, setProjects] = useState<ProjectCache[]>([]);
  const [loading, setLoading] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selection state
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [targetData, setTargetData] = useState<TargetProjectData | null>(null);

  // Override state (for when auto-mapping fails)
  const [stateOverride, setStateOverride] = useState<string>('');
  const [typeOverride, setTypeOverride] = useState<string>('');

  // Computed mapping results
  const [autoMappedStateId, setAutoMappedStateId] = useState<string | null>(null);
  const [stateNeedsOverride, setStateNeedsOverride] = useState(false);
  const [typeNeedsOverride, setTypeNeedsOverride] = useState(false);
  // Track whether user has explicitly resolved the type override (picked a type or None)
  const [typeOverrideResolved, setTypeOverrideResolved] = useState(false);

  // Load projects for this SD when dialog opens
  useEffect(() => {
    if (!open) return;

    setLoading(true);
    setError(null);
    setSelectedProjectId('');
    setTargetData(null);
    setStateOverride('');
    setTypeOverride('');
    setTypeOverrideResolved(false);

    window.electronAPI.project
      .listBySd(task.sdId)
      .then((allProjects) => {
        // Exclude current project and deleted projects
        const available = allProjects.filter((p) => p.id !== task.projectId && !p.deleted);
        setProjects(available);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load projects');
        setLoading(false);
      });
  }, [open, task.sdId, task.projectId]);

  // Load target project states/types when selection changes
  useEffect(() => {
    if (!selectedProjectId) {
      setTargetData(null);
      setAutoMappedStateId(null);
      setStateNeedsOverride(false);
      setTypeNeedsOverride(false);
      return;
    }

    const selectedProject = projects.find((p) => p.id === selectedProjectId);
    if (!selectedProject) return;

    Promise.all([
      window.electronAPI.project.getStates(selectedProjectId),
      window.electronAPI.project.getTypes(selectedProjectId),
    ])
      .then(([states, types]) => {
        setTargetData({ project: selectedProject, states, types });

        // Auto-map state by name
        const matchedState = states.find((s) => s.name === task.stateName);
        if (matchedState) {
          setAutoMappedStateId(matchedState.id);
          setStateNeedsOverride(false);
          setStateOverride('');
        } else {
          setAutoMappedStateId(null);
          setStateNeedsOverride(true);
          // Default to first non-terminal state
          const firstNonTerminal = states.find((s) => !s.isTerminal);
          setStateOverride(firstNonTerminal?.id ?? states[0]?.id ?? '');
        }

        // Auto-map type by name (use first type name for matching)
        const primaryTypeName = task.typeNames.length > 0 ? task.typeNames[0] : null;
        if (primaryTypeName) {
          const matchedType = types.find((t) => t.name === primaryTypeName);
          if (matchedType) {
            setTypeNeedsOverride(false);
            setTypeOverride('');
            setTypeOverrideResolved(false); // not needed, but reset for clarity
          } else if (types.length === 0) {
            // Target project has no types — auto-clear
            setTypeNeedsOverride(true);
            setTypeOverride('');
            setTypeOverrideResolved(true);
          } else {
            setTypeNeedsOverride(true);
            setTypeOverride('');
            setTypeOverrideResolved(false); // user must explicitly pick
          }
        } else {
          setTypeNeedsOverride(false);
          setTypeOverride('');
          setTypeOverrideResolved(false);
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Failed to load project details');
      });
  }, [selectedProjectId, projects, task.stateName, task.typeNames]);

  const handleMove = useCallback(async () => {
    if (!selectedProjectId) return;

    setMoving(true);
    setError(null);

    try {
      const overrides: { stateId?: string; typeId?: string | null } = {};

      if (stateNeedsOverride && stateOverride) {
        overrides.stateId = stateOverride;
      }

      if (typeNeedsOverride) {
        overrides.typeId = typeOverride || null;
      }

      const allTaskIds = [task.id, ...additionalTaskIds];
      const moveOverrides = Object.keys(overrides).length > 0 ? overrides : undefined;

      await Promise.all(
        allTaskIds.map((id) =>
          window.electronAPI.task.moveToProject(id, selectedProjectId, moveOverrides)
        )
      );

      setMoving(false);
      onMoved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move task');
      setMoving(false);
    }
  }, [
    selectedProjectId,
    stateNeedsOverride,
    stateOverride,
    typeNeedsOverride,
    typeOverride,
    task.id,
    additionalTaskIds,
    onMoved,
    onClose,
  ]);

  const canMove =
    selectedProjectId &&
    (!stateNeedsOverride || stateOverride) &&
    (!typeNeedsOverride || typeOverrideResolved) &&
    !moving;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {additionalTaskIds.length > 0
          ? `Move ${additionalTaskIds.length + 1} Tasks to Project`
          : 'Move to Project'}
      </DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
            <CircularProgress />
          </Box>
        ) : projects.length === 0 ? (
          <Typography
            sx={{
              color: 'text.secondary',
            }}
          >
            No other projects available in this storage directory.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            {/* Current project info */}
            {currentProject && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Currently in: <strong>{currentProject.name}</strong>
              </Typography>
            )}

            {/* Project selector */}
            <FormControl fullWidth size="small">
              <InputLabel id="move-project-label">Target Project</InputLabel>
              <Select
                labelId="move-project-label"
                value={selectedProjectId}
                label="Target Project"
                onChange={(e) => {
                  setSelectedProjectId(e.target.value);
                }}
              >
                {projects.map((p) => (
                  <MenuItem key={p.id} value={p.id}>
                    {p.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            {/* State mapping */}
            {targetData && stateNeedsOverride && (
              <Box>
                <Alert severity="info" sx={{ mb: 1 }}>
                  No matching state &quot;{task.stateName}&quot; found in target project.
                </Alert>
                <FormControl fullWidth size="small">
                  <InputLabel id="move-state-label">Map to State</InputLabel>
                  <Select
                    labelId="move-state-label"
                    value={stateOverride}
                    label="Map to State"
                    onChange={(e) => {
                      setStateOverride(e.target.value);
                    }}
                  >
                    {targetData.states.map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Box
                            sx={{
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              bgcolor: s.color,
                            }}
                          />
                          {s.name}
                          {s.isTerminal && (
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                              }}
                            >
                              (done)
                            </Typography>
                          )}
                        </Box>
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
            )}

            {/* State auto-mapped confirmation */}
            {targetData && !stateNeedsOverride && autoMappedStateId && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                State &quot;{task.stateName}&quot; will be preserved.
              </Typography>
            )}

            {/* Type auto-mapped confirmation */}
            {targetData && !typeNeedsOverride && task.typeNames.length > 0 && (
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Type &quot;{task.typeNames[0]}&quot; will be preserved.
              </Typography>
            )}

            {/* Type mapping — show dropdown when target has types, info message when it doesn't */}
            {targetData && typeNeedsOverride && targetData.types.length > 0 && (
              <Box>
                <Alert severity="info" sx={{ mb: 1 }}>
                  No matching type &quot;{task.typeNames[0] ?? ''}&quot; found in target project.
                </Alert>
                <FormControl fullWidth size="small">
                  <InputLabel id="move-type-label">Map to Type</InputLabel>
                  <Select
                    labelId="move-type-label"
                    value={typeOverride}
                    label="Map to Type"
                    onChange={(e) => {
                      setTypeOverride(e.target.value);
                      setTypeOverrideResolved(true);
                    }}
                  >
                    {targetData.types.map((t) => (
                      <MenuItem key={t.id} value={t.id}>
                        {t.name}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>
            )}

            {/* Type auto-cleared when target has no types */}
            {targetData && typeNeedsOverride && targetData.types.length === 0 && (
              <Alert severity="info">
                Task type will be cleared (target project has no types).
              </Alert>
            )}

            {/* Subtask warning */}
            {task.childCount > 0 && selectedProjectId && (
              <Alert severity="warning">
                This task has {task.childCount} subtask{task.childCount > 1 ? 's' : ''}. Subtasks
                will stay in the current project and be detached from this parent.
              </Alert>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={moving}>
          Cancel
        </Button>
        <Button onClick={() => void handleMove()} color="primary" disabled={!canMove}>
          {moving ? 'Moving...' : 'Move'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
