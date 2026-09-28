/**
 * FilterBuilder Component
 *
 * UI for building filter criteria for custom board columns.
 * Filters can match by state, type, priority, or blocker status.
 * Phase 4: Kanban (Desktop) - Board Configuration UI
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  FormControl,
  FormControlLabel,
  FormLabel,
  Checkbox,
  FormGroup,
  Typography,
  Chip,
} from '@mui/material';
import type {
  KanbanColumnFilter,
  TaskPriority,
  TaskDepthFilter,
  BlockerFilterValue,
  StateConfig,
  TypeConfig,
} from '@notecove/shared';
import {
  parseFilter,
  serializeFilter,
  isFilterEmpty,
  KANBAN_NO_TYPE_SENTINEL,
} from '@notecove/shared';

// Depth labels for display
const DEPTH_OPTIONS: Array<{ value: TaskDepthFilter; label: string }> = [
  { value: 'root', label: 'Top-level (no parent)' },
  { value: 'has-parent', label: 'Has parent' },
  { value: 'leaf', label: 'Leaf (no children)' },
  { value: 'parent', label: 'Has children' },
  { value: 'has-grandchildren', label: 'Has grandchildren' },
  { value: 'has-great-grandchildren', label: 'Has great-grandchildren' },
];

// Priority labels for display
const PRIORITY_OPTIONS: Array<{ value: TaskPriority; label: string }> = [
  { value: 1, label: 'Highest' },
  { value: 2, label: 'High' },
  { value: 3, label: 'Medium' },
  { value: 4, label: 'Low' },
  { value: 5, label: 'Lowest' },
];

interface FilterBuilderProps {
  /** Current filter (JSON string or undefined) */
  filter: string | undefined;
  /** Callback when filter changes */
  onChange: (filter: string | undefined) => void;
  /** Available project states for state filtering */
  states?: StateConfig[];
  /** Available project types for type filtering */
  types?: TypeConfig[];
  /** Available hashtags for tag filtering (e.g. ['#urgent', '#review']) */
  tags?: string[];
}

