/**
 * FilterBuilder Component
 *
 * UI for configuring smart folder filter settings.
 * Sections: item types, text search, combine mode, date filters,
 * folder scope, and task-specific filters.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  TextField,
  Typography,
} from '@mui/material';
import type { FilterConfig, TaskFilterConfig } from '@notecove/shared';
import { TagChips, type TagChipData } from '../TagPanel/TagChips';
import { FolderCheckboxTree, type FolderData } from './FolderCheckboxTree';

interface FilterBuilderProps {
  value: FilterConfig;
  onChange: (config: FilterConfig) => void;
  sdId: string;
}

export const FilterBuilder: React.FC<FilterBuilderProps> = ({ value, onChange, sdId }) => {
  const [folders, setFolders] = useState<FolderData[]>([]);
  const [tags, setTags] = useState<TagChipData[]>([]);

  // Load folders for folder scope section
  useEffect(() => {
    const loadFolders = async () => {
      try {
        const list = await window.electronAPI.folder.list(sdId);
        setFolders(
          list
            .filter((f: FolderData & { deleted?: boolean }) => !f.deleted)
            .map((f: FolderData) => ({
              id: f.id,
              name: f.name,
              parentId: f.parentId,
              order: f.order ?? 0,
            }))
        );
      } catch {
        // Silently fail - folder scope will just show empty list
      }
    };
    void loadFolders();
  }, [sdId]);

  const [tagSearch, setTagSearch] = useState('');

  // Load tags for tag filter section
  useEffect(() => {
    const loadTags = async () => {
      try {
        const allTags = await window.electronAPI.tag.getAll();
        setTags(allTags);
      } catch {
        // Silently fail
      }
    };
    void loadTags();
  }, []);

  const handleItemTypeToggle = (type: 'note' | 'task') => {
    const current = value.itemTypes;
    if (current.includes(type)) {
      if (current.length <= 1) return;
      onChange({ ...value, itemTypes: current.filter((t) => t !== type) });
    } else {
      onChange({ ...value, itemTypes: [...current, type] });
    }
  };

  const handleTextSearchChange = (text: string) => {
    onChange({ ...value, textSearch: text || null });
  };

  const handleCombineModeChange = (mode: 'and' | 'or') => {
    onChange({ ...value, combineMode: mode });
  };

  // --- Date helpers ---
  const timestampToDateStr = (ts: number | null): string => {
    if (ts === null) return '';
    return new Date(ts).toISOString().split('T')[0] ?? '';
  };

  const dateStrToTimestamp = (str: string): number | null => {
    if (!str) return null;
    return new Date(str).getTime();
  };

  const handleDateChange = (field: keyof FilterConfig, dateStr: string) => {
    onChange({ ...value, [field]: dateStrToTimestamp(dateStr) });
  };

  // --- Folder scope helpers ---
  const folderScopeMode = value.folderIds === null ? 'all' : 'specific';

  const handleFolderScopeModeChange = (mode: string) => {
    if (mode === 'all') {
      onChange({ ...value, folderIds: null });
    } else {
      onChange({ ...value, folderIds: [] });
    }
  };

  const handleFolderIdsChange = (ids: string[]) => {
    onChange({ ...value, folderIds: ids.length > 0 ? ids : [] });
  };

  // --- Task filter helpers ---
  const showTaskFilters = value.itemTypes.includes('task');
  const taskConfig: TaskFilterConfig = value.task ?? {
    projectIds: null,
    stateIds: null,
    isTerminal: null,
    typeIds: null,
    minPriority: null,
    maxPriority: null,
    hasParent: null,
    hasChildren: null,
    hasBlockers: null,
    hasUncompletedBlockers: null,
  };

  const updateTaskFilter = (updates: Partial<TaskFilterConfig>) => {
    onChange({ ...value, task: { ...taskConfig, ...updates } });
  };

  const getTerminalStateValue = (): string => {
    if (taskConfig.isTerminal === null) return 'all';
    return taskConfig.isTerminal ? 'completed' : 'active';
  };

  const handleTerminalStateChange = (val: string) => {
    if (val === 'all') {
      updateTaskFilter({ isTerminal: null });
    } else {
      updateTaskFilter({ isTerminal: val === 'completed' });
    }
  };

  // --- Tag filter helpers ---
  // Convert FilterConfig.tagFilter → Record<string, 'include' | 'exclude'> for TagChips.
  // Prefer name-based resolution (cross-profile compatible): when includeTagNames is set,
  // look up local tag IDs by name so chips render correctly even on a different profile.
  const tagFiltersRecord = useMemo(() => {
    const record: Record<string, 'include' | 'exclude'> = {};
    if (value.tagFilter) {
      const includeNames = value.tagFilter.includeTagNames?.filter(Boolean) ?? [];
      const excludeNames = value.tagFilter.excludeTagNames?.filter(Boolean) ?? [];

      if (includeNames.length > 0) {
        for (const name of includeNames) {
          const tag = tags.find((t) => t.name === name);
          if (tag) record[tag.id] = 'include';
        }
      } else {
        for (const id of value.tagFilter.includeTagIds ?? []) {
          record[id] = 'include';
        }
      }

      if (excludeNames.length > 0) {
        for (const name of excludeNames) {
          const tag = tags.find((t) => t.name === name);
          if (tag) record[tag.id] = 'exclude';
        }
      } else {
        for (const id of value.tagFilter.excludeTagIds ?? []) {
          record[id] = 'exclude';
        }
      }
    }
    return record;
  }, [value.tagFilter, tags]);

  // Tri-state cycle: neutral → include → exclude → neutral
  const handleTagSelect = useCallback(
    (tagId: string) => {
      const current = tagFiltersRecord[tagId];
      const next: Record<string, 'include' | 'exclude'> = { ...tagFiltersRecord };

      if (!current) {
        next[tagId] = 'include';
      } else if (current === 'include') {
        delete next[tagId];
        next[tagId] = 'exclude';
      } else {
        delete next[tagId];
      }

      // Convert back to FilterConfig format — store both IDs (local) and names (cross-profile)
      const includeIds = Object.entries(next)
        .filter(([, v]) => v === 'include')
        .map(([k]) => k);
      const excludeIds = Object.entries(next)
        .filter(([, v]) => v === 'exclude')
        .map(([k]) => k);

      const resolveNames = (ids: string[]): string[] | null => {
        const names = ids
          .map((id) => tags.find((t) => t.id === id)?.name)
          .filter(Boolean) as string[];
        return names.length > 0 ? names : null;
      };

      const tagFilter =
        includeIds.length === 0 && excludeIds.length === 0
          ? null
          : {
              includeTagIds: includeIds.length > 0 ? includeIds : null,
              excludeTagIds: excludeIds.length > 0 ? excludeIds : null,
              includeTagNames: includeIds.length > 0 ? resolveNames(includeIds) : null,
              excludeTagNames: excludeIds.length > 0 ? resolveNames(excludeIds) : null,
            };

      onChange({ ...value, tagFilter });
    },
    [value, onChange, tagFiltersRecord]
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Item Types */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Item Types</Typography>
        </FormLabel>
        <FormGroup row>
          <FormControlLabel
            control={
              <Checkbox
                checked={value.itemTypes.includes('note')}
                onChange={() => handleItemTypeToggle('note')}
              />
            }
            label="Notes"
          />
          <FormControlLabel
            control={
              <Checkbox
                checked={value.itemTypes.includes('task')}
                onChange={() => handleItemTypeToggle('task')}
              />
            }
            label="Tasks"
          />
        </FormGroup>
      </Box>

      {/* Text Search */}
      <TextField
        label="Text search"
        value={value.textSearch || ''}
        onChange={(e) => handleTextSearchChange(e.target.value)}
        size="small"
        fullWidth
        placeholder="Search in title and content..."
      />

      {/* Date Filters */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Date Filters</Typography>
        </FormLabel>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5, mt: 1 }}>
          <TextField
            label="Created after"
            type="date"
            size="small"
            value={timestampToDateStr(value.createdAfter)}
            onChange={(e) => handleDateChange('createdAfter', e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Created before"
            type="date"
            size="small"
            value={timestampToDateStr(value.createdBefore)}
            onChange={(e) => handleDateChange('createdBefore', e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Modified after"
            type="date"
            size="small"
            value={timestampToDateStr(value.modifiedAfter)}
            onChange={(e) => handleDateChange('modifiedAfter', e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            label="Modified before"
            type="date"
            size="small"
            value={timestampToDateStr(value.modifiedBefore)}
            onChange={(e) => handleDateChange('modifiedBefore', e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </Box>
      </Box>

      {/* Folder Scope */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Folder Scope</Typography>
        </FormLabel>
        <RadioGroup
          value={folderScopeMode}
          onChange={(e) => handleFolderScopeModeChange(e.target.value)}
        >
          <FormControlLabel value="all" control={<Radio />} label="All folders" />
          <FormControlLabel value="specific" control={<Radio />} label="Specific folders" />
        </RadioGroup>
        {folderScopeMode === 'specific' && folders.length > 0 && (
          <Box sx={{ mt: 1 }}>
            <FolderCheckboxTree
              folders={folders}
              selectedIds={value.folderIds ?? []}
              onChange={handleFolderIdsChange}
            />
          </Box>
        )}
        <FormControlLabel
          control={
            <Checkbox
              checked={value.includeSubfolders}
              onChange={(e) => onChange({ ...value, includeSubfolders: e.target.checked })}
            />
          }
          label="Include subfolders"
          sx={{ mt: 0.5 }}
        />
      </Box>

      {/* Tags */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Tags</Typography>
        </FormLabel>
        {tags.length > 5 && (
          <TextField
            size="small"
            placeholder="Search tags…"
            value={tagSearch}
            onChange={(e) => setTagSearch(e.target.value)}
            sx={{ mt: 1, mb: 1, width: '100%' }}
          />
        )}
        {tags.length > 0 ? (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
            <TagChips
              tags={
                tagSearch
                  ? tags.filter((t) => t.name.toLowerCase().includes(tagSearch.toLowerCase()))
                  : tags
              }
              tagFilters={tagFiltersRecord}
              onTagSelect={handleTagSelect}
            />
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            No tags available
          </Typography>
        )}
      </Box>

      {/* Combine Mode */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2">Combine Conditions</Typography>
        </FormLabel>
        <RadioGroup
          value={value.combineMode}
          onChange={(e) => handleCombineModeChange(e.target.value as 'and' | 'or')}
        >
          <FormControlLabel value="and" control={<Radio />} label="All conditions (AND)" />
          <FormControlLabel value="or" control={<Radio />} label="Any condition (OR)" />
        </RadioGroup>
      </Box>

      {/* Task Filters - only visible when Tasks is selected */}
      {showTaskFilters && (
        <Box>
          <FormLabel component="legend">
            <Typography variant="subtitle2">Task Filters</Typography>
          </FormLabel>

          {/* Terminal State */}
          <Box sx={{ mt: 1 }}>
            <RadioGroup
              value={getTerminalStateValue()}
              onChange={(e) => handleTerminalStateChange(e.target.value)}
            >
              <FormControlLabel value="all" control={<Radio />} label="All tasks" />
              <FormControlLabel value="active" control={<Radio />} label="Active only" />
              <FormControlLabel value="completed" control={<Radio />} label="Completed only" />
            </RadioGroup>
          </Box>

          {/* Priority Range */}
          <Box sx={{ display: 'flex', gap: 2, mt: 1.5 }}>
            <FormControl size="small" sx={{ flex: 1 }}>
              <InputLabel id="min-priority-label">Min priority</InputLabel>
              <Select
                labelId="min-priority-label"
                label="Min priority"
                value={taskConfig.minPriority ?? ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? null : Number(e.target.value);
                  updateTaskFilter({ minPriority: val });
                }}
              >
                <MenuItem value="">Any</MenuItem>
                <MenuItem value={1}>Highest</MenuItem>
                <MenuItem value={2}>High</MenuItem>
                <MenuItem value={3}>Medium</MenuItem>
                <MenuItem value={4}>Low</MenuItem>
                <MenuItem value={5}>Lowest</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ flex: 1 }}>
              <InputLabel id="max-priority-label">Max priority</InputLabel>
              <Select
                labelId="max-priority-label"
                label="Max priority"
                value={taskConfig.maxPriority ?? ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? null : Number(e.target.value);
                  updateTaskFilter({ maxPriority: val });
                }}
              >
                <MenuItem value="">Any</MenuItem>
                <MenuItem value={1}>Highest</MenuItem>
                <MenuItem value={2}>High</MenuItem>
                <MenuItem value={3}>Medium</MenuItem>
                <MenuItem value={4}>Low</MenuItem>
                <MenuItem value={5}>Lowest</MenuItem>
              </Select>
            </FormControl>
          </Box>
        </Box>
      )}
    </Box>
  );
};
