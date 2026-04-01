/**
 * Folder Suggestion List Component
 *
 * Renders a dropdown list of folder suggestions when the user types `[[F:` in the editor.
 * Shows the full folder path (SD / Parent / Folder) for each suggestion.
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
 * Folder suggestion item data structure
 */
export interface FolderSuggestionItem {
  id: string;
  name: string;
  path: string;
  sdId: string;
  sdName: string;
}

export interface FolderSuggestionListProps {
  items: FolderSuggestionItem[];
  command: (item: FolderSuggestionItem) => void;
}

export interface FolderSuggestionListRef {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

function FolderItemContent({ item }: { item: FolderSuggestionItem }): React.ReactElement {
  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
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
        {item.path}
      </Typography>
    </Box>
  );
}

export const FolderSuggestionList = forwardRef<FolderSuggestionListRef, FolderSuggestionListProps>(
  (props, ref) => {
    const [selectedIndex, setSelectedIndex] = useState(0);

    useEffect(() => {
      setSelectedIndex(0);
    }, [props.items]);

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

    if (props.items.length === 0) {
      return (
        <Paper elevation={3} sx={{ padding: 2, minWidth: '200px' }}>
          No folders found
        </Paper>
      );
    }

    return (
      <Paper
        elevation={3}
        role="listbox"
        aria-label="Folder suggestions"
        sx={{ maxHeight: '300px', overflow: 'auto', minWidth: '350px' }}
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
                sx={{ py: 0.5, px: 2 }}
              >
                <ListItemText primary={<FolderItemContent item={item} />} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      </Paper>
    );
  }
);

FolderSuggestionList.displayName = 'FolderSuggestionList';
