/**
 * TaskPickerDialog Component
 *
 * A dialog for selecting a task from a project.
 * Used when adding blockers, discovered-from links, or parent tasks.
 */

import { useState, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  TextField,
  List,
  ListItem,
  ListItemButton,
  Box,
  Typography,
  CircularProgress,
  InputAdornment,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { EmojiText } from '../EmojiText/EmojiText';
import { useSearchTasks, useProjectTasks } from '../../hooks/useTasks';
import type { TaskCache } from '../../types/electron';

interface TaskPickerDialogProps {
  /** Whether the dialog is open */
  open: boolean;
  /** The project to search within */
  projectId: string;
  /** Task IDs to exclude from results */
  excludeTaskIds?: string[];
  /** Dialog title */
  title?: string;
  /** Callback when a task is selected */
  onSelect: (taskId: string) => void;
  /** Callback when the dialog is closed */
  onClose: () => void;
}

export function TaskPickerDialog({
  open,
  projectId,
  excludeTaskIds = [],
  title = 'Select Task',
  onSelect,
  onClose,
}: TaskPickerDialogProps) {
  const [search, setSearch] = useState('');

  // Use search when query is long enough, otherwise show project tasks
  const shouldSearch = search.trim().length >= 2;
  const { tasks: searchResults, loading: searchLoading } = useSearchTasks(search, { projectId });
  const { tasks: projectTasks, loading: projectLoading } = useProjectTasks(
    shouldSearch ? null : projectId
  );

  const tasks = shouldSearch ? searchResults : projectTasks;
  const loading = shouldSearch ? searchLoading : projectLoading;

  // Filter out excluded tasks
  const filteredTasks = useMemo(() => {
    const excludeSet = new Set(excludeTaskIds);
    return tasks.filter((t) => t && t.id && !excludeSet.has(t.id));
  }, [tasks, excludeTaskIds]);

  const handleSelect = (task: TaskCache) => {
    onSelect(task.id);
    onClose();
    setSearch('');
  };

  const handleClose = () => {
    onClose();
    setSearch('');
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <TextField
          fullWidth
          placeholder="Search tasks..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
          autoFocus
          size="small"
          sx={{ mb: 2, mt: 1 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="action" />
                </InputAdornment>
              ),
            },
          }}
        />

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress size={32} />
          </Box>
        ) : filteredTasks.length === 0 ? (
          <Typography
            align="center"
            sx={{
              color: 'text.secondary',
              py: 4,
            }}
          >
            {search.trim().length > 0 ? 'No matching tasks found' : 'No tasks available'}
          </Typography>
        ) : (
          <List sx={{ maxHeight: 400, overflow: 'auto' }}>
            {filteredTasks.map((task) => (
              <TaskPickerItem
                key={task.id}
                task={task}
                onClick={() => {
                  handleSelect(task);
                }}
              />
            ))}
          </List>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Individual task item in the picker
 */
function TaskPickerItem({ task, onClick }: { task: TaskCache; onClick: () => void }) {
  const slug = task.slug;

  return (
    // A <ul> may only directly contain <li> elements (axe "list" rule,
    // WCAG 1.3.1) — ListItemButton alone renders a <div>, so it's
    // wrapped in a disablePadding ListItem (li) here.
    <ListItem disablePadding>
      <ListItemButton
        onClick={onClick}
        sx={{
          borderRadius: 1,
          mb: 0.5,
          '&:last-child': { mb: 0 },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, width: '100%' }}>
          {/* State indicator */}
          <Box
            sx={{
              width: 10,
              height: 10,
              borderRadius: '50%',
              bgcolor: task.stateColor,
              flexShrink: 0,
            }}
          />

          {/* Task info */}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography
              variant="body2"
              sx={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                textDecoration: task.isTerminal ? 'line-through' : 'none',
                color: task.isTerminal ? 'text.disabled' : 'text.primary',
              }}
            >
              <EmojiText text={task.title || 'Untitled Task'} />
            </Typography>
            <Typography
              variant="caption"
              sx={{
                color: 'text.secondary',
                fontFamily: 'monospace',
              }}
            >
              {slug.short} {task.stateName && `- ${task.stateName}`}
            </Typography>
          </Box>
        </Box>
      </ListItemButton>
    </ListItem>
  );
}
