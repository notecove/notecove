/**
 * TagPicker Component
 *
 * Searchable tri-state tag chips for board filters, modelled on the left-gutter TagPanel.
 * Each chip cycles neutral → include → exclude → neutral. Selected tags are listed in their
 * own "Selected" group above the rest, so a clicked chip doesn't jump around the main list.
 */

import React, { useMemo, useState } from 'react';
import { Box, Chip, InputAdornment, TextField, Typography } from '@mui/material';
import { Search as SearchIcon } from '@mui/icons-material';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';

interface TagPickerProps {
  /** Every available tag name (without '#') */
  tags: string[];
  /** Tags the task must have */
  included: string[];
  /** Tags the task must not have */
  excluded: string[];
  onChange: (included: string[], excluded: string[]) => void;
}

type TagState = 'included' | 'excluded' | 'not selected';

export const TagPicker: React.FC<TagPickerProps> = ({
  tags,
  included,
  excluded: rawExcluded,
  onChange,
}) => {
  const [search, setSearch] = useState('');
  // A tag in both lists (e.g. from a hand-edited filter) counts as included
  const excluded = useMemo(
    () => rawExcluded.filter((tag) => !included.includes(tag)),
    [rawExcluded, included]
  );

  const selected = useMemo(() => [...included, ...excluded], [included, excluded]);

  const matching = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tags.filter(
      (tag) => !selected.includes(tag) && (!query || tag.toLowerCase().includes(query))
    );
  }, [tags, selected, search]);

  const stateOf = (tag: string): TagState =>
    included.includes(tag) ? 'included' : excluded.includes(tag) ? 'excluded' : 'not selected';

  const cycle = (tag: string): void => {
    const state = stateOf(tag);
    if (state === 'not selected') {
      onChange([...included, tag], excluded);
    } else if (state === 'included') {
      onChange(
        included.filter((t) => t !== tag),
        [...excluded, tag]
      );
    } else {
      onChange(
        included,
        excluded.filter((t) => t !== tag)
      );
    }
  };

  const renderChip = (tag: string): React.ReactNode => {
    const state = stateOf(tag);
    return (
      <Chip
        key={tag}
        label={`#${tag}`}
        aria-label={`#${tag}, ${state}`}
        onClick={() => {
          cycle(tag);
        }}
        size="small"
        color={state === 'included' ? 'primary' : state === 'excluded' ? 'error' : 'default'}
        variant={state === 'not selected' ? 'outlined' : 'filled'}
        sx={{ cursor: 'pointer', fontWeight: state === 'not selected' ? 400 : 600 }}
      />
    );
  };

  const query = search.trim();
  const announcement = !query
    ? ''
    : matching.length === 0
      ? 'No tags match your search'
      : `${matching.length} ${matching.length === 1 ? 'tag matches' : 'tags match'}`;

  return (
    <Box
      sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}
      data-testid="tag-picker"
    >
      <TextField
        size="small"
        placeholder="Search tags…"
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
        }}
        fullWidth
        slotProps={{
          htmlInput: { 'aria-label': 'Search tags' },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
              </InputAdornment>
            ),
          },
        }}
        sx={{
          '& .MuiOutlinedInput-root': {
            borderRadius: 0,
            '& fieldset': { border: 'none' },
            borderBottom: 1,
            borderColor: 'divider',
          },
        }}
      />
      {selected.length > 0 && (
        <Box
          role="group"
          aria-label="Selected tags"
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 0.5,
            p: 1,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          {selected.map(renderChip)}
        </Box>
      )}
      <Box
        sx={{
          maxHeight: 160,
          overflow: 'auto',
          p: 1,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0.5,
          alignContent: 'flex-start',
        }}
      >
        {matching.length === 0 && query && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            No tags match your search
          </Typography>
        )}
        {matching.map(renderChip)}
      </Box>
      <LiveAnnouncement message={announcement} />
    </Box>
  );
};
