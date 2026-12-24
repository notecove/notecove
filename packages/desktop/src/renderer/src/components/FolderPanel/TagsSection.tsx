/**
 * Tags Section Component
 *
 * Collapsible section in the FolderPanel that displays tags as filterable chips.
 * Matches the pattern of ProjectsSection/SmartFolderPanel.
 * Panel-managed collapse: the parent controls collapse via react-resizable-panels.
 */

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Box,
  Typography,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  IconButton,
  TextField,
  InputAdornment,
  Chip,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  ChevronRight as ChevronRightIcon,
  Clear as ClearIcon,
  Search as SearchIcon,
} from '@mui/icons-material';
import { TagChips } from '../TagPanel/TagChips';

interface TagsSectionProps {
  tagFilters: Record<string, 'include' | 'exclude'>;
  onTagSelect: (tagId: string) => void;
  onClearFilters: () => void;
  /** Whether the section is collapsed (controlled by parent Panel) */
  collapsed: boolean;
  /** Toggle collapse state (calls parent to collapse/expand the Panel) */
  onToggleCollapse: () => void;
}

export const TagsSection: React.FC<TagsSectionProps> = ({
  tagFilters,
  onTagSelect,
  onClearFilters,
  collapsed,
  onToggleCollapse,
}) => {
  const [tags, setTags] = useState<{ id: string; name: string; count: number }[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Load tags from database
  const loadTags = useCallback(async (isInitial?: boolean) => {
    try {
      if (isInitial) {
        setInitialLoading(true);
      }
      setError(null);
      const allTags = await window.electronAPI.tag.getAll();
      setTags(allTags);
    } catch (err) {
      console.error('Failed to load tags:', err);
      setError('Failed to load tags');
    } finally {
      if (isInitial) {
        setInitialLoading(false);
      }
    }
  }, []);

  // Initial load
  useEffect(() => {
    void loadTags(true);
  }, [loadTags]);

  // Listen for tag updates with debouncing
  useEffect(() => {
    let debounceTimeout: NodeJS.Timeout | null = null;

    const debouncedLoadTags = () => {
      if (debounceTimeout) {
        clearTimeout(debounceTimeout);
      }
      debounceTimeout = setTimeout(() => {
        void loadTags();
        debounceTimeout = null;
      }, 500);
    };

    const unsubscribeNote = window.electronAPI.note.onUpdated(() => {
      debouncedLoadTags();
    });

    const unsubscribeSD = window.electronAPI.sd.onUpdated(() => {
      void loadTags();
    });

    return () => {
      if (debounceTimeout) {
        clearTimeout(debounceTimeout);
      }
      unsubscribeNote();
      unsubscribeSD();
    };
  }, [loadTags]);

  // Filter tags based on search query
  const filteredTags = useMemo(() => {
    if (!searchQuery.trim()) {
      return tags;
    }
    const query = searchQuery.toLowerCase();
    return tags.filter((tag) => tag.name.toLowerCase().includes(query));
  }, [tags, searchQuery]);

  const activeFilterCount = Object.keys(tagFilters).length;

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
      data-testid="tags-section"
    >
      {/* Section Header - fixed height, always visible */}
      <ListItemButton
        aria-expanded={!collapsed}
        onClick={onToggleCollapse}
        sx={{
          py: 0.5,
          px: 2,
          flex: '0 0 auto',
          '&:hover': {
            backgroundColor: 'action.hover',
          },
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          {collapsed ? (
            <ChevronRightIcon sx={{ fontSize: 18 }} />
          ) : (
            <ExpandMoreIcon sx={{ fontSize: 18 }} />
          )}
        </ListItemIcon>
        <ListItemText
          primary="Tags"
          slotProps={{
            primary: {
              component: 'span',
              variant: 'subtitle2',
              sx: { fontWeight: 600 },
            },
          }}
        />
        {tags.length > 0 && (
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              mr: 1,
            }}
          >
            {tags.length}
          </Typography>
        )}
        {activeFilterCount > 0 && (
          <>
            <Chip
              label={activeFilterCount}
              size="small"
              sx={{ height: 20, minWidth: 20, flexShrink: 0, mr: 0.5 }}
            />
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onClearFilters();
              }}
              title="Clear all filters"
              sx={{ flexShrink: 0, p: 0.25 }}
            >
              <ClearIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </>
        )}
      </ListItemButton>

      {/* Content area - scrollable, hidden when panel is collapsed */}
      <Box
        sx={{
          flex: 1,
          overflow: 'hidden',
          display: collapsed ? 'none' : 'flex',
          flexDirection: 'column',
        }}
      >
        {initialLoading ? (
          <Box sx={{ p: 2 }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
              }}
            >
              Loading tags...
            </Typography>
          </Box>
        ) : error ? (
          <Box sx={{ p: 2 }}>
            <Typography variant="body2" color="error">
              {error}
            </Typography>
          </Box>
        ) : tags.length === 0 ? (
          <Box sx={{ px: 2, py: 1.5 }}>
            <Typography
              variant="body2"
              sx={{
                color: 'text.secondary',
                fontSize: '0.8rem',
              }}
            >
              No tags yet. Add tags to your notes by typing #tagname
            </Typography>
          </Box>
        ) : (
          <>
            {/* Search bar */}
            <Box sx={{ px: 2, pt: 1, pb: 0.5, flexShrink: 0 }}>
              <TextField
                size="small"
                placeholder="Filter tags..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                }}
                fullWidth
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon sx={{ fontSize: 18, color: 'text.secondary' }} />
                      </InputAdornment>
                    ),
                    endAdornment: searchQuery ? (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          onClick={() => {
                            setSearchQuery('');
                          }}
                          title="Clear search"
                          sx={{ p: 0.25 }}
                        >
                          <ClearIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </InputAdornment>
                    ) : null,
                  },
                }}
                sx={{
                  '& .MuiInputBase-root': {
                    height: 28,
                    fontSize: '0.8125rem',
                  },
                  '& .MuiInputBase-input': {
                    py: 0.5,
                  },
                }}
              />
            </Box>

            {/* Tags as chips - scrollable */}
            <Box
              sx={{
                flex: 1,
                overflow: 'auto',
                p: 2,
                pt: 1,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 1,
                alignContent: 'flex-start',
              }}
            >
              {filteredTags.length === 0 && searchQuery && (
                <Typography
                  variant="body2"
                  sx={{
                    color: 'text.secondary',
                  }}
                >
                  No tags match your filter
                </Typography>
              )}
              <TagChips tags={filteredTags} tagFilters={tagFilters} onTagSelect={onTagSelect} />
            </Box>
          </>
        )}
      </Box>
    </Box>
  );
};
