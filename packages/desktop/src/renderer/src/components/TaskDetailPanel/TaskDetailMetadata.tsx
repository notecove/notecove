/**
 * Task Detail Metadata
 *
 * Displays and allows editing of task metadata not covered by the header row:
 * - Assignee
 *
 * State, Type, and Priority live in TaskDetailHeader (gh#125).
 */

import { Box, TextField } from '@mui/material';
import type { TaskCache, TaskFieldVisibilityConfig } from '../../types/electron';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';

interface TaskDetailMetadataProps {
  task: TaskCache;
  onUpdate: (updates: { assigneeId?: string | null }) => Promise<void>;
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

export const PRIORITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Highest',
  2: 'High',
  3: 'Medium',
  4: 'Low',
  5: 'Lowest',
};

export function TaskDetailMetadata({
  task,
  onUpdate,
  fieldVisibility = DEFAULT_TASK_FIELD_VISIBILITY,
}: TaskDetailMetadataProps) {
  const handleAssigneeChange = (assigneeId: string | null) => {
    void onUpdate({ assigneeId });
  };

  if (!fieldVisibility.assignee) {
    return null;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <TextField
        size="small"
        fullWidth
        label="Assignee"
        slotProps={{ htmlInput: { 'aria-label': 'Assignee' } }}
        defaultValue={task.assigneeId ?? ''}
        key={task.id}
        onBlur={(e) => {
          const val = e.target.value.trim();
          handleAssigneeChange(val || null);
        }}
      />
    </Box>
  );
}
