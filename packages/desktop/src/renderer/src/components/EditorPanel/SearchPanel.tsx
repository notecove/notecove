/**
 * SearchPanel Component
 *
 * Provides in-note search functionality with case-sensitive option.
 * Integrates with TipTap's SearchAndReplace extension.
 */

import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  Box,
  TextField,
  IconButton,
  Checkbox,
  FormControlLabel,
  Typography,
  Paper,
  Tooltip,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import NavigateBeforeIcon from '@mui/icons-material/NavigateBefore';
import type { Editor } from '@tiptap/react';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

interface SearchPanelProps {
  editor: Editor | null;
  onClose: () => void;
  /** Lifted search term state for retention across panel open/close */
  searchTerm: string;
  /** Callback to update the lifted search term state */
  onSearchTermChange: (term: string) => void;
  /**
   * The scroll container that holds the editor content. When provided,
   * find-in-note scrolls only this container (avoiding breadcrumb scroll-off).
   * Falls back to scrollIntoView when omitted (e.g. TaskDetailPanel usage).
   */
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
}

interface SearchAndReplaceStorage {
  results: unknown[];
  resultIndex: number;
}

// Helper to get searchAndReplace storage with proper typing
// TipTap 3 has stricter Storage types, so we need this helper
function getSearchStorage(editor: Editor): SearchAndReplaceStorage | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (editor.storage as any)['searchAndReplace'] as SearchAndReplaceStorage | undefined;
}

