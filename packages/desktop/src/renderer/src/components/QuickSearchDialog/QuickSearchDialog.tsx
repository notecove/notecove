/**
 * QuickSearchDialog — Cmd+O quick search and open.
 *
 * Provides a fast search overlay for finding and opening notes/tasks by title or slug.
 * Shows recently opened and recently modified items when the search field is empty.
 */

import { Fragment, useState, useEffect, useCallback, useRef, type JSX } from 'react';
import {
  Dialog,
  TextField,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  ListSubheader,
  Typography,
  Box,
  Chip,
  InputAdornment,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import type { UnifiedSearchResult } from '@notecove/shared';
import type { RecentItem } from '../../utils/recentlyOpened';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

interface QuickSearchDialogProps {
  open: boolean;
  onClose: () => void;
  onSelectNote: (noteId: string) => void;
  onSelectTask: (taskId: string) => void;
  recentItems: RecentItem[];
  /** Open the Advanced Search dialog */
  onAdvancedSearch?: () => void;
}

interface ResolvedRecentItem {
  id: string;
  type: 'note' | 'task';
  title: string;
}

export function QuickSearchDialog({
  open,
  onClose,
  onSelectNote,
  onSelectTask,
  recentItems,
  onAdvancedSearch,
}: QuickSearchDialogProps): JSX.Element | null {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UnifiedSearchResult[]>([]);
  // Spoken result count (WCAG 4.1.3); empty until a search has completed for the query
  const [announcement, setAnnouncement] = useState('');
  const [recentlyModified, setRecentlyModified] = useState<UnifiedSearchResult[]>([]);
  const [resolvedRecent, setResolvedRecent] = useState<ResolvedRecentItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load recently modified items when dialog opens with empty query
  useEffect(() => {
    if (!open) return;
    if (query) return;

    void (async () => {
      try {
        const modified = await window.electronAPI.note.getRecentlyModified(10);
        setRecentlyModified(modified);
      } catch (error) {
        console.error('[QuickSearch] Failed to load recently modified:', error);
      }
    })();
  }, [open, query]);

  // Resolve recently opened items to display data
  useEffect(() => {
    if (!open || query) {
      setResolvedRecent([]);
      return;
    }
    if (recentItems.length === 0) {
      setResolvedRecent([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      const resolved: ResolvedRecentItem[] = [];
      for (const item of recentItems.slice(0, 10)) {
        try {
          if (item.type === 'note') {
            const metadata = await window.electronAPI.note.getMetadata(item.id);
            if (!cancelled && metadata) {
              resolved.push({ id: item.id, type: 'note', title: metadata.title });
            }
          } else {
            const task = await window.electronAPI.task.get(item.id);
            if (!cancelled && task) {
              resolved.push({ id: item.id, type: 'task', title: task.title });
            }
          }
        } catch {
          // Item may have been deleted, skip it
        }
      }
      if (!cancelled) {
        setResolvedRecent(resolved);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, query, recentItems]);

  // Reset state when dialog opens/closes
  useEffect(() => {
    if (open) {
      setQuery('');
      setResults([]);
      setAnnouncement('');
      setSelectedIndex(-1);
      // Focus input after dialog renders
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Debounced search
  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setSelectedIndex(-1);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    if (!value.trim()) {
      setResults([]);
      setAnnouncement('');
      return;
    }

    debounceRef.current = setTimeout(() => {
      void (async () => {
        try {
          const searchResults = await window.electronAPI.note.searchUnified(value, 20);
          setResults(searchResults);
          setAnnouncement(
            searchResults.length === 0
              ? 'No results found'
              : `${searchResults.length} ${searchResults.length === 1 ? 'result' : 'results'}`
          );
        } catch (error) {
          console.error('[QuickSearch] Search failed:', error);
        }
      })();
    }, 250);
  }, []);

  // Clean up debounce on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  // Get the active list of items (search results or empty state)
  const getActiveItems = useCallback((): {
    items: Array<{
      id: string;
      type: 'note' | 'task';
      title: string;
      result?: UnifiedSearchResult;
    }>;
    sections: Array<{ label: string; startIndex: number; count: number }>;
  } => {
    if (query.trim()) {
      const items = results.map((r) => ({
        id: r.type === 'note' ? r.noteId : r.taskId,
        type: r.type,
        title: r.title,
        result: r,
      }));
      return { items, sections: [] };
    }

    const items: Array<{
      id: string;
      type: 'note' | 'task';
      title: string;
      result?: UnifiedSearchResult;
    }> = [];
    const sections: Array<{ label: string; startIndex: number; count: number }> = [];

    if (resolvedRecent.length > 0) {
      sections.push({
        label: 'Recently Opened',
        startIndex: items.length,
        count: resolvedRecent.length,
      });
      for (const item of resolvedRecent) {
        items.push({ id: item.id, type: item.type, title: item.title });
      }
    }

    if (recentlyModified.length > 0) {
      sections.push({
        label: 'Recently Modified',
        startIndex: items.length,
        count: recentlyModified.length,
      });
      for (const r of recentlyModified) {
        items.push({
          id: r.type === 'note' ? r.noteId : r.taskId,
          type: r.type,
          title: r.title,
          result: r,
        });
      }
    }

    return { items, sections };
  }, [query, results, resolvedRecent, recentlyModified]);

  const handleSelect = useCallback(
    (id: string, type: 'note' | 'task') => {
      if (type === 'note') {
        onSelectNote(id);
      } else {
        onSelectTask(id);
      }
      onClose();
    },
    [onSelectNote, onSelectTask, onClose]
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      const { items } = getActiveItems();

      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, items.length - 1));
        return;
      }

      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, -1));
        return;
      }

      if (event.key === 'Enter' && selectedIndex >= 0 && selectedIndex < items.length) {
        event.preventDefault();
        const item = items[selectedIndex]!;
        handleSelect(item.id, item.type);
      }
    },
    [getActiveItems, selectedIndex, handleSelect, onClose]
  );

  if (!open) return null;

  const { items, sections } = getActiveItems();

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      slotProps={{
        paper: {
          // `aria-label` on <Dialog> itself lands on the Modal root, not the
          // role="dialog" Paper element, so it must go through slotProps.paper
          // to actually give the dialog an accessible name (aria-dialog-name).
          'aria-label': 'Quick search',
          sx: {
            position: 'fixed',
            top: '15%',
            m: 0,
            maxHeight: '60vh',
            borderRadius: 2,
          },
        },
      }}
    >
      <Box sx={{ p: 1 }}>
        <TextField
          inputRef={inputRef}
          fullWidth
          placeholder="Search notes and tasks..."
          value={query}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={handleKeyDown}
          variant="outlined"
          size="small"
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
          autoFocus
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ color: 'text.secondary' }} />
                </InputAdornment>
              ),
            },
          }}
          sx={{
            '& .MuiOutlinedInput-root': {
              '& fieldset': { border: 'none' },
            },
          }}
        />
      </Box>

      <LiveAnnouncement message={announcement} />

      {items.length > 0 && (
        <List dense sx={{ py: 0, maxHeight: '50vh', overflow: 'auto' }}>
          {items.map((item, index) => {
            // Check if we need a section header
            const section = sections.find((s) => s.startIndex === index);

            return (
              // A <ul> may only directly contain <li> elements (axe "list" rule,
              // WCAG 1.3.1): ListSubheader and ListItem both render as <li> by
              // default, so the Fragment holding them introduces no extra wrapper.
              <Fragment key={`${item.type}-${item.id}`}>
                {section && (
                  <ListSubheader
                    disableSticky
                    sx={{
                      px: 2,
                      py: 0.5,
                      lineHeight: 'normal',
                      color: 'text.secondary',
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      fontSize: '0.7rem',
                    }}
                  >
                    {section.label}
                  </ListSubheader>
                )}
                <ListItem disablePadding>
                  <ListItemButton
                    selected={index === selectedIndex}
                    onClick={() => handleSelect(item.id, item.type)}
                    sx={{ py: 0.5, px: 2 }}
                  >
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      {item.type === 'note' ? (
                        <DescriptionOutlinedIcon fontSize="small" />
                      ) : (
                        <TaskAltIcon fontSize="small" />
                      )}
                    </ListItemIcon>
                    <ListItemText
                      primary={item.title || 'Untitled'}
                      slotProps={{
                        primary: {
                          noWrap: true,
                          sx: { fontSize: '0.875rem' },
                        },
                      }}
                    />
                    {item.type === 'task' && item.result && item.result.type === 'task' && (
                      <Chip
                        label={item.result.projectSlugPrefix}
                        size="small"
                        sx={{
                          ml: 1,
                          height: 20,
                          fontSize: '0.7rem',
                          backgroundColor: item.result.stateColor + '20',
                          color: item.result.stateColor,
                          fontWeight: 600,
                        }}
                      />
                    )}
                  </ListItemButton>
                </ListItem>
              </Fragment>
            );
          })}
        </List>
      )}

      {items.length === 0 && query.trim() && (
        <Box sx={{ p: 3, textAlign: 'center' }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            No results found
          </Typography>
        </Box>
      )}

      {onAdvancedSearch && (
        <Box sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider', textAlign: 'center' }}>
          <Typography
            variant="caption"
            color="primary"
            sx={{ cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }}
            onClick={onAdvancedSearch}
          >
            Advanced Search
          </Typography>
        </Box>
      )}
    </Dialog>
  );
}
