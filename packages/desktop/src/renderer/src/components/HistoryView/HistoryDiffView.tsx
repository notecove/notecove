/**
 * HistoryDiffView
 *
 * Shows a diff between two reconstruction points with word-level highlighting.
 *
 * Two display modes, toggled by the user:
 *   • Side-by-side (default): textA on the left, textB on the right, with
 *     deleted spans in red and inserted spans in green in their respective panes.
 *   • Inline: a single pane showing line-level diffs with word-level highlighting
 *     for modified lines (adjacent delete→insert pairs). Markdown formatting is
 *     preserved via rehype-raw HTML span injection.
 *
 * The diff data is fetched via `history:computeDiff`.
 */

import React, { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Typography,
  ToggleButtonGroup,
  ToggleButton,
  CircularProgress,
  Alert,
  Paper,
  Tooltip,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';
import ViewStreamIcon from '@mui/icons-material/ViewStream';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeRaw from 'rehype-raw';
import { computeLineDiff, enrichDiffSegments, type EnrichedDiffSegment } from './inline-diff-utils';

interface DiffHunk {
  type: 'insert' | 'delete';
  text: string;
}

interface DiffResult {
  textA: string;
  textB: string;
  markdownA: string;
  markdownB: string;
  hunks: DiffHunk[];
}

interface ReconstructionPoint {
  timestamp: number;
}

interface HistoryDiffViewProps {
  noteId: string;
  pointA: ReconstructionPoint;
  pointB: ReconstructionPoint;
  labelA?: string;
  labelB?: string;
  onBack?: () => void;
}

// ---------------------------------------------------------------------------
// Inline diff rendering helpers (word-level, markdown-aware)
// ---------------------------------------------------------------------------

/**
 * Escape HTML special characters in text to prevent injection issues
 * when we inject our own span tags into markdown.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Build markdown string with injected HTML spans for word-level diffs.
 * For 'modified' segments, wraps changed words in colored spans.
 * For other segments, returns the original markdown lines.
 */
function buildAnnotatedMarkdown(
  seg: EnrichedDiffSegment
): { markdown: string; bgStyle?: object } | null {
  switch (seg.kind) {
    case 'equal':
      return { markdown: seg.lines.join('\n') };
    case 'delete':
      return {
        markdown: seg.lines.join('\n'),
        bgStyle: {
          bgcolor: 'rgba(255,0,0,0.08)',
          borderLeft: '3px solid',
          borderColor: '#c00',
          pl: 1.5,
          my: 0.5,
        },
      };
    case 'insert':
      return {
        markdown: seg.lines.join('\n'),
        bgStyle: {
          bgcolor: 'rgba(0,180,0,0.08)',
          borderLeft: '3px solid',
          borderColor: '#090',
          pl: 1.5,
          my: 0.5,
        },
      };
    case 'modified': {
      const parts = seg.tokens.map((token) => {
        const escaped = escapeHtml(token.text);
        switch (token.type) {
          case 'delete':
            return `<span class="diff-delete">${escaped}</span>`;
          case 'insert':
            return `<span class="diff-insert">${escaped}</span>`;
          default:
            return escaped;
        }
      });
      return {
        markdown: parts.join(''),
        bgStyle: {
          bgcolor: 'rgba(255,165,0,0.06)',
          borderLeft: '3px solid',
          borderColor: '#e68a00',
          pl: 1.5,
          my: 0.5,
        },
      };
    }
  }
}

/**
 * Compute enriched diff segments from two markdown strings.
 */
function computeEnrichedDiff(markdownA: string, markdownB: string): EnrichedDiffSegment[] {
  const linesA = markdownA.split('\n');
  const linesB = markdownB.split('\n');
  return enrichDiffSegments(computeLineDiff(linesA, linesB));
}

/**
 * Render inline diff with word-level highlighting for modified lines.
 * Uses enrichDiffSegments to pair adjacent delete+insert into modified segments,
 * then injects HTML spans and renders through ReactMarkdown with rehype-raw.
 */
function renderInlineMarkdown(markdownA: string, markdownB: string): React.ReactNode {
  const enriched = computeEnrichedDiff(markdownA, markdownB);

  return enriched.map((seg, idx) => {
    const built = buildAnnotatedMarkdown(seg);
    if (!built) return null;
    const { markdown, bgStyle } = built;
    return (
      <Box key={idx} sx={{ ...markdownSx, ...diffSpanSx, ...bgStyle }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
          {markdown}
        </ReactMarkdown>
      </Box>
    );
  });
}

/**
 * Build annotated markdown for one side of a side-by-side diff.
 * For 'modified' segments, shows only the relevant side's text with
 * changed words highlighted.
 *
 * @param side - 'a' for the "before" pane (shows deletions), 'b' for "after" (shows insertions)
 */
function buildSideAnnotatedMarkdown(
  seg: EnrichedDiffSegment,
  side: 'a' | 'b'
): { markdown: string; bgStyle?: object } | null {
  switch (seg.kind) {
    case 'equal':
      return { markdown: seg.lines.join('\n') };
    case 'delete':
      if (side === 'b') return null; // pane B doesn't show pure deletions
      return {
        markdown: seg.lines.join('\n'),
        bgStyle: {
          bgcolor: 'rgba(255,0,0,0.08)',
          borderLeft: '3px solid',
          borderColor: '#c00',
          pl: 1.5,
          my: 0.5,
        },
      };
    case 'insert':
      if (side === 'a') return null; // pane A doesn't show pure insertions
      return {
        markdown: seg.lines.join('\n'),
        bgStyle: {
          bgcolor: 'rgba(0,180,0,0.08)',
          borderLeft: '3px solid',
          borderColor: '#090',
          pl: 1.5,
          my: 0.5,
        },
      };
    case 'modified': {
      const highlightType = side === 'a' ? 'delete' : 'insert';
      const parts = seg.tokens
        .filter((token) => token.type === 'equal' || token.type === highlightType)
        .map((token) => {
          const escaped = escapeHtml(token.text);
          if (token.type === highlightType) {
            const cls = side === 'a' ? 'diff-delete' : 'diff-insert';
            return `<span class="${cls}">${escaped}</span>`;
          }
          return escaped;
        });
      return {
        markdown: parts.join(''),
        bgStyle: {
          bgcolor: side === 'a' ? 'rgba(255,0,0,0.04)' : 'rgba(0,180,0,0.04)',
          borderLeft: '3px solid',
          borderColor: side === 'a' ? '#c00' : '#090',
          pl: 1.5,
          my: 0.5,
        },
      };
    }
  }
}

/**
 * Render one side of a side-by-side diff with word-level highlighting.
 */
function renderSideBySideMarkdown(
  markdownA: string,
  markdownB: string,
  side: 'a' | 'b'
): React.ReactNode {
  const enriched = computeEnrichedDiff(markdownA, markdownB);

  return enriched.map((seg, idx) => {
    const built = buildSideAnnotatedMarkdown(seg, side);
    if (!built) return null;
    const { markdown, bgStyle } = built;
    return (
      <Box key={idx} sx={{ ...markdownSx, ...diffSpanSx, ...bgStyle }}>
        <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]}>
          {markdown}
        </ReactMarkdown>
      </Box>
    );
  });
}

