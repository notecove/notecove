/**
 * AdvancedSearchDialog Component
 *
 * Full-featured search dialog with filter builder, sort configuration,
 * live results preview, and "Save as Smart Folder" capability.
 * Replaces SmartFolderDialog for creating/editing smart folders.
 *
 * Entry points:
 *  - "Advanced Search" link in QuickSearchDialog
 *  - Keyboard shortcut (Cmd+Shift+F)
 *  - "Edit" on a smart folder context menu (edit mode)
 */

import { DialogHeader } from '../DialogHeader/DialogHeader';
import { LiveAnnouncement } from '../LiveAnnouncement/LiveAnnouncement';
import { useState, useEffect, useCallback, useRef, type JSX } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Typography,
  CircularProgress,
  Alert,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Chip,
  IconButton,
  Tooltip,
  InputAdornment,
  ToggleButton,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import CloseIcon from '@mui/icons-material/Close';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import PsychologyIcon from '@mui/icons-material/Psychology';
import SaveIcon from '@mui/icons-material/Save';
import type { FilterConfig, SortConfig } from '@notecove/shared';
import { DEFAULT_FILTER_CONFIG, DEFAULT_SORT_CONFIG } from '@notecove/shared';
import { FilterBuilder } from '../SmartFolderDialog/FilterBuilder';
import { SortBuilder } from '../SmartFolderDialog/SortBuilder';
import { SaveAsSmartFolderDialog } from './SaveAsSmartFolderDialog';

interface ResultItem {
  item_type: string;
  id: string;
  title: string;
  sd_id: string;
  slug_prefix?: string;
  state_color?: string;
  [key: string]: unknown;
}

interface AdvancedSearchDialogProps {
  open: boolean;
  onClose: () => void;
  /** Navigate to a note */
  onSelectNote: (noteId: string) => void;
  /** Navigate to a task */
  onSelectTask: (taskId: string) => void;
  /** Active storage directory ID */
  activeSdId: string | undefined;
  /** Edit mode: pre-load from existing smart folder */
  editSmartFolderId?: string | null;
}

const QUERY_DEBOUNCE_MS = 500;
const RESULTS_LIMIT = 50;

