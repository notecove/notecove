/**
 * StateColumnConfig Component
 *
 * Configuration for state-based board columns.
 * Allows selecting which states to show as columns and reordering them.
 * Phase 4: Kanban (Desktop) - Board Configuration UI
 */

import { useCallback, useMemo } from 'react';
import {
  Box,
  Checkbox,
  FormControlLabel,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  IconButton,
  Typography,
} from '@mui/material';
import {
  DragIndicator as DragIcon,
  KeyboardArrowUp as UpIcon,
  KeyboardArrowDown as DownIcon,
} from '@mui/icons-material';
import type { KanbanColumnConfig, StateConfig } from '@notecove/shared';

interface StateColumnConfigProps {
  /** Current column configuration */
  columns: KanbanColumnConfig[];
  /** All available project states */
  states: StateConfig[];
  /** Callback when columns change */
  onChange: (columns: KanbanColumnConfig[]) => void;
}

export function StateColumnConfig({ columns, states, onChange }: StateColumnConfigProps) {
  // Get set of enabled state IDs
  const enabledStateIds = useMemo(
    () => new Set(columns.map((c) => c.stateId).filter(Boolean)),
    [columns]
  );

  // Toggle a state on/off
  const handleToggleState = useCallback(
    (state: StateConfig) => {
      if (enabledStateIds.has(state.id)) {
        // Remove this state's column
        onChange(columns.filter((c) => c.stateId !== state.id));
      } else {
        // Add this state as a new column at the end
        const newColumn: KanbanColumnConfig = {
          id: state.id,
          name: state.name,
          stateId: state.id,
          color: state.color,
          order: columns.length,
        };
        onChange([...columns, newColumn]);
      }
    },
    [columns, enabledStateIds, onChange]
  );

  // Move a column up in order
  const handleMoveUp = useCallback(
    (columnId: string) => {
      const sorted = [...columns].sort((a, b) => a.order - b.order);
      const index = sorted.findIndex((c) => c.id === columnId);
      if (index <= 0) return;

      [sorted[index - 1], sorted[index]] = [sorted[index]!, sorted[index - 1]!];
      onChange(sorted.map((c, i) => ({ ...c, order: i })));
    },
    [columns, onChange]
  );

  // Move a column down in order
  const handleMoveDown = useCallback(
    (columnId: string) => {
      const sorted = [...columns].sort((a, b) => a.order - b.order);
      const index = sorted.findIndex((c) => c.id === columnId);
      if (index < 0 || index >= sorted.length - 1) return;

      [sorted[index], sorted[index + 1]] = [sorted[index + 1]!, sorted[index]!];
      onChange(sorted.map((c, i) => ({ ...c, order: i })));
    },
    [columns, onChange]
  );

  // Sort columns by order for display
  const sortedColumns = [...columns].sort((a, b) => a.order - b.order);

  return (
    <Box>
      <Typography
        variant="body2"
        sx={{
          color: 'text.secondary',
          mb: 2,
        }}
      >
        Select states to show as columns. Drag or use arrows to reorder.
      </Typography>

      {/* Column list (enabled states in order) */}
      {sortedColumns.length > 0 && (
        <List dense sx={{ mb: 2, bgcolor: 'background.paper', borderRadius: 1 }}>
          {sortedColumns.map((column, index) => {
            const state = states.find((s) => s.id === column.stateId);
            return (
              <ListItem
                key={column.id}
                secondaryAction={
                  <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <IconButton
                      size="small"
                      onClick={() => handleMoveUp(column.id)}
                      disabled={index === 0}
                    >
                      <UpIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      onClick={() => handleMoveDown(column.id)}
                      disabled={index === sortedColumns.length - 1}
                    >
                      <DownIcon fontSize="small" />
                    </IconButton>
                  </Box>
                }
              >
                <ListItemIcon sx={{ minWidth: 36 }}>
                  <DragIcon sx={{ color: 'text.disabled' }} />
                </ListItemIcon>
                <ListItemIcon sx={{ minWidth: 24 }}>
                  <Box
                    sx={{
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      bgcolor: column.color || state?.color || '#888',
                    }}
                  />
                </ListItemIcon>
                <ListItemText primary={column.name} slotProps={{ primary: { variant: 'body2' } }} />
              </ListItem>
            );
          })}
        </List>
      )}

      {/* Checkbox list of all states */}
      <Typography
        variant="caption"
        sx={{
          color: 'text.secondary',
          mb: 1,
          display: 'block',
        }}
      >
        Available States:
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
        {states
          .slice()
          .sort((a, b) => a.order - b.order)
          .map((state) => (
            <FormControlLabel
              key={state.id}
              control={
                <Checkbox
                  checked={enabledStateIds.has(state.id)}
                  onChange={() => handleToggleState(state)}
                  size="small"
                />
              }
              label={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box
                    sx={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      bgcolor: state.color,
                    }}
                  />
                  <Typography variant="body2">{state.name}</Typography>
                  {state.isTerminal && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      (Done)
                    </Typography>
                  )}
                </Box>
              }
            />
          ))}
      </Box>
    </Box>
  );
}
