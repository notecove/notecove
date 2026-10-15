/**
 * WindowSwitcherDialog — Cmd/Ctrl+Shift+K switch window (GH #41).
 *
 * Searchable, keyboard-driven list of the app's open windows. Type to filter by title,
 * Up/Down to move, Enter to raise the selected window, Escape to close.
 */

import { useState, useEffect, useMemo, useRef, useCallback, type JSX } from 'react';
import {
  Dialog,
  TextField,
  List,
  ListItemButton,
  ListItemText,
  Typography,
  Box,
  Chip,
  InputAdornment,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

interface WindowEntry {
  id: number;
  title: string;
  kind: 'main' | 'note' | 'project' | 'attachments';
  focused: boolean;
}

interface WindowSwitcherDialogProps {
  open: boolean;
  onClose: () => void;
}

const KIND_LABELS: Record<WindowEntry['kind'], string> = {
  main: 'Main',
  note: 'Note',
  project: 'Project',
  attachments: 'Attachments',
};

const LISTBOX_ID = 'window-switcher-listbox';
const optionId = (id: number): string => `window-switcher-option-${id}`;

export function WindowSwitcherDialog({
  open,
  onClose,
}: WindowSwitcherDialogProps): JSX.Element | null {
  const [windows, setWindows] = useState<WindowEntry[]>([]);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadWindows = useCallback(
    (isCancelled: () => boolean = () => false): Promise<void> =>
      window.electronAPI.windows
        .list()
        .then((list) => {
          if (isCancelled()) return;
          setWindows(list);
          // Like Alt-Tab: start on the first window that is not the current one
          const firstOther = list.findIndex((w) => !w.focused);
          setSelectedIndex(firstOther >= 0 ? firstOther : 0);
        })
        .catch((error: unknown) => {
          console.error('[WindowSwitcher] Failed to list windows:', error);
        }),
    []
  );

  // Load the window list each time the dialog opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setQuery('');
    void loadWindows(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [open, loadWindows]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? windows.filter((w) => w.title.toLowerCase().includes(needle)) : windows;
  }, [windows, query]);

  const choose = useCallback(
    async (entry: WindowEntry): Promise<void> => {
      const raised = await window.electronAPI.windows.raise(entry.id);
      if (raised) {
        onClose();
      } else {
        // The window closed since the list was loaded: stay open on a fresh list
        await loadWindows();
      }
    },
    [onClose, loadWindows]
  );

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, filtered.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = filtered[selectedIndex];
      if (entry) void choose(entry);
    }
  };

  if (!open) return null;

  const active = filtered[selectedIndex];
  const announcement =
    filtered.length === 0
      ? 'No matching windows'
      : `${filtered.length} ${filtered.length === 1 ? 'window' : 'windows'}`;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          'aria-label': 'Switch Window',
          sx: { position: 'fixed', top: '15%', m: 0, maxHeight: '60vh', borderRadius: 2 },
        },
      }}
    >
      <Box sx={{ p: 1 }}>
        <TextField
          inputRef={inputRef}
          fullWidth
          placeholder="Switch to window..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          variant="outlined"
          size="small"
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog opens (WCAG 2.4.3)
          autoFocus
          slotProps={{
            htmlInput: {
              role: 'combobox',
              'aria-label': 'Search windows',
              'aria-expanded': filtered.length > 0,
              ...(filtered.length > 0 ? { 'aria-controls': LISTBOX_ID } : {}),
              'aria-autocomplete': 'list',
              'aria-activedescendant': active ? optionId(active.id) : undefined,
            },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ color: 'text.secondary' }} />
                </InputAdornment>
              ),
            },
          }}
          sx={{ '& .MuiOutlinedInput-root': { '& fieldset': { border: 'none' } } }}
        />
      </Box>

      <LiveAnnouncement message={announcement} />

      {filtered.length > 0 ? (
        <List
          dense
          id={LISTBOX_ID}
          role="listbox"
          aria-label="Open windows"
          sx={{ py: 0, maxHeight: '50vh', overflow: 'auto' }}
        >
          {filtered.map((entry, index) => (
            <ListItemButton
              key={entry.id}
              id={optionId(entry.id)}
              role="option"
              aria-selected={index === selectedIndex}
              selected={index === selectedIndex}
              onClick={() => void choose(entry)}
              sx={{ py: 0.5, px: 2 }}
            >
              <ListItemText
                primary={entry.title}
                slotProps={{ primary: { noWrap: true, sx: { fontSize: '0.875rem' } } }}
              />
              <Chip label={KIND_LABELS[entry.kind]} size="small" sx={{ ml: 1, height: 20 }} />
            </ListItemButton>
          ))}
        </List>
      ) : (
        <Box sx={{ p: 3, textAlign: 'center' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            No matching windows
          </Typography>
        </Box>
      )}
    </Dialog>
  );
}

/** Opens the switcher when the Window menu / Cmd+Shift+K sends `menu:window-switcher`. */
export function WindowSwitcherHost(): JSX.Element {
  const [open, setOpen] = useState(false);
  useEffect(() => window.electronAPI.menu.onWindowSwitcher(() => setOpen(true)), []);
  return <WindowSwitcherDialog open={open} onClose={() => setOpen(false)} />;
}
