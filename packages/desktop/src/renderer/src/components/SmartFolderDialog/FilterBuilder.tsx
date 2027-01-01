/**
 * FilterBuilder Component
 *
 * UI for configuring smart folder filter settings.
 * Sections: item types, text search, combine mode, date filters,
 * folder scope, tags, and task-specific filters.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Checkbox,
  Collapse,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
  InputAdornment,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  type SelectChangeEvent,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import type { FilterConfig, TaskFilterConfig } from '@notecove/shared';
import type { StateConfig, TypeConfig } from '@notecove/shared';
import { TagChips, type TagChipData } from '../TagPanel/TagChips';
import { FolderCheckboxTree, type FolderData } from './FolderCheckboxTree';

interface FilterBuilderProps {
  value: FilterConfig;
  onChange: (config: FilterConfig) => void;
  sdId: string;
  /** When true, hides the built-in text search field (caller provides its own) */
  hideTextSearch?: boolean;
}

interface ProjectOption {
  id: string;
  name: string;
}

export const FilterBuilder: React.FC<FilterBuilderProps> = ({
  value,
  onChange,
  sdId,
  hideTextSearch,
}) => {
  const [folders, setFolders] = useState<FolderData[]>([]);
  const [tags, setTags] = useState<TagChipData[]>([]);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  // Map from projectId → its states
  const [projectStates, setProjectStates] = useState<Record<string, StateConfig[]>>({});
  // Map from projectId → its types
  const [projectTypes, setProjectTypes] = useState<Record<string, TypeConfig[]>>({});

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
  const [tagsExpanded, setTagsExpanded] = useState(false);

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

  // Load projects for project filter section
  useEffect(() => {
    const loadProjects = async () => {
      try {
        const list = await window.electronAPI.project.list();
        setProjects(
          (list as ProjectOption[])
            .filter(
              (p: ProjectOption & { deleted?: boolean }) => !(p as { deleted?: boolean }).deleted
            )
            .map((p: ProjectOption) => ({ id: p.id, name: p.name }))
        );
      } catch {
        // Silently fail
      }
    };
    void loadProjects();
  }, []);

  // Derive selected project IDs from statesByProject (new) or projectIds (legacy)
  const currentProjectIds = useMemo<string[]>(() => {
    if (value.task?.statesByProject) return Object.keys(value.task.statesByProject);
    return value.task?.projectIds ?? [];
  }, [value.task?.statesByProject, value.task?.projectIds]);

  // Load states and types for currently-selected projects
  useEffect(() => {
    const ids = currentProjectIds;
    if (ids.length === 0) return;

    const loadForProject = async (projectId: string) => {
      if (projectStates[projectId] !== undefined) return; // already loaded
      try {
        const states: StateConfig[] = await window.electronAPI.project.getStates(projectId);
        setProjectStates((prev) => ({ ...prev, [projectId]: states }));
      } catch {
        // Silently fail
      }
      try {
        const types: TypeConfig[] = await window.electronAPI.project.getTypes(projectId);
        setProjectTypes((prev) => ({ ...prev, [projectId]: types }));
      } catch {
        // Silently fail
      }
    };

    for (const id of ids) {
      void loadForProject(id);
    }
  }, [currentProjectIds]); // eslint-disable-line react-hooks/exhaustive-deps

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
  const timestampToDateStr = (ts: number | null | undefined): string => {
    if (ts == null) return '';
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

  // --- Project filter helpers ---

  // Current per-project state/type selections
  const currentStatesByProject = taskConfig.statesByProject ?? {};
  const currentTypesByProject = taskConfig.typesByProject ?? {};

  const handleProjectToggle = (projectId: string) => {
    const isSelected = currentProjectIds.includes(projectId);
    const newStatesByProject = { ...currentStatesByProject };
    const newTypesByProject = { ...currentTypesByProject };

    if (isSelected) {
      delete newStatesByProject[projectId];
      delete newTypesByProject[projectId];
    } else {
      newStatesByProject[projectId] = [];
      // Load states/types if not already loaded
      if (projectStates[projectId] === undefined) {
        void window.electronAPI.project
          .getStates(projectId)
          .then((states: StateConfig[]) => {
            setProjectStates((prev) => ({ ...prev, [projectId]: states }));
          })
          .catch(() => {});
        void window.electronAPI.project
          .getTypes(projectId)
          .then((types: TypeConfig[]) => {
            setProjectTypes((prev) => ({ ...prev, [projectId]: types }));
          })
          .catch(() => {});
      }
    }

    updateTaskFilter({
      statesByProject: Object.keys(newStatesByProject).length > 0 ? newStatesByProject : null,
      typesByProject: Object.keys(newTypesByProject).length > 0 ? newTypesByProject : null,
      // Clear legacy flat fields
      projectIds: null,
      stateIds: null,
      typeIds: null,
    });
  };

  const handleStateToggle = (stateId: string, projectId: string) => {
    const projectStatesSelected = currentStatesByProject[projectId] ?? [];
    const isSelected = projectStatesSelected.includes(stateId);
    const newProjectStates = isSelected
      ? projectStatesSelected.filter((id) => id !== stateId)
      : [...projectStatesSelected, stateId];
    updateTaskFilter({
      statesByProject: { ...currentStatesByProject, [projectId]: newProjectStates },
    });
  };

  const handleTypeToggle = (typeId: string, projectId: string) => {
    const projectTypesSelected = currentTypesByProject[projectId] ?? [];
    const isSelected = projectTypesSelected.includes(typeId);
    const newProjectTypes = isSelected
      ? projectTypesSelected.filter((id) => id !== typeId)
      : [...projectTypesSelected, typeId];
    updateTaskFilter({
      typesByProject: { ...currentTypesByProject, [projectId]: newProjectTypes },
    });
  };

  // Boolean filter helpers: null → 'any', true → 'yes', false → 'no'
  const boolFilterToString = (val: boolean | null): string => {
    if (val === null) return 'any';
    return val ? 'yes' : 'no';
  };

  const stringToBoolFilter = (str: string): boolean | null => {
    if (str === 'yes') return true;
    if (str === 'no') return false;
    return null;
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
    [value, onChange, tagFiltersRecord, tags]
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
      {/* Item Types */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2" component="span">
            Item Types
          </Typography>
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

      {/* Text Search (hidden when caller provides its own) */}
      {!hideTextSearch && (
        <TextField
          label="Text search"
          value={value.textSearch || ''}
          onChange={(e) => handleTextSearchChange(e.target.value)}
          size="small"
          fullWidth
          placeholder="Search in title and content..."
        />
      )}

      {/* Date Filters */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2" component="span">
            Date Filters
          </Typography>
        </FormLabel>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5, mt: 1 }}>
          <TextField
            label="Created after"
            type="date"
            size="small"
            value={timestampToDateStr(value.createdAfter)}
            onChange={(e) => handleDateChange('createdAfter', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Created before"
            type="date"
            size="small"
            value={timestampToDateStr(value.createdBefore)}
            onChange={(e) => handleDateChange('createdBefore', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Modified after"
            type="date"
            size="small"
            value={timestampToDateStr(value.modifiedAfter)}
            onChange={(e) => handleDateChange('modifiedAfter', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Modified before"
            type="date"
            size="small"
            value={timestampToDateStr(value.modifiedBefore)}
            onChange={(e) => handleDateChange('modifiedBefore', e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
        </Box>
      </Box>

      {/* Folder Scope */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2" component="span">
            Folder Scope
          </Typography>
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
        <FormControlLabel
          control={
            <Checkbox
              checked={tagsExpanded}
              onChange={(e) => setTagsExpanded(e.target.checked)}
              size="small"
            />
          }
          label={
            <Typography variant="subtitle2" component="span">
              Filter by tags
            </Typography>
          }
        />
        <Collapse in={tagsExpanded} unmountOnExit>
          <Box
            sx={{
              mt: 1,
              border: 1,
              borderColor: 'divider',
              borderRadius: 1,
              overflow: 'hidden',
            }}
          >
            <TextField
              size="small"
              placeholder="Search tags…"
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              fullWidth
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                    </InputAdornment>
                  ),
                },
              }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  borderRadius: 0,
                  '& fieldset': { border: 'none' },
                  borderBottom: 1,
                  borderColor: 'divider',
                },
              }}
            />
            <Box
              sx={{
                maxHeight: 160,
                overflow: 'auto',
                p: 1,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 0.75,
              }}
            >
              {tags.length === 0 ? (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  No tags available
                </Typography>
              ) : (
                <TagChips
                  tags={
                    tagSearch
                      ? tags.filter((t) => t.name.toLowerCase().includes(tagSearch.toLowerCase()))
                      : tags
                  }
                  tagFilters={tagFiltersRecord}
                  onTagSelect={handleTagSelect}
                />
              )}
            </Box>
          </Box>
        </Collapse>
      </Box>

      {/* Combine Mode */}
      <Box>
        <FormLabel component="legend">
          <Typography variant="subtitle2" component="span">
            Combine Conditions
          </Typography>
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
            <Typography variant="subtitle2" component="span">
              Task Filters
            </Typography>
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
                onChange={(e: SelectChangeEvent<number | ''>) => {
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
                onChange={(e: SelectChangeEvent<number | ''>) => {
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

          {/* Projects */}
          {projects.length > 0 && (
            <Box sx={{ mt: 2 }}>
              <FormLabel component="legend">
                <Typography variant="subtitle2" component="span">
                  Projects
                </Typography>
              </FormLabel>
              <FormGroup sx={{ mt: 0.5 }}>
                {projects.map((project) => (
                  <FormControlLabel
                    key={project.id}
                    control={
                      <Checkbox
                        checked={currentProjectIds.includes(project.id)}
                        onChange={() => handleProjectToggle(project.id)}
                      />
                    }
                    label={project.name}
                  />
                ))}
              </FormGroup>
            </Box>
          )}

          {/* States — grouped by project, only shown when projects are selected and have states */}
          {currentProjectIds.some((id) => (projectStates[id] ?? []).length > 0) && (
            <Box sx={{ mt: 2 }}>
              <FormLabel component="legend">
                <Typography variant="subtitle2" component="span">
                  States
                </Typography>
              </FormLabel>
              {currentProjectIds.map((projectId) => {
                const states = projectStates[projectId] ?? [];
                if (states.length === 0) return null;
                const projectName = projects.find((p) => p.id === projectId)?.name ?? projectId;
                const selectedForProject = currentStatesByProject[projectId] ?? [];
                return (
                  <Box key={projectId} sx={{ mt: 1 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {projectName}
                    </Typography>
                    <FormGroup sx={{ mt: 0.25 }}>
                      {states.map((state) => (
                        <FormControlLabel
                          key={`${projectId}:${state.id}`}
                          control={
                            <Checkbox
                              checked={selectedForProject.includes(state.id)}
                              onChange={() => handleStateToggle(state.id, projectId)}
                            />
                          }
                          label={state.name}
                        />
                      ))}
                    </FormGroup>
                  </Box>
                );
              })}
            </Box>
          )}

          {/* Types — grouped by project, only shown when projects are selected and have types */}
          {currentProjectIds.some((id) => (projectTypes[id] ?? []).length > 0) && (
            <Box sx={{ mt: 2 }}>
              <FormLabel component="legend">
                <Typography variant="subtitle2" component="span">
                  Types
                </Typography>
              </FormLabel>
              {currentProjectIds.map((projectId) => {
                const types = projectTypes[projectId] ?? [];
                if (types.length === 0) return null;
                const projectName = projects.find((p) => p.id === projectId)?.name ?? projectId;
                const selectedForProject = currentTypesByProject[projectId] ?? [];
                return (
                  <Box key={projectId} sx={{ mt: 1 }}>
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      {projectName}
                    </Typography>
                    <FormGroup sx={{ mt: 0.25 }}>
                      {types.map((type) => (
                        <FormControlLabel
                          key={`${projectId}:${type.id}`}
                          control={
                            <Checkbox
                              checked={selectedForProject.includes(type.id)}
                              onChange={() => handleTypeToggle(type.id, projectId)}
                            />
                          }
                          label={type.name}
                        />
                      ))}
                    </FormGroup>
                  </Box>
                );
              })}
            </Box>
          )}

          {/* Boolean Filters */}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5, mt: 2 }}>
            {(
              [
                { key: 'hasParent', label: 'Has parent' },
                { key: 'hasChildren', label: 'Has children' },
                { key: 'hasBlockers', label: 'Has blockers' },
                { key: 'hasUncompletedBlockers', label: 'Has uncompleted blockers' },
              ] as const
            ).map(({ key, label }) => (
              <FormControl key={key} size="small">
                <InputLabel id={`${key}-label`}>{label}</InputLabel>
                <Select
                  labelId={`${key}-label`}
                  label={label}
                  value={boolFilterToString(taskConfig[key])}
                  onChange={(e) => updateTaskFilter({ [key]: stringToBoolFilter(e.target.value) })}
                >
                  <MenuItem value="any">Any</MenuItem>
                  <MenuItem value="yes">Yes</MenuItem>
                  <MenuItem value="no">No</MenuItem>
                </Select>
              </FormControl>
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
};
