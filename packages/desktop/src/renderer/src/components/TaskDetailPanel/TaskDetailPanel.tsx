/**
 * Task Detail Panel
 *
 * Main panel for viewing and editing task details.
 * Displays task metadata, editor, relationships, and comments.
 */

import { Box, CircularProgress, Typography, Alert } from '@mui/material';
import { useTask, useProject, useProjectStates, useProjectTypes } from '../../hooks/useTasks';
import { TaskDetailHeader } from './TaskDetailHeader';
import { TaskDetailMetadata } from './TaskDetailMetadata';
import { TaskCommentsSection } from '../TaskCommentsSection';

interface TaskDetailPanelProps {
  /** ID of the task to display */
  taskId: string;
  /** Callback when the panel is closed */
  onClose?: () => void;
}

export function TaskDetailPanel({ taskId, onClose }: TaskDetailPanelProps) {
  const { task, loading: taskLoading, error: taskError } = useTask(taskId);
  const { project, loading: projectLoading } = useProject(task?.projectId ?? null);
  const { states, loading: statesLoading } = useProjectStates(task?.projectId ?? null);
  const { types, loading: typesLoading } = useProjectTypes(task?.projectId ?? null);

  const loading = taskLoading || projectLoading || statesLoading || typesLoading;

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          minHeight: 200,
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (taskError) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error">Failed to load task: {taskError.message}</Alert>
      </Box>
    );
  }

  if (!task) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="warning">Task not found</Alert>
      </Box>
    );
  }

  const handleUpdate = async (updates: {
    title?: string;
    folderId?: string | null;
    stateId?: string;
    priority?: 1 | 2 | 3 | 4 | 5;
    typeId?: string | null;
    color?: string | null;
    projectId?: string;
    parentTaskId?: string | null;
  }) => {
    try {
      await window.electronAPI.task.update(taskId, updates);
    } catch (err) {
      console.error('[TaskDetailPanel] Failed to update task:', err);
    }
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: 'background.paper',
      }}
    >
      <TaskDetailHeader task={task} project={project} onClose={onClose} />

      <Box
        sx={{
          flex: 1,
          overflow: 'auto',
          p: 2,
        }}
      >
        <TaskDetailMetadata task={task} states={states} types={types} onUpdate={handleUpdate} />

        {/* Task description placeholder - will integrate TipTap editor later */}
        <Box
          sx={{
            mt: 3,
            p: 2,
            border: 1,
            borderColor: 'divider',
            borderRadius: 1,
            minHeight: 200,
          }}
        >
          <Typography variant="body2" color="text.secondary">
            {task.contentPreview || 'No description yet. Click to add one...'}
          </Typography>
        </Box>

        {/* Relationships section placeholder */}
        <Box sx={{ mt: 3 }}>
          <Typography variant="subtitle2" color="text.secondary" gutterBottom>
            Relationships
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Relationships section coming soon...
          </Typography>
        </Box>

        {/* Comments section */}
        <TaskCommentsSection taskId={taskId} />
      </Box>
    </Box>
  );
}
