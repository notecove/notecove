/**
 * HistoryDiffView
 *
 * Shows a character-level diff between two reconstruction points.
 *
 * Two display modes, toggled by the user:
 *   • Side-by-side (default): textA on the left, textB on the right, with
 *     deleted spans in red and inserted spans in green in their respective panes.
 *   • Inline: a single pane with deletions shown as red strikethrough and
 *     insertions shown as green text.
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
// Inline diff rendering helpers (line-level, markdown-aware)
// ---------------------------------------------------------------------------

interface LineDiffSegment {
  type: 'equal' | 'delete' | 'insert';
  lines: string[];
}

/**
 * Compute a line-level LCS diff between two markdown strings.
 * Returns segments of equal, deleted, and inserted lines.
 */
function computeLineDiff(linesA: string[], linesB: string[]): LineDiffSegment[] {
  const m = linesA.length;
  const n = linesB.length;

  // Build LCS dp table (bottom-up)
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (linesA[i] === linesB[j]) {
        dp[i]![j] = (dp[i + 1]?.[j + 1] ?? 0) + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]?.[j] ?? 0, dp[i]?.[j + 1] ?? 0);
      }
    }
  }

  const segments: LineDiffSegment[] = [];
  const push = (type: LineDiffSegment['type'], line: string): void => {
    const last = segments[segments.length - 1];
    if (last?.type === type) {
      last.lines.push(line);
    } else {
      segments.push({ type, lines: [line] });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m || j < n) {
    if (i < m && j < n && linesA[i] === linesB[j]) {
      push('equal', linesA[i]!);
      i++;
      j++;
    } else if (j < n && (i >= m || (dp[i + 1]?.[j] ?? 0) <= (dp[i]?.[j + 1] ?? 0))) {
      push('insert', linesB[j]!);
      j++;
    } else {
      push('delete', linesA[i]!);
      i++;
    }
  }
  return segments;
}

/**
 * Render inline diff as formatted markdown blocks with colored backgrounds
 * for deleted (red) and inserted (green) lines.
 */
function renderInlineMarkdown(markdownA: string, markdownB: string): React.ReactNode {
  const linesA = markdownA.split('\n');
  const linesB = markdownB.split('\n');
  const segments = computeLineDiff(linesA, linesB);

  return segments.map((seg, idx) => {
    const text = seg.lines.join('\n');
    if (seg.type === 'equal') {
      return (
        <Box key={idx} sx={markdownSx}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        </Box>
      );
    } else if (seg.type === 'delete') {
      return (
        <Box
          key={idx}
          sx={{
            bgcolor: 'rgba(255,0,0,0.08)',
            borderLeft: '3px solid',
            borderColor: '#c00',
            pl: 1.5,
            my: 0.5,
            ...markdownSx,
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        </Box>
      );
    } else {
      return (
        <Box
          key={idx}
          sx={{
            bgcolor: 'rgba(0,180,0,0.08)',
            borderLeft: '3px solid',
            borderColor: '#090',
            pl: 1.5,
            my: 0.5,
            ...markdownSx,
          }}
        >
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
        </Box>
      );
    }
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
        setDiff(result as unknown as DiffResult);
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
            <Typography variant="caption" color="text.secondary" gutterBottom display="block">
              {labelA}
            </Typography>
            <Paper variant="outlined" sx={{ p: 1.5 }}>
              <Box sx={markdownSx}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {diff.markdownA || diff.textA}
                </ReactMarkdown>
              </Box>
            </Paper>
          </Box>

          {/* Side B */}
          <Box data-testid="history-diff-pane-b" sx={{ flex: 1, p: 2, overflow: 'auto' }}>
            <Typography variant="caption" color="text.secondary" gutterBottom display="block">
              {labelB}
            </Typography>
            <Paper variant="outlined" sx={{ p: 1.5 }}>
              <Box sx={markdownSx}>
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {diff.markdownB || diff.textB}
                </ReactMarkdown>
              </Box>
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
          <Typography variant="body2" color="text.secondary">
            No changes between these two points
          </Typography>
        </Box>
      )}
    </Box>
  );
};
