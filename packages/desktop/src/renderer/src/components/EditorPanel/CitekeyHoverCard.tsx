/**
 * CitekeyHoverCard Component
 *
 * Displays reference metadata when the user hovers over a decorated @citekey.
 * Shown via a floating popup anchored to the citekey span.
 *
 * Content: title, authors, year, journal, abstract (truncated), DOI link.
 */

import { useState } from 'react';
import { Typography, Link, Divider, Paper } from '@mui/material';

const ABSTRACT_PREVIEW_LENGTH = 200;

export interface CitekeyHoverCardData {
  citekey: string;
  title: string;
  authors: string[];
  year: number | null;
  journal: string;
  abstract: string;
  doi: string;
  url: string;
}

interface CitekeyHoverCardProps {
  data: CitekeyHoverCardData;
}

export function CitekeyHoverCard({ data }: CitekeyHoverCardProps): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);

  const authorsText = data.authors.join(', ');
  const hasAbstract = data.abstract.trim().length > 0;
  const needsTruncation = data.abstract.length > ABSTRACT_PREVIEW_LENGTH;
  const displayAbstract =
    !expanded && needsTruncation
      ? `${data.abstract.slice(0, ABSTRACT_PREVIEW_LENGTH)}…`
      : data.abstract;

  return (
    <Paper
      elevation={4}
      sx={{
        p: 1.5,
        maxWidth: 360,
        minWidth: 240,
        fontSize: '0.85rem',
      }}
    >
      {/* Title */}
      <Typography
        variant="body2"
        sx={{
          fontWeight: 600,
          lineHeight: 1.3,
          mb: 0.5,
        }}
      >
        {data.title || `@${data.citekey}`}
      </Typography>

      {/* Authors + year */}
      {(authorsText || data.year != null) && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            display: 'block',
            mb: 0.5,
          }}
        >
          {authorsText}
          {authorsText && data.year != null
            ? ` (${data.year})`
            : data.year != null
              ? `${data.year}`
              : ''}
        </Typography>
      )}

      {/* Journal */}
      {data.journal && (
        <Typography
          variant="caption"
          sx={{
            color: 'text.secondary',
            fontStyle: 'italic',
            display: 'block',
            mb: 0.5,
          }}
        >
          {data.journal}
        </Typography>
      )}

      {/* Abstract */}
      {hasAbstract && (
        <>
          <Divider sx={{ my: 0.75 }} />
          <Typography
            variant="caption"
            sx={{
              color: 'text.secondary',
              display: 'block',
            }}
          >
            {displayAbstract}
            {needsTruncation && (
              <Link
                component="button"
                variant="caption"
                underline="hover"
                sx={{ ml: 0.5, cursor: 'pointer' }}
                onClick={(e) => {
                  e.preventDefault();
                  setExpanded((prev) => !prev);
                }}
              >
                {expanded ? 'show less' : 'show more'}
              </Link>
            )}
          </Typography>
        </>
      )}

      {/* URL fallback (shown only when no DOI) */}
      {!data.doi && data.url && (
        <Typography variant="caption" sx={{ display: 'block', mt: 0.75 }}>
          <Link
            component="button"
            underline="hover"
            variant="caption"
            onClick={(e) => {
              e.preventDefault();
              void window.electronAPI.shell.openExternal(data.url);
            }}
          >
            {data.url}
          </Link>
        </Typography>
      )}

      {/* DOI link */}
      {data.doi && (
        <Typography variant="caption" sx={{ display: 'block', mt: 0.75 }}>
          <Link
            component="button"
            underline="hover"
            variant="caption"
            onClick={(e) => {
              e.preventDefault();
              void window.electronAPI.shell.openExternal(`https://doi.org/${data.doi}`);
            }}
          >
            doi:{data.doi}
          </Link>
        </Typography>
      )}
    </Paper>
  );
}
