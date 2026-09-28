/**
 * NotesListPanel Header Component
 *
 * Contains the toolbar with title, create buttons, filters, and search.
 * Extracted from NotesListPanel.tsx for modularity.
 */

import React, { type RefObject } from 'react';
import {
  Box,
  Typography,
  IconButton,
  TextField,
  InputAdornment,
  ToggleButtonGroup,
  ToggleButton,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Tooltip,
  type SelectChangeEvent,
} from '@mui/material';
import {
  Add as AddIcon,
  AddTask as AddTaskIcon,
  Clear as ClearIcon,
  Description as NoteIcon,
  CheckBox as TaskIcon,
  Tune as AdvancedSearchIcon,
} from '@mui/icons-material';
import type { ViewFilter, DateFilter, SortOption } from './NotesListPanelUtils';
import { SORT_OPTION_LABELS } from './NotesListPanelUtils';

// ============================================================================
// Types
// ============================================================================

interface NotesListPanelHeaderProps {
  // Counts
  filteredNotesCount: number;
  filteredTasksCount: number;
  // State
  isSpecialFolder: boolean;
  /** Whether this is a smart folder view (shows view filter but no create buttons) */
  isSmartFolder?: boolean;
  viewFilter: ViewFilter;
  dateFilter: DateFilter;
  sortOption: SortOption;
  searchQuery: string;
  creating: boolean;
  // Refs
  searchInputRef: RefObject<HTMLInputElement | null>;
  // Callbacks
  onViewFilterChange: (value: ViewFilter) => void;
  onDateFilterChange: (value: DateFilter) => void;
  onSortOptionChange: (value: SortOption) => void;
  onSearchChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onClearSearch: () => void;
  onCreateNote: () => void;
  onCreateTask: () => void;
  onOpenAdvancedSearch?: () => void;
}

// ============================================================================
// Component
// ============================================================================

export const NotesListPanelHeader: React.FC<NotesListPanelHeaderProps> = ({
  filteredNotesCount,
  filteredTasksCount,
  isSpecialFolder,
  isSmartFolder = false,
  viewFilter,
  dateFilter,
  sortOption,
  searchQuery,
  creating,
  searchInputRef,
  onViewFilterChange,
  onDateFilterChange,
  onSortOptionChange,
  onSearchChange,
  onClearSearch,
  onCreateNote,
  onCreateTask,
  onOpenAdvancedSearch,
}) => {
  const showCreateButtons = !isSmartFolder;
  const showViewFilter = !isSpecialFolder || isSmartFolder;
  // Compute title based on view filter and folder type
  const getTitle = (): string => {
    if (isSmartFolder) {
      const total = filteredNotesCount + filteredTasksCount;
      return total === 1 ? '1 item' : `${total} items`;
    }
    if (isSpecialFolder) {
      return `Notes (${filteredNotesCount})`;
    }
    switch (viewFilter) {
      case 'tasks':
        return `Tasks (${filteredTasksCount})`;
      case 'notes':
        return `Notes (${filteredNotesCount})`;
      default:
        return `Items (${filteredNotesCount + filteredTasksCount})`;
    }
  };

  return (
    <Box
      sx={{
        padding: 2,
        borderBottom: 1,
        borderColor: 'divider',
      }}
    >
      {/* Title and Create Buttons */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 1.5,
        }}
      >
        <Typography variant="h6">{getTitle()}</Typography>
        {showCreateButtons && (
          <>
            <IconButton
              size="small"
              onClick={onCreateNote}
              disabled={creating}
              title="Create note"
              aria-label="create note"
              sx={{ marginLeft: 1 }}
            >
              <AddIcon />
            </IconButton>
            {/* New Task button - only for regular folders */}
            {!isSpecialFolder && (
              <IconButton
                size="small"
                onClick={onCreateTask}
                title="Create task"
                aria-label="create task"
                sx={{ marginLeft: 0.5 }}
              >
                <AddTaskIcon />
              </IconButton>
            )}
          </>
        )}
      </Box>

      {/* View Filter Toggle - show for regular folders and smart folders */}
      {showViewFilter && (
        <Box sx={{ mb: 1.5 }}>
          <ToggleButtonGroup
            value={viewFilter}
            exclusive
            onChange={(_e, newValue: ViewFilter | null) => {
              if (newValue) onViewFilterChange(newValue);
            }}
            size="small"
            fullWidth
            aria-label="view filter"
          >
            <ToggleButton value="all" aria-label="show all">
              All
            </ToggleButton>
            <ToggleButton value="notes" aria-label="show notes only">
              <NoteIcon sx={{ fontSize: '1rem', mr: 0.5 }} />
              Notes ({filteredNotesCount})
            </ToggleButton>
            <ToggleButton value="tasks" aria-label="show tasks only">
              <TaskIcon sx={{ fontSize: '1rem', mr: 0.5 }} />
              Tasks ({filteredTasksCount})
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}

      {/* Sort and Date Filter Row */}
      <Box sx={{ display: 'flex', gap: 1, mb: 1.5 }}>
        {/* Sort Dropdown */}
        <FormControl size="small" sx={{ flex: 1 }}>
          <InputLabel id="sort-option-label">Sort</InputLabel>
          <Select
            labelId="sort-option-label"
            id="sort-option"
            value={sortOption}
            label="Sort"
            onChange={(e: SelectChangeEvent) => {
              onSortOptionChange(e.target.value as SortOption);
            }}
            aria-label="sort by"
            data-testid="sort-select"
          >
            {(Object.entries(SORT_OPTION_LABELS) as [SortOption, string][]).map(
              ([value, label]) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              )
            )}
          </Select>
        </FormControl>

        {/* Date Filter Dropdown */}
        <FormControl size="small" sx={{ flex: 1 }}>
          <InputLabel id="date-filter-label">Modified</InputLabel>
          <Select
            labelId="date-filter-label"
            id="date-filter"
            value={dateFilter}
            label="Modified"
            onChange={(e: SelectChangeEvent) => {
              onDateFilterChange(e.target.value as DateFilter);
            }}
            aria-label="filter by date"
            data-testid="date-filter-select"
          >
            <MenuItem value="any">Any time</MenuItem>
            <MenuItem value="today">Today</MenuItem>
            <MenuItem value="week">Last 7 days</MenuItem>
            <MenuItem value="month">Last 30 days</MenuItem>
            <MenuItem value="quarter">Last 90 days</MenuItem>
          </Select>
        </FormControl>
      </Box>

      {/* Search Box */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <TextField
          fullWidth
          size="small"
          placeholder="Search notes..."
          value={searchQuery}
          onChange={onSearchChange}
          inputRef={searchInputRef}
          slotProps={{
            input: {
              endAdornment: searchQuery && (
                <InputAdornment position="end">
                  <IconButton
                    size="small"
                    onClick={onClearSearch}
                    edge="end"
                    aria-label="clear search"
                  >
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
        {onOpenAdvancedSearch && (
          <Tooltip title="Advanced Search (⌘⌥F)">
            <IconButton
              size="small"
              onClick={onOpenAdvancedSearch}
              aria-label="open advanced search"
            >
              <AdvancedSearchIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </Box>
  );
};
