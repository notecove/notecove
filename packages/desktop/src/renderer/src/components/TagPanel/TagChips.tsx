/**
 * TagChips Component
 *
 * Reusable tri-state tag chip rendering. Each chip cycles through:
 *   neutral → include (blue) → exclude (red) → neutral
 *
 * Used by TagPanel (sidebar) and FilterBuilder (smart folder dialog).
 */

import React from 'react';
import { Box, Chip } from '@mui/material';

export interface TagChipData {
  id: string;
  name: string;
  count?: number;
}

export interface TagChipsProps {
  tags: TagChipData[];
  tagFilters: Record<string, 'include' | 'exclude'>;
  onTagSelect: (tagId: string) => void;
}

export const TagChips: React.FC<TagChipsProps> = ({ tags, tagFilters, onTagSelect }) => {
  return (
    <>
      {tags.map((tag) => {
        const filterState = tagFilters[tag.id];
        const isInclude = filterState === 'include';
        const isExclude = filterState === 'exclude';

        return (
          <Chip
            key={tag.id}
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                #{tag.name}
                {tag.count !== undefined && (
                  <Box
                    component="span"
                    sx={{
                      backgroundColor: 'action.hover',
                      color: 'text.secondary',
                      fontSize: '0.75rem',
                      borderRadius: '10px',
                      px: 0.75,
                      minWidth: 20,
                      textAlign: 'center',
                    }}
                  >
                    {tag.count}
                  </Box>
                )}
              </Box>
            }
            onClick={() => {
              onTagSelect(tag.id);
            }}
            color={isInclude ? 'primary' : isExclude ? 'error' : 'default'}
            variant={isInclude || isExclude ? 'filled' : 'outlined'}
            sx={{
              cursor: 'pointer',
              fontWeight: isInclude || isExclude ? 600 : 400,
              '&:hover': {
                backgroundColor: isInclude
                  ? 'primary.dark'
                  : isExclude
                    ? 'error.dark'
                    : 'action.hover',
              },
            }}
          />
        );
      })}
    </>
  );
};
