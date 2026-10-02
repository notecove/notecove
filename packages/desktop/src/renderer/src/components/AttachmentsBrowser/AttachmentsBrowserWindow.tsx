/**
 * Attachments Browser Window
 *
 * Standalone window for browsing and searching all attachments across storage
 * directories, as a thumbnail grid or a list. Read-only: it never reveals the
 * storage directory structure.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  InputAdornment,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import GridViewIcon from '@mui/icons-material/GridView';
import ViewListIcon from '@mui/icons-material/ViewList';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import type { AttachmentBrowseItem, AttachmentBrowseQuery } from '@notecove/shared';
import { AttachmentThumbnail } from './AttachmentThumbnail';
import { AttachmentActions } from './AttachmentActions';

const PAGE_SIZE = 60;
const SEARCH_DEBOUNCE_MS = 300;

type AttachmentType = AttachmentBrowseItem['type'];
type SortBy = NonNullable<AttachmentBrowseQuery['sortBy']>;
type SortDir = NonNullable<AttachmentBrowseQuery['sortDir']>;
type ViewMode = 'grid' | 'list';

const TYPE_FILTERS: { value: AttachmentType; label: string }[] = [
  { value: 'image', label: 'Images' },
  { value: 'pdf', label: 'PDFs' },
  { value: 'video', label: 'Videos' },
  { value: 'file', label: 'Files' },
];

const SORT_OPTIONS: { value: SortBy; label: string }[] = [
  { value: 'created', label: 'Date' },
  { value: 'name', label: 'Name' },
  { value: 'size', label: 'Size' },
  { value: 'type', label: 'Type' },
];

interface SDOption {
  id: string;
  name: string;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString();
}

const itemKey = (item: AttachmentBrowseItem): string => `${item.sdId}:${item.id}`;

export const AttachmentsBrowserWindow: React.FC = () => {
  const [items, setItems] = useState<AttachmentBrowseItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<ViewMode>('grid');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [types, setTypes] = useState<AttachmentType[]>([]);
  const [sdId, setSdId] = useState('');
  const [sortBy, setSortBy] = useState<SortBy>('created');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [sds, setSds] = useState<SDOption[]>([]);

  // Only the most recent request may update state
  const requestId = useRef(0);

  const buildQuery = useCallback(
    (offset: number): AttachmentBrowseQuery => ({
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(types.length > 0 ? { types } : {}),
      ...(sdId ? { sdId } : {}),
      sortBy,
      sortDir,
      limit: PAGE_SIZE,
      offset,
    }),
    [search, types, sdId, sortBy, sortDir]
  );

  // Debounce the search box
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [searchInput]);

  // Storage directory choices for the filter
  useEffect(() => {
    void window.electronAPI.sd
      .list()
      .then((list) => {
        setSds(list.map((sd) => ({ id: sd.id, name: sd.name })));
      })
      .catch((err: unknown) => {
        console.error('[AttachmentsBrowser] Failed to list storage directories:', err);
      });
  }, []);

  // (Re)load the first page whenever the query changes
  useEffect(() => {
    const id = ++requestId.current;
    window.electronAPI.attachmentBrowser
      .search(buildQuery(0))
      .then((result) => {
        if (id !== requestId.current) return;
        setItems(result.items);
        setTotal(result.total);
        setError(null);
      })
      .catch((err: unknown) => {
        console.error('[AttachmentsBrowser] Failed to load attachments:', err);
        if (id === requestId.current) setError('Failed to load attachments');
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [buildQuery]);

  const loadMore = useCallback(() => {
    if (loadingMore) return;
    const id = requestId.current;
    setLoadingMore(true);
    window.electronAPI.attachmentBrowser
      .search(buildQuery(items.length))
      .then((result) => {
        if (id !== requestId.current) return;
        setItems((prev) => [...prev, ...result.items]);
        setTotal(result.total);
      })
      .catch((err: unknown) => {
        console.error('[AttachmentsBrowser] Failed to load more attachments:', err);
        if (id === requestId.current) setError('Failed to load attachments');
      })
      .finally(() => {
        setLoadingMore(false);
      });
  }, [buildQuery, items.length, loadingMore]);

  // Auto-load the next page when the end of the list scrolls into view
  const sentinelRef = useRef<HTMLDivElement>(null);
  const hasMore = items.length < total;
  useEffect(() => {
    const el = sentinelRef.current;
    if (!hasMore || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [hasMore, loadMore]);

  const renderBody = (): React.ReactNode => {
    if (loading) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
          <CircularProgress />
        </Box>
      );
    }
    if (error) {
      return <Alert severity="error">{error}</Alert>;
    }
    if (items.length === 0) {
      return (
        <Box sx={{ p: 4 }}>
          <Typography color="text.secondary">
            {search.trim() ? 'No attachments match your search' : 'No attachments found'}
          </Typography>
        </Box>
      );
    }
    return (
      <>
        {view === 'grid' ? (
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))',
              gap: 2,
              p: 2,
            }}
          >
            {items.map((item) => (
              <Box
                key={itemKey(item)}
                data-testid="attachment-card"
                sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}
              >
                <AttachmentThumbnail item={item} height={120} />
                <Typography variant="body2" noWrap title={item.filename}>
                  {item.filename}
                </Typography>
                <Box
                  sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {item.sdName} · {formatSize(item.size)}
                  </Typography>
                  <AttachmentActions item={item} />
                </Box>
              </Box>
            ))}
          </Box>
        ) : (
          <Box sx={{ py: 1 }}>
            {items.map((item) => (
              <Box
                key={itemKey(item)}
                data-testid="attachment-row"
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 2,
                  px: 2,
                  py: 0.5,
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <AttachmentThumbnail item={item} height={40} width={40} />
                <Box sx={{ flex: 2, minWidth: 0 }}>
                  <Typography variant="body2" noWrap title={item.filename}>
                    {item.filename}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {item.ownerTitle ?? 'Unknown owner'}
                  </Typography>
                </Box>
                <Typography variant="body2" sx={{ flex: 1 }} noWrap>
                  {item.sdName}
                </Typography>
                <Typography variant="body2" sx={{ width: 60 }}>
                  {item.type}
                </Typography>
                <Typography variant="body2" sx={{ width: 80, textAlign: 'right' }}>
                  {formatSize(item.size)}
                </Typography>
                <Typography variant="body2" sx={{ width: 90, textAlign: 'right' }}>
                  {formatDate(item.created)}
                </Typography>
                <AttachmentActions item={item} />
              </Box>
            ))}
          </Box>
        )}
        {hasMore && (
          <Box ref={sentinelRef} sx={{ display: 'flex', justifyContent: 'center', p: 2 }}>
            <Button onClick={loadMore} disabled={loadingMore}>
              Load more
            </Button>
          </Box>
        )}
      </>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 1.5,
          p: 1.5,
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <TextField
          size="small"
          placeholder="Search attachments"
          value={searchInput}
          onChange={(e) => {
            setSearchInput(e.target.value);
          }}
          sx={{ minWidth: 240, flex: 1 }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
        />
        <ToggleButtonGroup
          size="small"
          value={types}
          onChange={(_e, value: AttachmentType[]) => {
            setTypes(value);
          }}
          aria-label="Filter by type"
        >
          {TYPE_FILTERS.map((f) => (
            <ToggleButton key={f.value} value={f.value} aria-label={f.label}>
              {f.label}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <TextField
          select
          size="small"
          label="Storage directory"
          value={sdId}
          onChange={(e) => {
            setSdId(e.target.value);
          }}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          sx={{ minWidth: 180 }}
        >
          <option value="">All</option>
          {sds.map((sd) => (
            <option key={sd.id} value={sd.id}>
              {sd.name}
            </option>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Sort by"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as SortBy);
          }}
          slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
          sx={{ minWidth: 110 }}
        >
          {SORT_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </TextField>
        <Tooltip title={sortDir === 'desc' ? 'Sort ascending' : 'Sort descending'}>
          <IconButton
            size="small"
            aria-label={sortDir === 'desc' ? 'Sort ascending' : 'Sort descending'}
            onClick={() => {
              setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
            }}
          >
            {sortDir === 'desc' ? <ArrowDownwardIcon /> : <ArrowUpwardIcon />}
          </IconButton>
        </Tooltip>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={view}
          onChange={(_e, value: ViewMode | null) => {
            if (value) setView(value);
          }}
        >
          <ToggleButton value="grid" aria-label="Grid view">
            <GridViewIcon fontSize="small" />
          </ToggleButton>
          <ToggleButton value="list" aria-label="List view">
            <ViewListIcon fontSize="small" />
          </ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {!loading && !error && total > 0 && (
        <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1 }}>
          {total} {total === 1 ? 'attachment' : 'attachments'}
        </Typography>
      )}
      <Box sx={{ flex: 1, overflow: 'auto' }} data-testid="attachments-browser">
        {renderBody()}
      </Box>
    </Box>
  );
};
