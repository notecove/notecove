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
  type SelectChangeEvent,
} from '@mui/material';
import {
  Add as AddIcon,
  AddTask as AddTaskIcon,
  Clear as ClearIcon,
  Description as NoteIcon,
  CheckBox as TaskIcon,
} from '@mui/icons-material';
import type { ViewFilter, DateFilter } from './NotesListPanelUtils';

// ============================================================================
// Types
// ============================================================================

export interface NotesListPanelHeaderProps {
  // Counts
  filteredNotesCount: number;
  filteredTasksCount: number;
  // State
  isSpecialFolder: boolean;
  viewFilter: ViewFilter;
  dateFilter: DateFilter;
  searchQuery: string;
  creating: boolean;
  // Refs
  searchInputRef: RefObject<HTMLInputElement>;
  // Callbacks
  onViewFilterChange: (value: ViewFilter) => void;
  onDateFilterChange: (value: DateFilter) => void;
  onSearchChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onClearSearch: () => void;
  onCreateNote: () => void;
  onCreateTask: () => void;
}

// ============================================================================
// Component
// ============================================================================

export const NotesListPanelHeader: React.FC<NotesListPanelHeaderProps> = ({
  filteredNotesCount,
  filteredTasksCount,
  isSpecialFolder,
  viewFilter,
  dateFilter,
  searchQuery,
  creating,
  searchInputRef,
  onViewFilterChange,
  onDateFilterChange,
  onSearchChange,
  onClearSearch,
  onCreateNote,
  onCreateTask,
}) => {
  // Compute title based on view filter and folder type
  const getTitle = (): string => {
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
      </Box>

      {/* View Filter Toggle - only show for regular folders */}
      {!isSpecialFolder && (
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

      {/* Date Filter Dropdown */}
      <FormControl size="small" fullWidth sx={{ mb: 1.5 }}>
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
        >
          <MenuItem value="any">Any time</MenuItem>
          <MenuItem value="today">Today</MenuItem>
          <MenuItem value="week">Last 7 days</MenuItem>
          <MenuItem value="month">Last 30 days</MenuItem>
          <MenuItem value="quarter">Last 90 days</MenuItem>
        </Select>
      </FormControl>

      {/* Search Box */}
      <TextField
        fullWidth
        size="small"
        placeholder="Search notes..."
        value={searchQuery}
        onChange={onSearchChange}
        inputRef={searchInputRef}
        InputProps={{
          endAdornment: searchQuery && (
            <InputAdornment position="end">
              <IconButton size="small" onClick={onClearSearch} edge="end" aria-label="clear search">
                <ClearIcon fontSize="small" />
              </IconButton>
            </InputAdornment>
          ),
        }}
      />
    </Box>
  );
};