// ---------------------------------------------------------------------------
// Shared markdown styles (same as HistoryPreviewPane)
// ---------------------------------------------------------------------------

const markdownSx = {
  '& h1': { fontSize: '1.5rem', fontWeight: 700, mb: 1, mt: 0 },
  '& h2': { fontSize: '1.25rem', fontWeight: 700, mb: 0.75, mt: 1.5 },
  '& h3': { fontSize: '1.1rem', fontWeight: 600, mb: 0.5, mt: 1 },
  '& h4,& h5,& h6': { fontWeight: 600, mb: 0.5, mt: 1 },
  '& p': { mb: 1, mt: 0, lineHeight: 1.6 },
  '& ul,& ol': { pl: 2.5, mb: 1 },
  '& li': { mb: 0.25 },
  '& strong': { fontWeight: 700 },
  '& em': { fontStyle: 'italic' },
  '& code': {
    fontFamily: 'monospace',
    bgcolor: 'action.hover',
    px: 0.5,
    borderRadius: 0.5,
    fontSize: '0.85em',
  },
  '& pre': { bgcolor: 'action.hover', p: 1.5, borderRadius: 1, overflow: 'auto', mb: 1 },
  '& blockquote': {
    borderLeft: '3px solid',
    borderColor: 'divider',
    pl: 1.5,
    ml: 0,
    color: 'text.secondary',
  },
  '& input[type="checkbox"]': { mr: 0.5 },
};

