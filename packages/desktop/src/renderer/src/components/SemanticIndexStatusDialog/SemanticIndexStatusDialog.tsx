/**
 * Semantic Index Status Dialog
 *
 * Shows the current state of the semantic embedding index:
 * - Whether semantic search is enabled
 * - How many notes have been embedded vs. total
 * - Section count and model version
 * - Live progress during a bulk re-index run
 * - "Re-index All" button to trigger a full background re-index
 */

import { DialogHeader } from '../DialogHeader/DialogHeader';
import { useState, useEffect, useCallback, type JSX } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  Typography,
  Box,
  LinearProgress,
  Chip,
  Divider,
  Alert,
  CircularProgress,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import RefreshIcon from '@mui/icons-material/Refresh';

interface EmbeddingStats {
  embeddedNoteCount: number;
  totalSectionCount: number;
  modelVersion: string;
}

interface ReindexProgress {
  current: number;
  total: number;
}

interface SemanticIndexStatusDialogProps {
  open: boolean;
  onClose: () => void;
}

export function SemanticIndexStatusDialog({
  open,
  onClose,
}: SemanticIndexStatusDialogProps): JSX.Element | null {
  const [stats, setStats] = useState<EmbeddingStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [semanticEnabled, setSemanticEnabled] = useState<boolean | null>(null);

  const [reindexing, setReindexing] = useState(false);
  const [reindexProgress, setReindexProgress] = useState<ReindexProgress | null>(null);
  const [reindexComplete, setReindexComplete] = useState(false);
  const [reindexDiag, setReindexDiag] = useState<{
    indexed: number;
    errors: number;
    total: number;
    withContent: number;
  } | null>(null);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError(null);
    try {
      const [result, enabledRaw] = await Promise.all([
        window.electronAPI.tools.embeddingStats(),
        window.electronAPI.appState.get('semanticSearchEnabled'),
      ]);
      setStats(result);
      setSemanticEnabled(enabledRaw === 'true');
    } catch (err) {
      setStatsError(err instanceof Error ? err.message : 'Failed to load stats');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  // Load stats when dialog opens; reset progress state
  useEffect(() => {
    if (!open) return;
    setReindexing(false);
    setReindexProgress(null);
    setReindexComplete(false);
    setReindexDiag(null);
    void loadStats();
  }, [open, loadStats]);

  // Subscribe to re-index progress events
  useEffect(() => {
    if (!open) return;

    const unsubProgress = window.electronAPI.tools.onEmbeddingProgress(
      (progress: { current: number; total: number }) => {
        setReindexProgress(progress);
        setReindexing(true);
        setReindexComplete(false);
      }
    );

    const unsubComplete = window.electronAPI.tools.onEmbeddingComplete(() => {
      setReindexing(false);
      setReindexComplete(true);
      // Reload stats to show updated counts
      void loadStats();
    });

    return () => {
      unsubProgress();
      unsubComplete();
    };
  }, [open, loadStats]);

  const handleReindexAll = useCallback(() => {
    setReindexing(true);
    setReindexProgress(null);
    setReindexComplete(false);
    setReindexDiag(null);
    setStatsError(null);
    void window.electronAPI.tools.reindexEmbeddings().then((result) => {
      setReindexDiag({
        indexed: result.indexed,
        errors: result.errors,
        total: result.total,
        withContent: result.withContent,
      });
      if (!result.success && result.error) {
        setStatsError(result.error);
        setReindexing(false);
      }
    });
  }, []);

  const progressPct =
    reindexProgress && reindexProgress.total > 0
      ? (reindexProgress.current / reindexProgress.total) * 100
      : 0;

  if (!open) return null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="semantic-index-status-title"
    >
      <DialogHeader
        titleId="semantic-index-status-title"
        title="Semantic Index Status"
        sx={{ pb: 1 }}
        actions={
          <>
            {!statsLoading && (
              <IconButton size="small" onClick={() => void loadStats()} aria-label="Refresh stats">
                <RefreshIcon fontSize="small" />
              </IconButton>
            )}
            <IconButton size="small" onClick={onClose} aria-label="Close">
              <CloseIcon fontSize="small" />
            </IconButton>
          </>
        }
      />

      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {statsError && (
          <Alert severity="error" onClose={() => setStatsError(null)}>
            {statsError}
          </Alert>
        )}

        {/* Enabled status */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
            }}
          >
            Semantic search:
          </Typography>
          {semanticEnabled === null ? (
            <CircularProgress size={14} />
          ) : (
            <Chip
              label={semanticEnabled ? 'Enabled' : 'Disabled'}
              color={semanticEnabled ? 'success' : 'default'}
              size="small"
            />
          )}
        </Box>

        <Divider />

        {/* Index stats */}
        {statsLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
            <CircularProgress size={24} />
          </Box>
        ) : stats ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Notes indexed:
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 600,
                }}
              >
                {stats.embeddedNoteCount.toLocaleString()}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Total sections:
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 600,
                }}
              >
                {stats.totalSectionCount.toLocaleString()}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                Model:
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  fontFamily: 'monospace',
                  fontSize: '0.8rem',
                }}
              >
                {stats.modelVersion}
              </Typography>
            </Box>
          </Box>
        ) : null}

        {/* Re-index progress */}
        {(reindexing || reindexComplete || reindexDiag) && (
          <>
            <Divider />
            <Box>
              {reindexComplete ? (
                <Alert severity="success" sx={{ py: 0.5 }}>
                  Re-index complete
                  {reindexDiag && (
                    <Typography
                      variant="caption"
                      sx={{
                        display: 'block',
                        mt: 0.5,
                        opacity: 0.8,
                      }}
                    >
                      {reindexDiag.indexed} indexed, {reindexDiag.errors} errors /{' '}
                      {reindexDiag.withContent} with content / {reindexDiag.total} total
                    </Typography>
                  )}
                </Alert>
              ) : !reindexing && reindexDiag ? (
                <Alert severity="info" sx={{ py: 0.5 }}>
                  Re-index finished with 0 documents
                  <Typography
                    variant="caption"
                    sx={{
                      display: 'block',
                      mt: 0.5,
                      opacity: 0.8,
                    }}
                  >
                    {reindexDiag.indexed} indexed, {reindexDiag.errors} errors /{' '}
                    {reindexDiag.withContent} with content / {reindexDiag.total} total
                  </Typography>
                </Alert>
              ) : (
                <>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                    <Typography
                      variant="body2"
                      sx={{
                        color: 'text.secondary',
                      }}
                    >
                      Re-indexing…
                    </Typography>
                    {reindexProgress && (
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {reindexProgress.current} / {reindexProgress.total}
                      </Typography>
                    )}
                  </Box>
                  <LinearProgress
                    variant={reindexProgress ? 'determinate' : 'indeterminate'}
                    value={progressPct}
                  />
                </>
              )}
            </Box>
          </>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={handleReindexAll} disabled={reindexing} variant="outlined" size="small">
          Re-index All
        </Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} size="small">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
