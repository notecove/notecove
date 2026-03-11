/**
 * CardTagChips Component
 *
 * Display-only tag chips for note and task cards.
 * Shows up to MAX_VISIBLE tags as small outlined pills, with "+N more" overflow.
 */

import React from 'react';
import { Box, Chip } from '@mui/material';

const MAX_VISIBLE = 3;

interface Tag {
  id: string;
  name: string;
}

interface CardTagChipsProps {
  tags?: Tag[];
}

export const CardTagChips: React.FC<CardTagChipsProps> = ({ tags }) => {
  if (!tags || tags.length === 0) return null;

  const visible = tags.slice(0, MAX_VISIBLE);
  const overflow = tags.length - MAX_VISIBLE;

  return (
    <Box
      data-testid="card-tag-chips"
      sx={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 0.5,
        alignItems: 'center',
      }}
    >
      {visible.map((tag) => (
        <Chip
          key={tag.id}
          label={`#${tag.name}`}
          size="small"
          variant="outlined"
          sx={{
            height: 20,
            fontSize: '0.65rem',
            fontWeight: 400,
            '& .MuiChip-label': {
              px: 0.75,
            },
          }}
        />
      ))}
      {overflow > 0 && (
        <Chip
          label={`+${overflow} more`}
          size="small"
          variant="outlined"
          sx={{
            height: 20,
            fontSize: '0.65rem',
            fontWeight: 400,
            fontStyle: 'italic',
            '& .MuiChip-label': {
              px: 0.75,
            },
          }}
        />
      )}
    </Box>
  );
};
