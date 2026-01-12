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

import { useState, useCallback, useEffect } from 'react';
import {
  Box,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Typography,
  TextField,
} from '@mui/material';
import type { TaskCache, StateConfig, TypeConfig } from '../../types/electron';
import { PriorityIndicator } from '../TaskCard/PriorityIndicator';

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
    color?: string | null;
    projectId?: string;
    parentTaskId?: string | null;
  }) => Promise<void>;
}

const PRIORITY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Lowest',
  2: 'Low',
  3: 'Medium',
  4: 'High',
  5: 'Highest',
};

export function TaskDetailMetadata({ task, states, types, onUpdate }: TaskDetailMetadataProps) {
  const [title, setTitle] = useState(task.title);
  const [isEditingTitle, setIsEditingTitle] = useState(false);

  // Sync local title when task changes (e.g., from another source)
  useEffect(() => {
    setTitle(task.title);
  }, [task.title]);

  const handleTitleFocus = useCallback(() => {
    setIsEditingTitle(true);
  }, []);

  const handleTitleBlur = useCallback(() => {
    setIsEditingTitle(false);
    const trimmedTitle = title.trim();
    if (trimmedTitle !== task.title) {
      void onUpdate({ title: trimmedTitle || 'Untitled Task' });
    }
  }, [title, task.title, onUpdate]);

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        (e.target as HTMLInputElement).blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        setTitle(task.title);
        setIsEditingTitle(false);
      }
    },
    [task.title]
  );

  const handleStateChange = (stateId: string) => {
    void onUpdate({ stateId });
  };

  const handlePriorityChange = (priority: 1 | 2 | 3 | 4 | 5) => {
    void onUpdate({ priority });
  };

  const handleTypeChange = (typeId: string | null) => {
    void onUpdate({ typeId });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* Editable Title */}
      <Box>
        <TextField
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
          }}
          onFocus={handleTitleFocus}
          onBlur={handleTitleBlur}
          onKeyDown={handleTitleKeyDown}
          variant="standard"
          fullWidth
          placeholder="Untitled Task"
          InputProps={{
            disableUnderline: !isEditingTitle,
            sx: {
              fontSize: '1.5rem',
              fontWeight: 500,
              '& input': {
                padding: 0,
              },
            },
          }}
          sx={{
            '& .MuiInput-root': {
              '&:hover:not(.Mui-focused)': {
                '&::after': {
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                },
              },
            },
          }}
        />
      </Box>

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
                    <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>
                      (done)
                    </Typography>
                  )}
                </Box>
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Type */}
        <FormControl size="small" fullWidth>
          <InputLabel id="task-type-label">Type</InputLabel>
          <Select
            labelId="task-type-label"
            id="task-type"
            value={task.typeId ?? ''}
            label="Type"
            onChange={(e) => {
              handleTypeChange(e.target.value || null);
            }}
          >
            <MenuItem value="">
              <Typography color="text.secondary">None</Typography>
            </MenuItem>
            {types.map((type) => (
              <MenuItem key={type.id} value={type.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {type.icon && <span>{type.icon}</span>}
                  {type.name}
                </Box>
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Priority */}
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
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
                aria-label={`Set priority to ${PRIORITY_LABELS[p]}`}
                aria-pressed={task.priority === p}
              >
                <PriorityIndicator priority={p} size="small" />
                <Typography variant="caption" color="text.secondary">
                  {PRIORITY_LABELS[p]}
                </Typography>
              </Box>
            ))}
          </Box>
        </Box>

        {/* Color (simplified - just show current) */}
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Color
          </Typography>
          {task.color ? (
            <Box
              sx={{
                width: 24,
                height: 24,
                borderRadius: 1,
                bgcolor: task.color,
                border: 1,
                borderColor: 'divider',
              }}
            />
          ) : (
            <Typography variant="body2" color="text.secondary">
              No color
            </Typography>
          )}
        </Box>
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
        <Typography variant="body2" color="text.secondary">
          {task.stateName}
          {task.isTerminal && ' (completed)'}
        </Typography>
      </Box>
    </Box>
  );
}
