/**
 * CustomColumnConfig Component
 *
 * Configuration for custom filter-based board columns.
 * Allows adding, removing, reordering columns, and configuring filters.
 * Phase 4: Kanban (Desktop) - Board Configuration UI
 */

import { useCallback } from 'react';
import { generateBase32Id } from '@shared/utils/id-generation';
import {
  Box,
  Button,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  TextField,
  Typography,
  Paper,
  Collapse,
} from '@mui/material';
import {
  Add as AddIcon,
  Delete as DeleteIcon,
  KeyboardArrowUp as UpIcon,
  KeyboardArrowDown as DownIcon,
  Tune as ConfigIcon,
  DragIndicator as DragIcon,
} from '@mui/icons-material';
import { useState } from 'react';
import { describeColumnSort, parseColumnSort, parseFilter } from '@notecove/shared';
import type { KanbanColumnConfig, StateConfig, TypeConfig } from '@notecove/shared';
import { FilterBuilder, type FilterBuilderTask } from './FilterBuilder';
import { ColorPickerPopover } from './ColorPickerPopover';
import { ColumnSortEditor } from './ColumnSortEditor';

interface CustomColumnConfigProps {
  /** Current column configuration */
  columns: KanbanColumnConfig[];
  /** Callback when columns change */
  onChange: (columns: KanbanColumnConfig[]) => void;
  /** Available project states for filtering */
  states?: StateConfig[];
  /** Available project types for filtering */
  types?: TypeConfig[];
  /** Project tasks, for the "subtree of" picker in column filters */
  tasks?: FilterBuilderTask[];
  /** Available hashtags for tag filtering */
  tags?: string[];
}

/** Available tags plus any already in the column's filter, so those can always be unchecked. */
function tagsForColumn(available: string[] | undefined, filterJson: string | undefined): string[] {
  const selected = (filterJson ? parseFilter(filterJson)?.tagIds : undefined) ?? [];
  return [...new Set([...(available ?? []), ...selected])];
}

/** "Sorted by ..." for a column with a usable sort, else undefined */
function sortSummary(sort: string | undefined): string | undefined {
  const parsed = parseColumnSort(sort);
  return parsed ? describeColumnSort(parsed) : undefined;
}

