/**
 * FilterBuilder Component
 *
 * UI for building filter criteria for custom board columns.
 * Filters can match by state, type, priority, or blocker status.
 * Phase 4: Kanban (Desktop) - Board Configuration UI
 */

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  FormControl,
  FormControlLabel,
  FormLabel,
  Checkbox,
  Radio,
  RadioGroup,
  FormGroup,
  Typography,
  Chip,
  TextField,
  Autocomplete,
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
import { TagPicker } from './TagPicker';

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

/** A task offered in the subtree picker */
export interface FilterBuilderTask {
  id: string;
  /** Display slug, e.g. PRJ-12 */
  slug: string;
  title: string;
}

type DateKey = 'createdAfter' | 'createdBefore' | 'modifiedAfter' | 'modifiedBefore';

const DATE_INPUTS: Array<{ key: DateKey; label: string; inclusiveEnd: boolean }> = [
  { key: 'createdAfter', label: 'Created from', inclusiveEnd: false },
  { key: 'createdBefore', label: 'Created to', inclusiveEnd: true },
  { key: 'modifiedAfter', label: 'Modified from', inclusiveEnd: false },
  { key: 'modifiedBefore', label: 'Modified to', inclusiveEnd: true },
];

type RelativeDayKey = 'createdWithinDays' | 'modifiedWithinDays';

const RELATIVE_DAY_INPUTS: Array<{ key: RelativeDayKey; label: string }> = [
  { key: 'createdWithinDays', label: 'Created within (days)' },
  { key: 'modifiedWithinDays', label: 'Modified within (days)' },
];

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Local YYYY-MM-DD for a timestamp */
function toDateInputValue(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Parse a YYYY-MM-DD input value to the local start of that day (+ days offset) */
function fromDateInputValue(value: string, dayOffset: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dayOffset).getTime();
}

interface FilterBuilderProps {
  /** Current filter (JSON string or undefined) */
  filter: string | undefined;
  /** Callback when filter changes */
  onChange: (filter: string | undefined) => void;
  /** Available project states for state filtering */
  states?: StateConfig[];
  /** Available project types for type filtering */
  types?: TypeConfig[];
  /** Available hashtag names for tag filtering, without the '#' (e.g. ['urgent', 'review']) */
  tags?: string[];
  /** Tasks offered in the "subtree of" picker. Without it, a set subtree shows as a chip. */
  tasks?: FilterBuilderTask[];
}

export function FilterBuilder({
  filter,
  onChange,
  states,
  types,
  tags,
  tasks,
}: FilterBuilderProps) {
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

  // Available tags plus any already in the filter, so those can always be cleared
  const tagOptions = useMemo(
    () => [
      ...new Set([
        ...(tags ?? []),
        ...(filterState.tagIds ?? []),
        ...(filterState.excludeTagIds ?? []),
      ]),
    ],
    [tags, filterState.tagIds, filterState.excludeTagIds]
  );

  // Replace the included / excluded hashtags in the filter
  const handleTagsChange = useCallback(
    (included: string[], excluded: string[]) => {
      const updated: KanbanColumnFilter = { ...filterState };
      if (included.length > 0) {
        updated.tagIds = included;
      } else {
        delete updated.tagIds;
      }
      if (excluded.length > 0) {
        updated.excludeTagIds = excluded;
      } else {
        delete updated.excludeTagIds;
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

  // Set or clear the subtree root
  const handleSetSubtree = useCallback(
    (taskId: string | null) => {
      const updated: KanbanColumnFilter = { ...filterState };
      if (taskId) {
        updated.subtreeTaskId = taskId;
      } else {
        delete updated.subtreeTaskId;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Set or clear a date bound. "to" fields are inclusive of the chosen day.
  const handleDateChange = useCallback(
    (key: DateKey, value: string, inclusiveEnd: boolean) => {
      const updated: KanbanColumnFilter = { ...filterState };
      const ms = value ? fromDateInputValue(value, inclusiveEnd ? 1 : 0) : null;
      if (ms === null) {
        delete updated[key];
      } else {
        updated[key] = ms;
      }
      updateFilter(updated);
    },
    [filterState, updateFilter]
  );

  // Set or clear a rolling-window relative-date criterion. Empty clears the key;
  // a non-negative integer sets it; anything else is ignored (input stays uncommitted).
  const handleRelativeDaysChange = useCallback(
    (key: RelativeDayKey, value: string) => {
      const updated: KanbanColumnFilter = { ...filterState };
      if (value === '') {
        delete updated[key];
        updateFilter(updated);
        return;
      }
      const n = Number(value);
      if (!Number.isInteger(n) || n < 0) {
        return;
      }
      updated[key] = n;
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
      {tagOptions.length > 0 && (
        <FormControl component="fieldset" variant="standard">
          <FormLabel component="legend">
            <Typography variant="caption">Tags</Typography>
          </FormLabel>
          <TagPicker
            tags={tagOptions}
            included={filterState.tagIds ?? []}
            excluded={filterState.excludeTagIds ?? []}
            onChange={handleTagsChange}
          />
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
        <RadioGroup
          row
          value={filterState.isTerminal === undefined ? 'any' : String(filterState.isTerminal)}
          onChange={(e) => {
            handleToggleTerminal(e.target.value === 'any' ? null : e.target.value === 'true');
          }}
        >
          <FormControlLabel
            value="any"
            control={<Radio size="small" />}
            label={<Typography variant="body2">Any</Typography>}
          />
          <FormControlLabel
            value="true"
            control={<Radio size="small" />}
            label={<Typography variant="body2">Completed only</Typography>}
          />
          <FormControlLabel
            value="false"
            control={<Radio size="small" />}
            label={<Typography variant="body2">In progress only</Typography>}
          />
        </RadioGroup>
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

      {/* Subtree Filter */}
      {tasks ? (
        <Autocomplete
          size="small"
          options={tasks}
          value={tasks.find((t) => t.id === filterState.subtreeTaskId) ?? null}
          getOptionLabel={(t) => `${t.slug} ${t.title}`}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_e, value) => handleSetSubtree(value?.id ?? null)}
          renderInput={(params) => <TextField {...params} label="Subtree of (includes the task)" />}
        />
      ) : (
        filterState.subtreeTaskId && (
          <Chip
            size="small"
            label={`Subtree of ${filterState.subtreeTaskId}`}
            onDelete={() => handleSetSubtree(null)}
            onClick={() => handleSetSubtree(null)}
            aria-label="Remove subtree filter"
          />
        )
      )}

      {/* Date Filters */}
      <FormControl component="fieldset" variant="standard">
        <FormLabel component="legend">
          <Typography variant="caption">Dates</Typography>
        </FormLabel>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, pt: 1 }}>
          {DATE_INPUTS.map(({ key, label, inclusiveEnd }) => {
            const stored = filterState[key];
            return (
              <TextField
                key={key}
                type="date"
                size="small"
                label={label}
                value={
                  stored === undefined ? '' : toDateInputValue(inclusiveEnd ? stored - 1 : stored)
                }
                onChange={(e) => handleDateChange(key, e.target.value, inclusiveEnd)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            );
          })}
          {RELATIVE_DAY_INPUTS.map(({ key, label }) => (
            <TextField
              key={key}
              type="number"
              size="small"
              label={label}
              value={filterState[key] ?? ''}
              onChange={(e) => handleRelativeDaysChange(key, e.target.value)}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: 1 } }}
            />
          ))}
        </Box>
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