// Scroll the current search match into view.
// Plain text matches use .search-result-current; link chip matches (task links,
// inter-note links) use .link-search-result-current on a hidden span whose next
// sibling is the visible chip — scroll that sibling instead.
//
// When container is provided, scrolls only that element directly — preventing
// native scrollIntoView from walking up the DOM and scrolling outer containers
// (which would push the breadcrumb bar off screen on long notes).
export function scrollToSearchMatch(container?: HTMLElement | null): void {
  let el: Element | null = document.querySelector('.search-result-current');
  if (!el) {
    const hiddenLink = document.querySelector('.link-search-result-current');
    el = hiddenLink?.nextElementSibling ?? null;
  }
  if (!el) return;

  if (container) {
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const relativeTop = elRect.top - containerRect.top + container.scrollTop;
    const centeredScrollTop = relativeTop - containerRect.height / 2 + elRect.height / 2;
    container.scrollTo({ top: Math.max(0, centeredScrollTop), behavior: 'smooth' });
  } else {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

export const SearchPanel: React.FC<SearchPanelProps> = ({
  editor,
  onClose,
  searchTerm,
  onSearchTermChange,
  scrollContainerRef,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [replaceTerm, setReplaceTerm] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [currentMatch, setCurrentMatch] = useState(0);
  const [totalMatches, setTotalMatches] = useState(0);
  const [showReplace, setShowReplace] = useState(false);

  // Update search results when search term or options change
  useEffect(() => {
    if (!editor || !searchTerm) {
      setCurrentMatch(0);
      setTotalMatches(0);
      return;
    }

    // Set search options and perform search
    editor.commands.setSearchTerm(searchTerm);
    editor.commands.setCaseSensitive(caseSensitive);

    // Get search results
    const storage = getSearchStorage(editor);
    const results = storage?.results ?? [];
    setTotalMatches(results.length);

    // Get current result index
    const resultIndex = storage?.resultIndex ?? 0;
    setCurrentMatch(resultIndex >= 0 && results.length > 0 ? resultIndex + 1 : 0);

    // Scroll to first match when search term changes
    if (results.length > 0) {
      setTimeout(() => scrollToSearchMatch(scrollContainerRef?.current), 100);
    }
  }, [editor, searchTerm, caseSensitive, scrollContainerRef]);

  // Helper function to scroll to current match
  const scrollToCurrentMatch = useCallback(() => {
    if (!editor) return;

    // Wait a tick for the DOM to update with the new .search-result-current class
    setTimeout(() => scrollToSearchMatch(scrollContainerRef?.current), 50);
  }, [editor, scrollContainerRef]);

  const handleNext = useCallback(() => {
    if (!editor || !searchTerm) return;
    editor.commands.nextSearchResult();

    // Update current match index
    const storage = getSearchStorage(editor);
    const resultIndex = storage?.resultIndex ?? 0;
    const results = storage?.results ?? [];
    setCurrentMatch(resultIndex >= 0 && results.length > 0 ? resultIndex + 1 : 0);

    // Scroll to the new current match
    scrollToCurrentMatch();
  }, [editor, searchTerm, scrollToCurrentMatch]);

  const handlePrevious = useCallback(() => {
    if (!editor || !searchTerm) return;
    editor.commands.previousSearchResult();

    // Update current match index
    const storage = getSearchStorage(editor);
    const resultIndex = storage?.resultIndex ?? 0;
    const results = storage?.results ?? [];
    setCurrentMatch(resultIndex >= 0 && results.length > 0 ? resultIndex + 1 : 0);

    // Scroll to the new current match
    scrollToCurrentMatch();
  }, [editor, searchTerm, scrollToCurrentMatch]);

  const handleSearchChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      onSearchTermChange(event.target.value);
    },
    [onSearchTermChange]
  );

  const handleReplaceChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setReplaceTerm(event.target.value);
  }, []);

  const handleCaseSensitiveChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setCaseSensitive(event.target.checked);
  }, []);

  const handleReplace = useCallback(() => {
    if (!editor || !searchTerm) return;
    editor.commands.setReplaceTerm(replaceTerm);
    editor.commands.replace();

    // After replacing, the match at resultIndex is gone so the results array
    // shifts down — resultIndex already points to the next match. No advance needed.
    const storage = getSearchStorage(editor);
    const results = storage?.results ?? [];
    let resultIndex = storage?.resultIndex ?? 0;

    // If we were on the last match, resultIndex is now out of bounds — wrap to start.
    if (results.length > 0 && resultIndex >= results.length) {
      editor.commands.resetIndex();
      resultIndex = 0;
    }

    setTotalMatches(results.length);
    setCurrentMatch(resultIndex >= 0 && results.length > 0 ? resultIndex + 1 : 0);
    scrollToCurrentMatch();
  }, [editor, searchTerm, replaceTerm, scrollToCurrentMatch]);

  const handleReplaceAll = useCallback(() => {
    if (!editor || !searchTerm) return;
    editor.commands.setReplaceTerm(replaceTerm);
    editor.commands.replaceAll();

    // Clear search after replace all
    onSearchTermChange('');
    setReplaceTerm('');
  }, [editor, searchTerm, replaceTerm, onSearchTermChange]);

  // Clear editor highlights when closing - keeps the search term in lifted state for reopening
  const handleClose = useCallback(() => {
    if (editor) {
      editor.commands.setSearchTerm('');
    }
    onClose();
  }, [editor, onClose]);

  // Cleanup: clear editor highlights when component unmounts
  useEffect(() => {
    return () => {
      if (editor && !editor.isDestroyed) {
        editor.commands.setSearchTerm('');
      }
    };
  }, [editor]);

  // Focus the search input when cmd-f is pressed while the panel is already open
  useEffect(() => {
    const handleFocusSearchInput = (): void => {
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener('notecove:focusSearchInput', handleFocusSearchInput);
    return () => {
      window.removeEventListener('notecove:focusSearchInput', handleFocusSearchInput);
    };
  }, []);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Enter') {
        if (event.shiftKey) {
          handlePrevious();
        } else {
          handleNext();
        }
      } else if (event.key === 'Escape') {
        handleClose();
      }
    },
    [handleNext, handlePrevious, handleClose]
  );

  return (
    <Paper
      elevation={3}
      sx={{
        position: 'absolute',
        top: 8,
        right: 8,
        zIndex: 1000,
        p: 2,
        minWidth: showReplace ? 500 : 400,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <LiveAnnouncement
        message={
          !searchTerm
            ? ''
            : totalMatches > 0
              ? `Match ${currentMatch} of ${totalMatches}`
              : 'No matches'
        }
      />

      {/* Search Input Row */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <TextField
          size="small"
          placeholder="Find in note..."
          value={searchTerm}
          onChange={handleSearchChange}
          onKeyDown={handleKeyDown}
          // Opened by a user action; moving focus to the field is the expected behavior
          // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
          autoFocus
          fullWidth
          sx={{ flex: 1 }}
          inputRef={inputRef}
          slotProps={{
            input: {
              endAdornment: searchTerm && (
                <Typography
                  variant="caption"
                  aria-hidden="true"
                  sx={{
                    color: 'text.secondary',
                    mr: 1,
                  }}
                >
                  {totalMatches > 0 ? `${currentMatch}/${totalMatches}` : 'No matches'}
                </Typography>
              ),
            },
          }}
        />

        {/* Navigation Buttons */}
        <Tooltip title="Previous match (Shift+Enter)">
          <span>
            <IconButton
              size="small"
              onClick={handlePrevious}
              disabled={!searchTerm || totalMatches === 0}
            >
              <NavigateBeforeIcon />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Next match (Enter)">
          <span>
            <IconButton
              size="small"
              onClick={handleNext}
              disabled={!searchTerm || totalMatches === 0}
            >
              <NavigateNextIcon />
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="Close search (Esc)">
          <IconButton size="small" onClick={handleClose}>
            <CloseIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {/* Replace Input Row (collapsible) */}
      {showReplace && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <TextField
            size="small"
            placeholder="Replace with..."
            value={replaceTerm}
            onChange={handleReplaceChange}
            fullWidth
            sx={{ flex: 1 }}
          />

          <Tooltip title="Replace current match">
            <span>
              <IconButton
                size="small"
                onClick={handleReplace}
                disabled={!searchTerm || totalMatches === 0}
              >
                <Typography variant="caption" sx={{ px: 0.5 }}>
                  Replace
                </Typography>
              </IconButton>
            </span>
          </Tooltip>

          <Tooltip title="Replace all matches">
            <span>
              <IconButton
                size="small"
                onClick={handleReplaceAll}
                disabled={!searchTerm || totalMatches === 0}
              >
                <Typography variant="caption" sx={{ px: 0.5 }}>
                  All
                </Typography>
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      )}

      {/* Options Row */}
      <Box sx={{ display: 'flex', gap: 2, pl: 1, alignItems: 'center' }}>
        <FormControlLabel
          control={
            <Checkbox size="small" checked={caseSensitive} onChange={handleCaseSensitiveChange} />
          }
          label={<Typography variant="caption">Case sensitive</Typography>}
        />
        <Tooltip title="Show replace options">
          <FormControlLabel
            control={
              <Checkbox
                size="small"
                checked={showReplace}
                onChange={(e) => {
                  setShowReplace(e.target.checked);
                }}
              />
            }
            label={<Typography variant="caption">Replace</Typography>}
          />
        </Tooltip>
      </Box>
    </Paper>
  );
};
