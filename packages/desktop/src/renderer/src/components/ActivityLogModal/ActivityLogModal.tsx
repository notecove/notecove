/**
 * Activity Log Modal
 *
 * Full-window overlay showing the persisted activity event log.
 * Opened via Tools > Advanced > Activity Log.
 */

import { useState, useEffect, useCallback, type JSX } from 'react';
import {
  Box,
  TextField,
  Button,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';

interface ActivityLogModalProps {
  open: boolean;
  onClose: () => void;
}

interface LocalActivityLogFilter {
  type?: string;
  typePattern?: string;
  itemType?: string;
  itemId?: string;
  source?: 'local' | 'sync';
  since?: number;
  until?: number;
  limit?: number;
  offset?: number;
}

interface LocalActivityLogEvent {
  type: string;
  source: 'local' | 'sync';
  timestamp: string;
  item: { type: string; id: string; slug?: string };
  payload?: Record<string, unknown>;
}

interface LocalActivityLogStats {
  totalCount: number;
  byType: Record<string, number>;
  oldestTimestampMs: number | null;
  newestTimestampMs: number | null;
}

export function ActivityLogModal({ open, onClose }: ActivityLogModalProps): JSX.Element | null {
  const [typeFilter, setTypeFilter] = useState('');
  const [events, setEvents] = useState<LocalActivityLogEvent[]>([]);
  const [stats, setStats] = useState<LocalActivityLogStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchEvents = useCallback(async (pattern?: string) => {
    setLoading(true);
    setError(null);
    try {
      const filter: LocalActivityLogFilter = { limit: 200 };
      if (pattern && pattern.trim()) {
        filter.typePattern = pattern.trim();
      }
      const result = await window.electronAPI.activityLog.query(filter);
      setEvents(result.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchStats = useCallback(async () => {
    try {
      const result = await window.electronAPI.activityLog.getStats();
      setStats(result);
    } catch {
      // Stats are non-critical
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchEvents();
      void fetchStats();
    }
  }, [open, fetchEvents, fetchStats]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  const handleSearch = (): void => {
    void fetchEvents(typeFilter);
  };

  const handleKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter') {
      handleSearch();
    }
  };

  if (!open) return null;

  return (
    <Box
      data-testid="activity-log-modal"
      onKeyDown={handleKeyDown}
      sx={{
        position: 'fixed',
        inset: 0,
        zIndex: 1400,
        bgcolor: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Paper
        elevation={8}
        sx={{
          width: '90vw',
          maxWidth: 1000,
          maxHeight: '80vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            px: 2,
            py: 1.5,
            borderBottom: 1,
            borderColor: 'divider',
          }}
        >
          <Typography variant="h6">Activity Log</Typography>
          <IconButton
            onClick={onClose}
            size="small"
            data-testid="activity-log-close-btn"
            aria-label="Close"
          >
            <CloseIcon />
          </IconButton>
        </Box>

        {/* Content */}
        <Box sx={{ flex: 1, overflow: 'auto', p: 2 }}>
          {/* Stats */}
          {stats !== null && (
            <Box
              sx={{ mb: 2, p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}
              data-testid="activity-log-stats"
            >
              <Typography variant="body2">
                Total events: <strong>{stats.totalCount}</strong>
                {stats.oldestTimestampMs !== null && (
                  <> · Oldest: {new Date(stats.oldestTimestampMs).toLocaleDateString()}</>
                )}
                {stats.newestTimestampMs !== null && (
                  <> · Newest: {new Date(stats.newestTimestampMs).toLocaleDateString()}</>
                )}
              </Typography>
            </Box>
          )}

          {/* Filter bar */}
          <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
            <TextField
              size="small"
              placeholder="Type pattern (e.g. note.*, task.created)"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              onKeyDown={handleKeyDown}
              slotProps={{ htmlInput: { 'data-testid': 'activity-log-type-filter' } }}
              sx={{ flex: 1 }}
            />
            <Button
              variant="outlined"
              size="small"
              onClick={handleSearch}
              data-testid="activity-log-search-btn"
              startIcon={<SearchIcon />}
            >
              Search
            </Button>
          </Box>

          {/* Results */}
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress size={32} />
            </Box>
          ) : error ? (
            <Typography color="error" variant="body2">
              {error}
            </Typography>
          ) : events.length === 0 ? (
            <Box
              sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}
              data-testid="activity-log-empty"
            >
              <Typography variant="body2">No events found.</Typography>
            </Box>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Type</TableCell>
                  <TableCell>Item</TableCell>
                  <TableCell>Source</TableCell>
                  <TableCell>Timestamp</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {events.map((event, idx) => (
                  <TableRow key={idx} data-testid="activity-log-event-row">
                    <TableCell>
                      <Typography
                        variant="body2"
                        data-testid="activity-log-event-type"
                        sx={{
                          fontFamily: 'monospace',
                        }}
                      >
                        {event.type}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {event.item?.type}/{event.item?.slug ?? event.item?.id}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      <Chip
                        label={event.source}
                        size="small"
                        color={event.source === 'sync' ? 'warning' : 'success'}
                        variant="outlined"
                      />
                    </TableCell>
                    <TableCell>
                      <Typography
                        variant="body2"
                        sx={{
                          color: 'text.secondary',
                        }}
                      >
                        {new Date(event.timestamp).toLocaleString()}
                      </Typography>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Box>
      </Paper>
    </Box>
  );
}
