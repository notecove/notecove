/**
 * Outline TOC Panel
 *
 * Displays a clickable table of contents derived from the headings in the
 * current note. Shown to the left of the editor body when the panel is wide
 * enough and the setting is enabled.
 *
 * H1 headings are flush-left; H2 is indented once; H3+ is indented twice.
 */

import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import type { TocHeading } from './extensions/headingUtils';

interface OutlineTocPanelProps {
  headings: TocHeading[];
  onHeadingClick: (headingId: string) => void;
}

/** Padding-left values for each heading level (in MUI spacing units) */
function indentForLevel(level: number): number {
  if (level <= 1) return 1;
  if (level === 2) return 2.5;
  return 4; // H3 and deeper
}

export const OutlineTocPanel: React.FC<OutlineTocPanelProps> = ({ headings, onHeadingClick }) => {
  return (
    <Box
      data-testid="outline-toc"
      sx={{
        width: '100%',
        height: '100%',
        overflowY: 'auto',
        overflowX: 'hidden',
        py: 1,
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
      }}
    >
      {headings.map((heading) => (
        <ButtonBase
          key={heading.id}
          data-testid="outline-toc-item"
          data-level={heading.level}
          onClick={() => onHeadingClick(heading.id)}
          sx={{
            display: 'block',
            width: '100%',
            textAlign: 'left',
            pl: indentForLevel(heading.level),
            pr: 1,
            py: 0.4,
            borderRadius: 0.5,
            '&:hover': {
              backgroundColor: 'action.hover',
            },
          }}
        >
          <Typography
            variant="caption"
            noWrap
            sx={{
              display: 'block',
              color: 'text.secondary',
              lineHeight: 1.5,
              fontWeight: heading.level === 1 ? 500 : 400,
            }}
          >
            {heading.text}
          </Typography>
        </ButtonBase>
      ))}
    </Box>
  );
};
