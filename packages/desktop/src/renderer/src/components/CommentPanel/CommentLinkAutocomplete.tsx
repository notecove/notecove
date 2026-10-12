/**
 * CommentLinkAutocomplete component
 *
 * Autocomplete dropdown for [[ link syntax in comment inputs.
 *
 * Two modes based on the active query:
 *   - Note mode  (isTask=false): searches notes via electronAPI.link.searchNotesForAutocomplete
 *   - Task mode  (isTask=true):  searches tasks via electronAPI.task.search
 *
 * The consumer inserts the resolved [[id|title]] or [[T:id|title]] text by
 * calling the appropriate onSelectNote / onSelectTask callback.
 */

import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import React, { useEffect, useState } from 'react';
import {
  Popper,
  Paper,
  List,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Typography,
} from '@mui/material';
import { Notes as NoteIcon, CheckBoxOutlineBlank as TaskIcon } from '@mui/icons-material';
import type { LinkAutocompleteResult } from '../../types/electron/note-types.d';
import type { TaskCache } from '../../types/electron/task-types';

export interface NoteSuggestion {
  id: string;
  title: string;
}

export interface TaskSuggestion {
  id: string;
  title: string;
}

interface CommentLinkAutocompleteProps {
  /** Current search query (text after [[ or [[T:) */
  query: string;
  /** Whether to search tasks (true) or notes (false) */
  isTask: boolean;
  /** Called when user selects a note */
  onSelectNote: (note: NoteSuggestion) => void;
  /** Called when user selects a task */
  onSelectTask: (task: TaskSuggestion) => void;
  /** Called when autocomplete should close */
  onClose: () => void;
  /** Anchor element for Popper positioning */
  anchorEl: HTMLElement | null;
}

const MAX_RESULTS = 8;

export const CommentLinkAutocomplete: React.FC<CommentLinkAutocompleteProps> = ({
  query,
  isTask,
  onSelectNote,
  onSelectTask,
  onClose,
  anchorEl,
}) => {
  const [notes, setNotes] = useState<LinkAutocompleteResult[]>([]);
  const [tasks, setTasks] = useState<TaskCache[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Fetch results whenever query or mode changes
  useEffect(() => {
    setSelectedIndex(0);

    if (isTask) {
      window.electronAPI.task
        .search(query)
        .then((results) => {
          setTasks(results.slice(0, MAX_RESULTS));
        })
        .catch((err) => {
          console.error('[CommentLinkAutocomplete] Task search failed:', err);
          setTasks([]);
        });
    } else {
      window.electronAPI.link
        .searchNotesForAutocomplete(query)
        .then((results) => {
          setNotes(results.slice(0, MAX_RESULTS));
        })
        .catch((err) => {
          console.error('[CommentLinkAutocomplete] Note search failed:', err);
          setNotes([]);
        });
    }
  }, [query, isTask]);

  const items = isTask ? tasks : notes;

  // Keyboard navigation
  useEffect(() => {
    if (!anchorEl || items.length === 0) return;

    const handler = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.min(i + 1, items.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        const item = items[selectedIndex];
        if (!item) return;
        if (isTask) {
          onSelectTask({ id: (item as TaskCache).id, title: (item as TaskCache).title });
        } else {
          onSelectNote({
            id: (item as LinkAutocompleteResult).id,
            title: (item as LinkAutocompleteResult).title,
          });
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('keydown', handler, true);
    return () => {
      document.removeEventListener('keydown', handler, true);
    };
  }, [items, selectedIndex, isTask, onSelectNote, onSelectTask, onClose, anchorEl]);

  if (!anchorEl || items.length === 0) return null;

  return (
    <Popper
      open
      anchorEl={anchorEl}
      placement="bottom-start"
      style={{ zIndex: 1400 }}
      modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
    >
      <Paper elevation={8} sx={{ minWidth: 260, maxWidth: 400 }}>
        <LiveAnnouncement
          message={`${String(items.length)} suggestion${items.length === 1 ? '' : 's'}. ${items[selectedIndex]?.title ?? ''} selected.`}
        />
        <List
          dense
          sx={{ py: 0.5 }}
          role="listbox"
          aria-label={isTask ? 'Task suggestions' : 'Note suggestions'}
        >
          {isTask
            ? tasks.map((task, i) => (
                <ListItemButton
                  key={task.id}
                  role="option"
                  aria-selected={i === selectedIndex}
                  selected={i === selectedIndex}
                  onClick={() => {
                    onSelectTask({ id: task.id, title: task.title });
                  }}
                  sx={{ py: 0.5 }}
                >
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    <TaskIcon sx={{ fontSize: 16, color: task.stateColor }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={task.title}
                    secondary={task.stateName}
                    slotProps={{
                      primary: { variant: 'body2', noWrap: true },
                      secondary: { variant: 'caption' },
                    }}
                  />
                </ListItemButton>
              ))
            : notes.map((note, i) => (
                <ListItemButton
                  key={note.id}
                  role="option"
                  aria-selected={i === selectedIndex}
                  selected={i === selectedIndex}
                  onClick={() => {
                    onSelectNote({ id: note.id, title: note.title });
                  }}
                  sx={{ py: 0.5 }}
                >
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    <NoteIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                  </ListItemIcon>
                  <ListItemText
                    primary={note.title}
                    secondary={
                      note.folderPath ? (
                        <Typography variant="caption" noWrap>
                          {note.folderPath}
                        </Typography>
                      ) : undefined
                    }
                    slotProps={{ primary: { variant: 'body2', noWrap: true } }}
                  />
                </ListItemButton>
              ))}
        </List>
      </Paper>
    </Popper>
  );
};
