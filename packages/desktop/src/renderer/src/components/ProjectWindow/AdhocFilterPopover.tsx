/**
 * Ad hoc filter popover for the project window.
 *
 * Wraps the board column FilterBuilder so ad hoc filters and custom column filters
 * offer exactly the same criteria (states, types, tags, priority, blockers, depth,
 * subtree, dates).
 */

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { Popover, Box } from '@mui/material';
import {
  parseFilter,
  serializeFilter,
  type KanbanColumnFilter,
  type StateConfig,
  type TypeConfig,
} from '@notecove/shared';
import { FilterBuilder, type FilterBuilderTask } from '../BoardSettings/FilterBuilder';

interface AdhocFilterPopoverProps {
  anchorEl: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  filter: KanbanColumnFilter;
  onChange: (filter: KanbanColumnFilter) => void;
  states: StateConfig[];
  types: TypeConfig[];
  /** Tasks offered in the "subtree of" picker */
  tasks: FilterBuilderTask[];
}

export const AdhocFilterPopover: React.FC<AdhocFilterPopoverProps> = ({
  anchorEl,
  open,
  onClose,
  filter,
  onChange,
  states,
  types,
  tasks,
}) => {
  const [tags, setTags] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async (): Promise<void> => {
      try {
        const all = await window.electronAPI.tag.getAll();
        if (active) setTags(all.map((t) => t.name));
      } catch {
        // Tags are optional in the popover
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [open]);

  const filterJson = useMemo(
    () => (Object.keys(filter).length > 0 ? serializeFilter(filter) : undefined),
    [filter]
  );

  const handleChange = useCallback(
    (json: string | undefined) => {
      onChange(parseFilter(json) ?? {});
    },
    [onChange]
  );

  return (
    <Popover
      open={open}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { role: 'dialog', 'aria-label': 'Task filters' } }}
    >
      <Box sx={{ p: 2, width: 360, maxHeight: '70vh', overflowY: 'auto' }}>
        <FilterBuilder
          filter={filterJson}
          onChange={handleChange}
          states={states}
          types={types}
          tags={tags}
          tasks={tasks}
        />
      </Box>
    </Popover>
  );
};