export function CustomColumnConfig({
  columns,
  onChange,
  states,
  types,
  tasks,
  tags,
}: CustomColumnConfigProps) {
  // Track which column's filter is expanded
  const [expandedColumnId, setExpandedColumnId] = useState<string | null>(null);

  // Add a new column
  const handleAddColumn = useCallback(() => {
    const newColumn: KanbanColumnConfig = {
      id: generateBase32Id(),
      name: `Column ${columns.length + 1}`,
      order: columns.length,
    };
    onChange([...columns, newColumn]);
    setExpandedColumnId(newColumn.id);
  }, [columns, onChange]);

  // Remove a column
  const handleRemoveColumn = useCallback(
    (columnId: string) => {
      const newColumns = columns
        .filter((c) => c.id !== columnId)
        .map((c, i) => ({ ...c, order: i }));
      onChange(newColumns);
      if (expandedColumnId === columnId) {
        setExpandedColumnId(null);
      }
    },
    [columns, expandedColumnId, onChange]
  );

  // Update column name
  const handleUpdateName = useCallback(
    (columnId: string, name: string) => {
      onChange(columns.map((c) => (c.id === columnId ? { ...c, name } : c)));
    },
    [columns, onChange]
  );

  // Update column filter
  const handleUpdateFilter = useCallback(
    (columnId: string, filter: string | undefined) => {
      onChange(
        columns.map((c) => {
          if (c.id !== columnId) return c;
          const updated = { ...c };
          if (filter === undefined) {
            delete updated.filter;
          } else {
            updated.filter = filter;
          }
          return updated;
        })
      );
    },
    [columns, onChange]
  );

  // Update column sort; clearing removes the key (the dialog tells the CRDT to delete it)
  const handleUpdateSort = useCallback(
    (columnId: string, sort: string | undefined) => {
      onChange(
        columns.map((c) => {
          if (c.id !== columnId) return c;
          const updated = { ...c };
          if (sort === undefined) {
            delete updated.sort;
          } else {
            updated.sort = sort;
          }
          return updated;
        })
      );
    },
    [columns, onChange]
  );

  // Update column color
  const handleUpdateColor = useCallback(
    (columnId: string, color: string | undefined) => {
      onChange(
        columns.map((c) => {
          if (c.id !== columnId) return c;
          const updated = { ...c };
          if (color === undefined) {
            delete updated.color;
          } else {
            updated.color = color;
          }
          return updated;
        })
      );
    },
    [columns, onChange]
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

  // Toggle expanded state
  const handleToggleExpanded = useCallback((columnId: string) => {
    setExpandedColumnId((prev) => (prev === columnId ? null : columnId));
  }, []);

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
        Add columns with custom filters. Tasks appear in the first matching column.
      </Typography>

      {/* Column list */}
      {sortedColumns.length > 0 ? (
        <List sx={{ bgcolor: 'background.paper', borderRadius: 1, mb: 2 }}>
          {sortedColumns.map((column, index) => (
            <Paper
              key={column.id}
              component="li"
              variant="outlined"
              sx={{ mb: 1, listStyle: 'none' }}
            >
              <ListItem
                component="div"
                secondaryAction={
                  <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <IconButton
                      size="small"
                      aria-label={`Edit filter for ${column.name}`}
                      aria-expanded={expandedColumnId === column.id}
                      onClick={() => handleToggleExpanded(column.id)}
                    >
                      <ConfigIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Move ${column.name} up`}
                      onClick={() => handleMoveUp(column.id)}
                      disabled={index === 0}
                    >
                      <UpIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Move ${column.name} down`}
                      onClick={() => handleMoveDown(column.id)}
                      disabled={index === sortedColumns.length - 1}
                    >
                      <DownIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      aria-label={`Delete column ${column.name}`}
                      onClick={() => handleRemoveColumn(column.id)}
                      color="error"
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Box>
                }
              >
                <ListItemIcon sx={{ minWidth: 36 }}>
                  <DragIcon sx={{ color: 'text.disabled' }} />
                </ListItemIcon>
                <ListItemIcon sx={{ minWidth: 32 }}>
                  <ColorPickerPopover
                    color={column.color}
                    onChange={(color) => handleUpdateColor(column.id, color)}
                  />
                </ListItemIcon>
                <ListItemText
                  primary={
                    <TextField
                      value={column.name}
                      onChange={(e) => handleUpdateName(column.id, e.target.value)}
                      variant="standard"
                      size="small"
                      sx={{ width: 200 }}
                      slotProps={{ htmlInput: { 'aria-label': `Name of column ${index + 1}` } }}
                    />
                  }
                  secondary={
                    <>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {column.filter ? 'Filter active' : 'No filter (matches all)'}
                      </Typography>
                      {sortSummary(column.sort) && (
                        <Typography
                          variant="caption"
                          sx={{ color: 'text.secondary', display: 'block' }}
                        >
                          {sortSummary(column.sort)}
                        </Typography>
                      )}
                    </>
                  }
                />
              </ListItem>
              <Collapse in={expandedColumnId === column.id} timeout="auto" unmountOnExit>
                <Box sx={{ p: 2, pt: 0 }}>
                  <FilterBuilder
                    filter={column.filter}
                    onChange={(filter) => handleUpdateFilter(column.id, filter)}
                    states={states ?? []}
                    types={types ?? []}
                    {...(tasks && { tasks })}
                    tags={tagsForColumn(tags, column.filter)}
                  />
                  <Box sx={{ mt: 2 }}>
                    <ColumnSortEditor
                      sort={column.sort}
                      onChange={(sort) => handleUpdateSort(column.id, sort)}
                    />
                  </Box>
                </Box>
              </Collapse>
            </Paper>
          ))}
        </List>
      ) : (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
            mb: 2,
            fontStyle: 'italic',
          }}
        >
          No columns configured. Add at least one column.
        </Typography>
      )}

      {/* Add column button */}
      <Button startIcon={<AddIcon />} onClick={handleAddColumn} variant="outlined" size="small">
        Add Column
      </Button>
    </Box>
  );
}
