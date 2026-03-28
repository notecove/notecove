/**
 * Task Suggestion List Component
 *
 * Renders a dropdown list of task suggestions when the user types `[[T:` in the editor.
 * Shows task slug, state (with color), and title for each suggestion.
 *
 * Uses TipTap's suggestion API for autocomplete functionality.
 */

import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import {
  Paper,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Box,
  Typography,
} from '@mui/material';

/**
 * Task suggestion item data structure
 */
export interface TaskSuggestionItem {
  id: string;
  slug: string;
  title: string;
  stateName: string;
  stateColor: string;
}

export interface TaskSuggestionListProps {
  items: TaskSuggestionItem[];
  command: (item: TaskSuggestionItem) => void;
}

export interface TaskSuggestionListRef {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

/**
 * Render task item content with slug, state badge, and title
 */
function TaskItemContent({ item }: { item: TaskSuggestionItem }): React.ReactElement {
  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
      {/* Slug */}
      <Typography
        component="span"
        sx={{
          fontSize: '0.75rem',
          fontWeight: 600,
          fontFamily: 'monospace',
          color: 'text.secondary',
          flexShrink: 0,
        }}
      >
        {item.slug}
      </Typography>

      {/* State badge */}
      <Typography
        component="span"
        sx={{
          fontSize: '0.65rem',
          fontWeight: 600,
          color: item.stateColor,
          backgroundColor: `${item.stateColor}20`,
          px: 0.75,
          py: 0.25,
          borderRadius: 1,
          flexShrink: 0,
        }}
      >
        {item.stateName}
      </Typography>

      {/* Title */}
      <Typography
        component="span"
        sx={{
          fontWeight: 500,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          flexGrow: 1,
        }}
      >
        {item.title}
      </Typography>
    </Box>
  );
}

export const TaskSuggestionList = forwardRef<TaskSuggestionListRef, TaskSuggestionListProps>(
  (props, ref) => {
    const [selectedIndex, setSelectedIndex] = useState(0);

    // Reset selected index when items change
    useEffect(() => {
      setSelectedIndex(0);
    }, [props.items]);

    // Keyboard navigation
    const selectItem = (index: number): void => {
      const item = props.items[index];
      if (item) {
        props.command(item);
      }
    };

    const upHandler = (): void => {
      setSelectedIndex((prev) => (prev + props.items.length - 1) % props.items.length);
    };

    const downHandler = (): void => {
      setSelectedIndex((prev) => (prev + 1) % props.items.length);
    };

    const enterHandler = (): void => {
      selectItem(selectedIndex);
    };

    useImperativeHandle(ref, () => ({
      onKeyDown: ({ event }): boolean => {
        // If there are no items, don't handle any keys (let default behavior work)
        if (props.items.length === 0) {
          return false;
        }

        if (event.key === 'ArrowUp') {
          upHandler();
          return true;
        }

        if (event.key === 'ArrowDown') {
          downHandler();
          return true;
        }

        if (event.key === 'Enter') {
          enterHandler();
          return true;
        }

        return false;
      },
    }));

    // Show message if no items
    if (props.items.length === 0) {
      return (
        <Paper
          elevation={3}
          sx={{
            padding: 2,
            minWidth: '200px',
          }}
        >
          No tasks found
        </Paper>
      );
    }

    return (
      <Paper
        elevation={3}
        role="listbox"
        aria-label="Task suggestions"
        sx={{
          maxHeight: '300px',
          overflow: 'auto',
          minWidth: '350px',
        }}
      >
        <List dense disablePadding>
          {props.items.map((item, index) => (
            <ListItem
              key={item.id}
              disablePadding
              role="option"
              aria-selected={index === selectedIndex}
            >
              <ListItemButton
                selected={index === selectedIndex}
                onClick={() => {
                  selectItem(index);
                }}
                sx={{
                  py: 0.5,
                  px: 2,
                }}
              >
                <ListItemText primary={<TaskItemContent item={item} />} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      </Paper>
    );
  }
);

TaskSuggestionList.displayName = 'TaskSuggestionList';