export function FilterBuilder({ filter, onChange, states, types, tags }: FilterBuilderProps) {
  // Parse the filter into state
  const [filterState, setFilterState] = useState<KanbanColumnFilter>(() => {
    return parseFilter(filter) ?? {};
  });

  // Update filter state when prop changes
  useEffect(() => {
    setFilterState(parseFilter(filter) ?? {});
  }, [filter]);

  // Update parent when filter state changes
  const updateFilter = useCallback(
    (newState: KanbanColumnFilter) => {
      setFilterState(newState);
      if (isFilterEmpty(newState)) {
        onChange(undefined);
      } else {
        onChange(serializeFilter(newState));
      }
    },
    [onChange]
  );

  // Toggle a priority
  const handleTogglePriority = useCallback(
    (priority: TaskPriority) => {
      const current = filterState.priorities ?? [];
      const newPriorities = current.includes(priority)
        ? current.filter((p) => p !== priority)
        : [...current, priority].sort((a, b) => b - a);
      const updated: KanbanColumnFilter = { ...filterState };
      if (newPriorities.length > 0) {
        updated.priorities = newPriorities;
      } else {
        delete updated.priorities;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle a blockerFilter value
  const handleToggleBlockerFilter = useCallback(
    (value: BlockerFilterValue) => {
      const current = filterState.blockerFilter ?? [];
      const newValues = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      const updated: KanbanColumnFilter = { ...filterState };
      if (newValues.length > 0) {
        updated.blockerFilter = newValues;
      } else {
        delete updated.blockerFilter;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle isTerminal filter
  const handleToggleTerminal = useCallback(
    (value: boolean | null) => {
      const updated: KanbanColumnFilter = { ...filterState };
      if (value === null) {
        delete updated.isTerminal;
      } else {
        updated.isTerminal = value;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle a state ID in filter
  const handleToggleState = useCallback(
    (stateId: string) => {
      const current = filterState.stateIds ?? [];
      const newStateIds = current.includes(stateId)
        ? current.filter((id) => id !== stateId)
        : [...current, stateId];
      const updated: KanbanColumnFilter = { ...filterState };
      if (newStateIds.length > 0) {
        updated.stateIds = newStateIds;
      } else {
        delete updated.stateIds;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle a type ID in filter
  const handleToggleType = useCallback(
    (typeId: string) => {
      const current = filterState.typeIds ?? [];
      const newTypeIds = current.includes(typeId)
        ? current.filter((id) => id !== typeId)
        : [...current, typeId];
      const updated: KanbanColumnFilter = { ...filterState };
      if (newTypeIds.length > 0) {
        updated.typeIds = newTypeIds;
      } else {
        delete updated.typeIds;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle a hashtag in filter
  const handleToggleTag = useCallback(
    (tag: string) => {
      const current = filterState.tagIds ?? [];
      const newTagIds = current.includes(tag)
        ? current.filter((t) => t !== tag)
        : [...current, tag];
      const updated: KanbanColumnFilter = { ...filterState };
      if (newTagIds.length > 0) {
        updated.tagIds = newTagIds;
      } else {
        delete updated.tagIds;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Toggle a depth filter
  const handleToggleDepth = useCallback(
    (depth: TaskDepthFilter) => {
      const current = filterState.depths ?? [];
      const newDepths = current.includes(depth)
        ? current.filter((d) => d !== depth)
        : [...current, depth];
      const updated: KanbanColumnFilter = { ...filterState };
      if (newDepths.length > 0) {
        updated.depths = newDepths;
      } else {
        delete updated.depths;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Clear all filters
  const handleClearAll = useCallback(() => {
    updateFilter({});
  }, [updateFilter]);

  const hasAnyFilter = !isFilterEmpty(filterState);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="subtitle2">Filter Criteria</Typography>
        {hasAnyFilter && (
          <Chip label="Clear All" size="small" onClick={handleClearAll} onDelete={handleClearAll} />
        )}
      </Box>

      {/* State Filter */}
      {states && states.length > 0 && (
        <FormControl component="fieldset" variant="standard">
          <FormLabel component="legend">
            <Typography variant="caption">States</Typography>
          </FormLabel>
          <FormGroup>
            {[...states]
              .sort((a, b) => a.order - b.order)
              .map((state) => (
                <FormControlLabel
                  key={state.id}
                  control={
                    <Checkbox
                      checked={filterState.stateIds?.includes(state.id) ?? false}
                      onChange={() => handleToggleState(state.id)}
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
                    </Box>
                  }
                />
              ))}
          </FormGroup>
        </FormControl>
      )}

      {/* Type Filter */}
      {types && types.length > 0 && (
        <FormControl component="fieldset" variant="standard">
          <FormLabel component="legend">
            <Typography variant="caption">Types</Typography>
          </FormLabel>
          <FormGroup>
            {[...types]
              .sort((a, b) => a.order - b.order)
              .map((type) => (
                <FormControlLabel
                  key={type.id}
                  control={
                    <Checkbox
                      checked={filterState.typeIds?.includes(type.id) ?? false}
                      onChange={() => handleToggleType(type.id)}
                      size="small"
                    />
                  }
                  label={<Typography variant="body2">{type.name}</Typography>}
                />
              ))}
            <FormControlLabel
              key={KANBAN_NO_TYPE_SENTINEL}
              control={
                <Checkbox
                  checked={filterState.typeIds?.includes(KANBAN_NO_TYPE_SENTINEL) ?? false}
                  onChange={() => handleToggleType(KANBAN_NO_TYPE_SENTINEL)}
                  size="small"
                />
              }
              label={
                <Typography variant="body2" sx={{ fontStyle: 'italic' }}>
                  (No type)
                </Typography>
              }
            />
          </FormGroup>
        </FormControl>
      )}

      {/* Tags Filter */}
      {tags && tags.length > 0 && (
        <FormControl component="fieldset" variant="standard">
          <FormLabel component="legend">
            <Typography variant="caption">Tags</Typography>
          </FormLabel>
          <FormGroup>
            {tags.map((tag) => (
              <FormControlLabel
                key={tag}
                control={
                  <Checkbox
                    checked={filterState.tagIds?.includes(tag) ?? false}
                    onChange={() => handleToggleTag(tag)}
                    size="small"
                  />
                }
                label={<Typography variant="body2">{tag}</Typography>}
              />
            ))}
          </FormGroup>
        </FormControl>
      )}

      {/* Priority Filter */}
      <FormControl component="fieldset" variant="standard">
        <FormLabel component="legend">
          <Typography variant="caption">Priority</Typography>
        </FormLabel>
        <FormGroup row>
          {PRIORITY_OPTIONS.map((option) => (
            <FormControlLabel
              key={option.value}
              control={
                <Checkbox
                  checked={filterState.priorities?.includes(option.value) ?? false}
                  onChange={() => handleTogglePriority(option.value)}
                  size="small"
                />
              }
              label={<Typography variant="body2">{option.label}</Typography>}
            />
          ))}
        </FormGroup>
      </FormControl>

      {/* Blocker Status Filter */}
      <FormControl component="fieldset" variant="standard">
        <FormLabel component="legend">
          <Typography variant="caption">Blocker Status</Typography>
        </FormLabel>
        <FormGroup>
          {(
            [
              { value: 'none', label: 'No blockers' },
              { value: 'all-completed', label: 'All blockers completed' },
              { value: 'has-uncompleted', label: 'Has uncompleted blockers' },
            ] as Array<{ value: BlockerFilterValue; label: string }>
          ).map((option) => (
            <FormControlLabel
              key={option.value}
              control={
                <Checkbox
                  checked={filterState.blockerFilter?.includes(option.value) ?? false}
                  onChange={() => handleToggleBlockerFilter(option.value)}
                  size="small"
                  slotProps={{ input: { 'aria-label': option.label } }}
                />
              }
              label={<Typography variant="body2">{option.label}</Typography>}
            />
          ))}
        </FormGroup>
      </FormControl>

      {/* Terminal State Filter */}
      <FormControl component="fieldset" variant="standard">
        <FormLabel component="legend">
          <Typography variant="caption">Completion Status</Typography>
        </FormLabel>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
          <FormControlLabel
            control={
              <Checkbox
                checked={filterState.isTerminal === true}
                indeterminate={filterState.isTerminal === undefined}
                onChange={() => {
                  if (filterState.isTerminal === true) {
                    handleToggleTerminal(false);
                  } else if (filterState.isTerminal === false) {
                    handleToggleTerminal(null);
                  } else {
                    handleToggleTerminal(true);
                  }
                }}
                size="small"
              />
            }
            label={
              <Typography variant="body2">
                {filterState.isTerminal === true
                  ? 'Completed only'
                  : filterState.isTerminal === false
                    ? 'In progress only'
                    : 'Any'}
              </Typography>
            }
          />
        </Box>
      </FormControl>

      {/* Depth Filter */}
      <FormControl component="fieldset" variant="standard">
        <FormLabel component="legend">
          <Typography variant="caption">Task Depth</Typography>
        </FormLabel>
        <FormGroup>
          {DEPTH_OPTIONS.map((option) => (
            <FormControlLabel
              key={option.value}
              control={
                <Checkbox
                  checked={filterState.depths?.includes(option.value) ?? false}
                  onChange={() => handleToggleDepth(option.value)}
                  size="small"
                />
              }
              label={<Typography variant="body2">{option.label}</Typography>}
            />
          ))}
        </FormGroup>
      </FormControl>

      {/* Summary */}
      {!hasAnyFilter && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            fontStyle: 'italic',
          }}
        >
          No filter set - column will match all tasks.
        </Typography>
      )}
    </Box>
  );
}