const diffSpanSx = {
  '& .diff-delete': {
    bgcolor: 'rgba(255,0,0,0.15)',
    color: '#c00',
    textDecoration: 'line-through',
    borderRadius: '2px',
    px: '2px',
  },
  '& .diff-insert': {
    bgcolor: 'rgba(0,180,0,0.15)',
    color: '#090',
    borderRadius: '2px',
    px: '2px',
  },
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export const HistoryDiffView: React.FC<HistoryDiffViewProps> = ({
  noteId,
  pointA,
  pointB,
  labelA = 'Earlier version',
  labelB = 'Later version',
  onBack,
}) => {
  const [diff, setDiff] = useState<DiffResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'side-by-side' | 'inline'>('side-by-side');

  useEffect(() => {
    const loadDiff = async (): Promise<void> => {
      setLoading(true);
      setError(null);
      setDiff(null);
      try {
        const result = await window.electronAPI.history.computeDiff(noteId, pointA, pointB);
        setDiff(result);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to compute diff');
      } finally {
        setLoading(false);
      }
    };
    void loadDiff();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally depend on .timestamp fields only
  }, [noteId, pointA.timestamp, pointB.timestamp]);

  return (
    <Box
      data-testid="history-diff-view"
      sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
    >
      {/* Toolbar */}
      <Box
        sx={{
          px: 2,
          py: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          borderBottom: 1,
          borderColor: 'divider',
          flexShrink: 0,
        }}
      >
        {onBack && (
          <Button
            size="small"
            startIcon={<ArrowBackIcon fontSize="small" />}
            onClick={onBack}
            sx={{ mr: 1 }}
          >
            Back
          </Button>
        )}
        <Typography variant="subtitle2" sx={{ flex: 1 }}>
          {labelA} → {labelB}
        </Typography>
        <ToggleButtonGroup
          value={mode}
          exclusive
          size="small"
          onChange={(_e, val) => {
            if (val) setMode(val as 'side-by-side' | 'inline');
          }}
          aria-label="diff display mode"
        >
          <ToggleButton
            value="side-by-side"
            data-testid="history-diff-sidebyside-toggle"
            aria-label="side by side"
          >
            <Tooltip title="Side-by-side">
              <ViewColumnIcon fontSize="small" />
            </Tooltip>
          </ToggleButton>
          <ToggleButton
            value="inline"
            data-testid="history-diff-inline-toggle"
            aria-label="inline diff"
          >
            <Tooltip title="Inline">
              <ViewStreamIcon fontSize="small" />
            </Tooltip>
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>

      {/* Body */}
      {loading && (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CircularProgress />
        </Box>
      )}

      {error && (
        <Box sx={{ p: 2 }}>
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        </Box>
      )}

      {diff && !loading && mode === 'side-by-side' && (
        <Box sx={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
          {/* Side A */}
          <Box
            data-testid="history-diff-pane-a"
            sx={{
              flex: 1,
              p: 2,
              overflow: 'auto',
              borderRight: 1,
              borderColor: 'divider',
            }}
          >
            <Typography
              variant="caption"
              gutterBottom
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}
            >
              {labelA}
            </Typography>
            <Paper variant="outlined" sx={{ p: 1.5 }}>
              {renderSideBySideMarkdown(
                diff.markdownA || diff.textA,
                diff.markdownB || diff.textB,
                'a'
              )}
            </Paper>
          </Box>

          {/* Side B */}
          <Box data-testid="history-diff-pane-b" sx={{ flex: 1, p: 2, overflow: 'auto' }}>
            <Typography
              variant="caption"
              gutterBottom
              sx={{
                color: 'text.secondary',
                display: 'block',
              }}
            >
              {labelB}
            </Typography>
            <Paper variant="outlined" sx={{ p: 1.5 }}>
              {renderSideBySideMarkdown(
                diff.markdownA || diff.textA,
                diff.markdownB || diff.textB,
                'b'
              )}
            </Paper>
          </Box>
        </Box>
      )}

      {diff && !loading && mode === 'inline' && (
        <Box data-testid="history-diff-inline-view" sx={{ flex: 1, p: 2, overflow: 'auto' }}>
          <Paper variant="outlined" sx={{ p: 1.5 }}>
            {renderInlineMarkdown(diff.markdownA || diff.textA, diff.markdownB || diff.textB)}
          </Paper>
        </Box>
      )}

      {diff && !loading && diff.hunks.length === 0 && (
        <Box sx={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            No changes between these two points
          </Typography>
        </Box>
      )}
    </Box>
  );
};