export function AdvancedSearchDialog({
  open,
  onClose,
  onSelectNote,
  onSelectTask,
  activeSdId,
  editSmartFolderId,
}: AdvancedSearchDialogProps): JSX.Element | null {
  // Filter & sort state
  const [filter, setFilter] = useState<FilterConfig>({ ...DEFAULT_FILTER_CONFIG });
  const [sort, setSort] = useState<SortConfig>({ ...DEFAULT_SORT_CONFIG });

  // Semantic search toggle
  const [semanticEnabled, setSemanticEnabled] = useState(false);

  // Results state
  const [results, setResults] = useState<ResultItem[]>([]);
  const [resultCount, setResultCount] = useState<number | null>(null);
  const [resultsLoading, setResultsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit mode state
  const [editMode, setEditMode] = useState(false);
  const [editFolderName, setEditFolderName] = useState('');
  const [editFolderSdId, setEditFolderSdId] = useState('');
  const [editLoading, setEditLoading] = useState(false);

  // Save as Smart Folder sub-dialog
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);

  // Debounce ref
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queryVersionRef = useRef(0);

  // Reset state when dialog opens
  useEffect(() => {
    if (!open) return;

    if (editSmartFolderId) {
      // Edit mode: load existing smart folder config
      setEditMode(true);
      setEditLoading(true);
      setError(null);

      void (async () => {
        try {
          const data = await window.electronAPI.smartFolder.get(editSmartFolderId);
          if (!data) {
            setError('Smart folder not found');
            setEditLoading(false);
            return;
          }
          setEditFolderName(data.name);
          setEditFolderSdId(data.sdId);
          setFilter(JSON.parse(data.filterJson) as FilterConfig);
          setSort(JSON.parse(data.sortJson) as SortConfig);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Failed to load smart folder');
        } finally {
          setEditLoading(false);
        }
      })();
    } else {
      // Create/search mode: reset to defaults
      setEditMode(false);
      setEditFolderName('');
      setEditFolderSdId('');
      setFilter({ ...DEFAULT_FILTER_CONFIG });
      setSort({ ...DEFAULT_SORT_CONFIG });
      setResults([]);
      setResultCount(null);
      setError(null);
      setEditLoading(false);
      setSemanticEnabled(false);
    }
  }, [open, editSmartFolderId]);

  // Debounced query execution when filter/sort changes
  const executeQuery = useCallback(async () => {
    const version = ++queryVersionRef.current;
    setResultsLoading(true);
    setError(null);

    try {
      const [queryResults, count] = await Promise.all([
        window.electronAPI.smartFolder.queryDirect(filter, sort, RESULTS_LIMIT),
        window.electronAPI.smartFolder.countDirect(filter, sort),
      ]);

      if (version === queryVersionRef.current) {
        setResults(queryResults as ResultItem[]);
        setResultCount(count);
      }
    } catch (err) {
      if (version === queryVersionRef.current) {
        setError(err instanceof Error ? err.message : 'Query failed');
        setResults([]);
        setResultCount(null);
      }
    } finally {
      if (version === queryVersionRef.current) {
        setResultsLoading(false);
      }
    }
  }, [filter, sort]);

  // Trigger debounced query when filter/sort changes
  useEffect(() => {
    if (!open) return;
    if (editLoading) return;

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      void executeQuery();
    }, QUERY_DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [open, filter, sort, editLoading, executeQuery]);

  // Clean up on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const handleTextSearchChange = useCallback(
    (text: string) => {
      setFilter((prev) => ({
        ...prev,
        textSearch: text || null,
        semanticQuery: semanticEnabled ? text || null : (prev.semanticQuery ?? null),
      }));
    },
    [semanticEnabled]
  );

  const handleSemanticToggle = useCallback(() => {
    setSemanticEnabled((prev) => {
      const next = !prev;
      if (next) {
        // Sync semantic query with current text search
        setFilter((f) => ({ ...f, semanticQuery: f.textSearch }));
      } else {
        // Clear semantic query
        setFilter((f) => ({ ...f, semanticQuery: null }));
      }
      return next;
    });
  }, []);

  const handleClearAll = useCallback(() => {
    setFilter({ ...DEFAULT_FILTER_CONFIG });
    setSort({ ...DEFAULT_SORT_CONFIG });
    setSemanticEnabled(false);
  }, []);

  const handleResultClick = useCallback(
    (item: ResultItem) => {
      if (item.item_type === 'task') {
        onSelectTask(item.id);
      } else {
        onSelectNote(item.id);
      }
      onClose();
    },
    [onSelectNote, onSelectTask, onClose]
  );

  // Save existing smart folder (edit mode)
  const handleSaveExisting = useCallback(async () => {
    if (!editSmartFolderId || !editFolderSdId) return;

    try {
      await window.electronAPI.smartFolder.update(editSmartFolderId, editFolderSdId, {
        filter,
        sort,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    }
  }, [editSmartFolderId, editFolderSdId, filter, sort, onClose]);

  const sdId = editMode ? editFolderSdId : (activeSdId ?? '');

  if (!open) return null;

  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="md"
        fullWidth
        aria-labelledby="advanced-search-dialog-title"
        slotProps={{
          paper: {
            sx: {
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
            },
          },
        }}
      >
        <DialogHeader
          titleId="advanced-search-dialog-title"
          title={editMode ? `Edit: ${editFolderName}` : 'Advanced Search'}
          sx={{ pb: 1 }}
          actions={
            <IconButton onClick={onClose} size="small" aria-label="close">
              <CloseIcon />
            </IconButton>
          }
        />

        <DialogContent
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
            overflow: 'auto',
            pt: 1,
          }}
        >
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          {editLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : (
            <>
              {/* Search Field with Semantic Toggle */}
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                <TextField
                  fullWidth
                  placeholder="Search in title and content..."
                  value={filter.textSearch || ''}
                  onChange={(e) => handleTextSearchChange(e.target.value)}
                  size="small"
                  // Opened by a user action; moving focus to the field is the expected behavior
                  // eslint-disable-next-line jsx-a11y/no-autofocus -- focus moves to the primary field when this dialog/panel opens (WCAG 2.4.3)
                  autoFocus
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <SearchIcon sx={{ color: 'text.secondary' }} />
                        </InputAdornment>
                      ),
                    },
                  }}
                />
                <Tooltip
                  title={semanticEnabled ? 'Disable semantic search' : 'Enable semantic search'}
                >
                  <ToggleButton
                    value="semantic"
                    selected={semanticEnabled}
                    onChange={handleSemanticToggle}
                    size="small"
                    sx={{ px: 1.5 }}
                    aria-label={
                      semanticEnabled ? 'Disable semantic search' : 'Enable semantic search'
                    }
                  >
                    <PsychologyIcon fontSize="small" />
                  </ToggleButton>
                </Tooltip>
              </Box>

              {/* Filter Builder */}
              {sdId && (
                <FilterBuilder value={filter} onChange={setFilter} sdId={sdId} hideTextSearch />
              )}

              {/* Sort Builder */}
              <Box sx={{ mt: 1 }}>
                <Typography variant="subtitle2" component="span" sx={{ mb: 1 }}>
                  Sort
                </Typography>
                <SortBuilder value={sort} onChange={setSort} />
              </Box>

              {/* Results Preview */}
              <Box sx={{ mt: 2 }}>
                <LiveAnnouncement
                  message={
                    resultsLoading || resultCount === null
                      ? ''
                      : resultCount === 0
                        ? 'No results'
                        : `${resultCount} ${resultCount === 1 ? 'result' : 'results'}`
                  }
                />
                <Typography variant="subtitle2" component="span" sx={{ mb: 1 }}>
                  Results{resultCount !== null ? ` (${resultCount} items)` : ''}
                </Typography>

                {resultsLoading ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                    <CircularProgress size={24} />
                  </Box>
                ) : results.length === 0 ? (
                  <Typography
                    variant="body2"
                    sx={{
                      color: 'text.secondary',
                      py: 2,
                      textAlign: 'center',
                    }}
                  >
                    No results match the current filters
                  </Typography>
                ) : (
                  <List
                    dense
                    sx={{
                      maxHeight: 300,
                      overflow: 'auto',
                      border: 1,
                      borderColor: 'divider',
                      borderRadius: 1,
                    }}
                  >
                    {results.map((item) => (
                      // A <ul> may only directly contain <li> elements (axe "list" rule,
                      // WCAG 1.3.1) — ListItemButton alone renders a <div>, so it's wrapped
                      // in a disablePadding ListItem (li) here.
                      <ListItem key={`${item.item_type}-${item.id}`} disablePadding>
                        <ListItemButton onClick={() => handleResultClick(item)} sx={{ py: 0.5 }}>
                          <ListItemIcon sx={{ minWidth: 32 }}>
                            {item.item_type === 'task' ? (
                              <TaskAltIcon fontSize="small" />
                            ) : (
                              <DescriptionOutlinedIcon fontSize="small" />
                            )}
                          </ListItemIcon>
                          <ListItemText
                            primary={item.title || 'Untitled'}
                            slotProps={{
                              primary: {
                                noWrap: true,
                                sx: { fontSize: '0.875rem' },
                              },
                            }}
                          />
                          {item.item_type === 'task' && item.slug_prefix && (
                            <Chip
                              label={item.slug_prefix}
                              size="small"
                              sx={{
                                ml: 1,
                                height: 20,
                                fontSize: '0.7rem',
                                backgroundColor: item.state_color
                                  ? item.state_color + '20'
                                  : undefined,
                                color: item.state_color,
                                fontWeight: 600,
                              }}
                            />
                          )}
                        </ListItemButton>
                      </ListItem>
                    ))}
                  </List>
                )}
              </Box>
            </>
          )}
        </DialogContent>

        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button onClick={handleClearAll} color="inherit" size="small">
            Clear All
          </Button>
          <Box sx={{ flex: 1 }} />
          {editMode ? (
            <>
              <Button onClick={() => setSaveDialogOpen(true)} startIcon={<SaveIcon />} size="small">
                Save as New
              </Button>
              <Button
                onClick={() => void handleSaveExisting()}
                variant="contained"
                size="small"
                data-testid="save-existing-btn"
              >
                Save
              </Button>
            </>
          ) : (
            <Button
              onClick={() => setSaveDialogOpen(true)}
              startIcon={<SaveIcon />}
              variant="contained"
              size="small"
            >
              Save as Smart Folder
            </Button>
          )}
        </DialogActions>
      </Dialog>

      <SaveAsSmartFolderDialog
        open={saveDialogOpen}
        onClose={() => setSaveDialogOpen(false)}
        filter={filter}
        sort={sort}
        defaultSdId={sdId}
      />
    </>
  );
}
