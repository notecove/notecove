/**
 * Project Window Header Component
 *
 * Header bar for project windows with project name, view toggle, search, filter, create task.
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Tooltip,
  Button,
  TextField,
  InputAdornment,
  Chip,
} from '@mui/material';
import {
  ViewKanban as KanbanIcon,
  ViewList as ListIcon,
  Add as AddIcon,
  Clear as ClearIcon,
  Tune as FilterIcon,
} from '@mui/icons-material';
import type { KanbanColumnFilter } from '@notecove/shared';
import { isFilterEmpty } from '@notecove/shared';
import { useProject, useProjectStates, useProjectTypes } from '../../hooks/useTasks';
import { useResolvedAdhocFilter, type ProjectAdhocFilter } from '../../hooks/useProjectAdhocFilter';
import { AdhocFilterPopover } from './AdhocFilterPopover';
import { CreateTaskDialog } from '../CreateTaskDialog';

interface ProjectWindowHeaderProps {
  /** Project ID */
  projectId: string;
  /** Current view mode */
  viewMode: 'kanban' | 'list';
  /** Callback when view mode toggle is clicked */
  onViewModeToggle: () => void;
  /** Callback when a task is created (to select it) */
  onTaskCreated?: (taskId: string) => void;
  /** Current search query */
  searchQuery?: string;
  /** Callback when search query changes */
  onSearchChange?: (query: string) => void;
  /** Callback when search is cleared */
  onClearSearch?: () => void;
  /** Structured ad hoc filter chosen in the filter popover (session-only) */
  adhocFilter?: KanbanColumnFilter;
  /** Callback when the popover filter changes */
  onAdhocFilterChange?: (filter: KanbanColumnFilter) => void;
  /** Ref to the search input (used to focus it with Cmd+Shift+F) */
  searchInputRef?: React.Ref<HTMLInputElement>;
  /** Filter state computed once by the project window; when omitted the component computes its own */
  adhoc?: ProjectAdhocFilter;
}

const NO_FILTER: KanbanColumnFilter = {};

export const ProjectWindowHeader: React.FC<ProjectWindowHeaderProps> = ({
  projectId,
  viewMode,
  onViewModeToggle,
  onTaskCreated,
  searchQuery = '',
  onSearchChange,
  onClearSearch,
  adhocFilter = NO_FILTER,
  onAdhocFilterChange,
  searchInputRef,
  adhoc: adhocProp,
}) => {
  const { project, loading } = useProject(projectId);
  const { states } = useProjectStates(projectId);
  const { types } = useProjectTypes(projectId);
  const adhoc = useResolvedAdhocFilter(adhocProp, projectId, searchQuery, adhocFilter);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const filterActive = !isFilterEmpty(adhocFilter);
  const subtreeTask = adhocFilter.subtreeTaskId
    ? adhoc.pickerTasks.find((t) => t.id === adhocFilter.subtreeTaskId)
    : undefined;
  const otherCriteria = { ...adhocFilter };
  delete otherCriteria.subtreeTaskId;
  const hasOtherCriteria = !isFilterEmpty(otherCriteria);
  const [projectName, setProjectName] = useState<string>('');
  const [createDialogOpen, setCreateDialogOpen] = useState(false);

  useEffect(() => {
    if (project) {
      setProjectName(project.name);
    }
  }, [project]);

  return (
    <Box sx={{ borderBottom: '1px solid', borderColor: 'divider' }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          px: 2,
          py: 1.5,
          gap: 2,
        }}
      >
        {/* Project Name */}
        <Typography variant="h6" sx={{ flexShrink: 0 }}>
          {loading ? 'Loading...' : projectName || 'Project'}
        </Typography>

        {/* Search Input */}
        <TextField
          size="small"
          placeholder="Search tasks..."
          value={searchQuery}
          onChange={(e) => onSearchChange?.(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && searchQuery) {
              onClearSearch?.();
            }
          }}
          slotProps={{
            htmlInput: {
              'aria-label': 'Search tasks',
            },
            input: {
              endAdornment: searchQuery ? (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    onClick={onClearSearch}
                    edge="end"
                    aria-label="Clear search"
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : null,
            },
          }}
          inputRef={searchInputRef}
          sx={{ flex: 1, maxWidth: 300 }}
        />

        {/* Filter popover button */}
        <Tooltip title="Filter tasks">
          <IconButton
            ref={filterButtonRef}
            size="small"
            color={filterActive ? 'primary' : 'default'}
            aria-label={filterActive ? 'Filter tasks (active)' : 'Filter tasks'}
            aria-haspopup="dialog"
            onClick={() => setFilterAnchor(filterButtonRef.current)}
          >
            <FilterIcon />
          </IconButton>
        </Tooltip>

        {/* Create Task Button */}
        <Button
          variant="contained"
          size="small"
          startIcon={<AddIcon />}
          onClick={() => setCreateDialogOpen(true)}
          disabled={loading || !project}
        >
          New Task
        </Button>

        {/* View Mode Toggle */}
        <Tooltip title={viewMode === 'kanban' ? 'Switch to List view' : 'Switch to Kanban view'}>
          <IconButton onClick={onViewModeToggle} size="small" aria-label="Toggle view mode">
            {viewMode === 'kanban' ? <ListIcon /> : <KanbanIcon />}
          </IconButton>
        </Tooltip>

        <AdhocFilterPopover
          anchorEl={filterAnchor}
          open={filterAnchor !== null}
          onClose={() => setFilterAnchor(null)}
          filter={adhocFilter}
          onChange={(f) => onAdhocFilterChange?.(f)}
          states={states}
          types={types}
          tasks={adhoc.pickerTasks}
        />

        {/* Create Task Dialog */}
        <CreateTaskDialog
          open={createDialogOpen}
          onClose={() => setCreateDialogOpen(false)}
          onCreated={(task) => {
            setCreateDialogOpen(false);
            onTaskCreated?.(task.id);
          }}
          defaultProjectId={projectId}
          activeSdId={project?.sdId}
        />
      </Box>

      {/* Active filter summary + unrecognised operator hint */}
      {(filterActive || adhoc.unresolved.length > 0) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, pb: 1, flexWrap: 'wrap' }}>
          {adhoc.unresolved.length > 0 && (
            <Typography role="status" variant="caption" color="warning.main">
              Not recognised: {adhoc.unresolved.join(', ')}
            </Typography>
          )}
          {adhocFilter.subtreeTaskId && (
            <Chip
              size="small"
              label={`Subtree: ${subtreeTask ? `${subtreeTask.slug} ${subtreeTask.title}` : adhocFilter.subtreeTaskId}`}
            />
          )}
          {hasOtherCriteria && <Chip size="small" label="Filters active" />}
          {filterActive && (
            <Button size="small" onClick={() => onAdhocFilterChange?.({})}>
              Clear filters
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
};
