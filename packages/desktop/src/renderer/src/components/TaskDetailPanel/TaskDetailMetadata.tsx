/**
 * Task Detail Metadata
 *
 * Displays and allows editing of task metadata:
 * - Title (editable)
 * - State (dropdown)
 * - Priority (selector)
 * - Type (dropdown)
 * - Color (picker)
 */

import {
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Typography,
  TextField,
} from '@mui/material';
import type {
  TaskCache,
  StateConfig,
  TypeConfig,
  TaskFieldVisibilityConfig,
} from '../../types/electron';
import { DEFAULT_TASK_FIELD_VISIBILITY } from '@notecove/shared';
import { PriorityIndicator } from '../TaskCard/PriorityIndicator';
import { getIconForType } from '../Settings/TypeConfigList';

interface TaskDetailMetadataProps {
  task: TaskCache;
  states: StateConfig[];
  types: TypeConfig[];
  onUpdate: (updates: {
    title?: string;
    folderId?: string | null;
    stateId?: string;
    priority?: 1 | 2 | 3 | 4 | 5;
    typeId?: string | null;
    typeIds?: string[];
    color?: string | null;
    projectId?: string;
    parentTaskId?: string | null;
    assigneeId?: string | null;
  }) => Promise<void>;
  fieldVisibility?: Required<TaskFieldVisibilityConfig>;
}

const PRIORITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Highest',
  2: 'High',
  3: 'Medium',
  4: 'Low',
  5: 'Lowest',
};

export function TaskDetailMetadata({
  task,
  states,
  types,
  onUpdate,
  fieldVisibility = DEFAULT_TASK_FIELD_VISIBILITY,
}: TaskDetailMetadataProps) {
  const handleStateChange = (stateId: string) => {
    void onUpdate({ stateId });
  };

  const handlePriorityChange = (priority: 1 | 2 | 3 | 4 | 5) => {
    void onUpdate({ priority });
  };

  const handleTypeChange = (typeIds: string[]) => {
    void onUpdate({ typeIds });
  };

  const handleAssigneeChange = (assigneeId: string | null) => {
    void onUpdate({ assigneeId });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Metadata grid */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: 2,
        }}
      >
        {/* State */}
        <FormControl size="small" fullWidth>
          <InputLabel id="task-state-label">State</InputLabel>
          <Select
            labelId="task-state-label"
            id="task-state"
            value={task.stateId}
            label="State"
            onChange={(e) => {
              handleStateChange(e.target.value);
            }}
          >
            {states.map((state) => (
              <MenuItem key={state.id} value={state.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box
                    sx={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      bgcolor: state.color,
                    }}
                  />
                  {state.name}
                  {state.isTerminal && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        ml: 1,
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

        {/* Type */}
        {fieldVisibility.typeBadge && (
          <FormControl size="small" fullWidth>
            <InputLabel id="task-type-label">Type</InputLabel>
            <Select
              labelId="task-type-label"
              id="task-type"
              multiple
              value={task.typeIds ?? (task.typeId ? [task.typeId] : [])}
              label="Type"
              onChange={(e) => {
                const val = e.target.value as string[];
                handleTypeChange(val);
              }}
              renderValue={(selected) => {
                if ((selected as string[]).length === 0)
                  return (
                    <Typography
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      None
                    </Typography>
                  );
                return (selected as string[])
                  .map((id) => {
                    const type = types.find((t) => t.id === id);
                    return type ? type.name : id;
                  })
                  .join(', ');
              }}
            >
              {types.map((type) => (
                <MenuItem key={type.id} value={type.id}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ display: 'flex', fontSize: '1rem' }}>
                      {getIconForType(type.icon)}
                    </Box>
                    {type.name}
                  </Box>
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}

        {/* Priority */}
        {fieldVisibility.priority && (
          <Box>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                display: 'block',
                mb: 0.5,
              }}
            >
              Priority
            </Typography>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
              {([1, 2, 3, 4, 5] as const).map((p) => (
                <Box
                  key={p}
                  onClick={() => {
                    handlePriorityChange(p);
                  }}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.5,
                    px: 1,
                    py: 0.5,
                    borderRadius: 1,
                    cursor: 'pointer',
                    bgcolor: task.priority === p ? 'action.selected' : 'transparent',
                    '&:hover': {
                      bgcolor: task.priority === p ? 'action.selected' : 'action.hover',
                    },
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`Set priority to ${PRIORITY_LABELS[p]}`}
                  aria-pressed={task.priority === p}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handlePriorityChange(p);
                    }
                  }}
                >
                  <PriorityIndicator priority={p} size="small" />
                  <Typography
                    variant="caption"
                    sx={{
                      color: 'text.secondary',
                    }}
                  >
                    {PRIORITY_LABELS[p]}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
        )}

        {/* Assignee */}
        {fieldVisibility.assignee && (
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
        )}
      </Box>

      {/* Current state badge (visual indicator) */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1 }}>
        <Box
          sx={{
            width: 8,
            height: 8,
            borderRadius: '50%',
            bgcolor: task.stateColor,
          }}
        />
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          {task.stateName}
          {task.isTerminal && ' (completed)'}
        </Typography>
      </Box>
    </Box>
  );
}
