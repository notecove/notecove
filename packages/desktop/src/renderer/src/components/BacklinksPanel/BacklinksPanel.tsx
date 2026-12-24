/**
 * Backlinks Panel Component
 *
 * Displays notes and tasks that link to the current note in a right sidebar.
 * Task backlinks show their project slug prefix colored by state.
 *
 * Also shows a "Similar Items" section powered by semantic embeddings
 * (only visible when semantic search is enabled and the note has been indexed).
 *
 * Each item shows its folder breadcrumb (SD Name / Folder / Subfolder) so notes
 * with non-unique titles (e.g. multiple "Prompt" notes) can be distinguished.
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  Box,
  Typography,
  IconButton,
  Chip,
  CircularProgress,
  Divider,
  Tooltip,
} from '@mui/material';
import {
  Link as LinkIcon,
  Close as CloseIcon,
  AutoAwesome as SimilarIcon,
} from '@mui/icons-material';
import type { BacklinkListItem } from '../../types/electron';
import { useLinkOpenMenu, type LinkTarget } from '../LinkContextMenu';
import { useStorageDirectories } from '../../contexts/StorageDirectoryContext';
import { getFolderPathForNote } from '@notecove/shared';

type SimilarNoteResult = {
  noteId: string;
  title: string;
  sdId: string;
  folderId: string | null;
  heading: string | null;
  distance: number;
  inboundLinkCount: number;
  score: number;
  task?: {
    slug: string;
    stateColor: string;
  };
};

interface BacklinksPanelProps {
  noteId: string | null;
  onClose: () => void;
  onNavigateToNote: (noteId: string) => void;
  onTaskClick: (taskId: string) => void;
}

export const BacklinksPanel: React.FC<BacklinksPanelProps> = ({
  noteId,
  onClose,
  onNavigateToNote,
  onTaskClick,
}) => {
  const [backlinks, setBacklinks] = useState<BacklinkListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [similarNotes, setSimilarNotes] = useState<SimilarNoteResult[]>([]);
  const [similarLoading, setSimilarLoading] = useState(false);

  const { getAllFolders, getSdName } = useStorageDirectories();

  const loadBacklinks = useCallback(
    async (isInitial?: boolean) => {
      if (!noteId) {
        setBacklinks([]);
        setLoading(false);
        return;
      }

      try {
        if (isInitial) setLoading(true);
        const items = await window.electronAPI.link.getBacklinksEnriched(noteId);
        setBacklinks(items);
      } catch (err) {
        console.error('[BacklinksPanel] Failed to load backlinks:', err);
        setBacklinks([]);
      } finally {
        if (isInitial) setLoading(false);
      }
    },
    [noteId]
  );

  const loadSimilarNotes = useCallback(async () => {
    if (!noteId) {
      setSimilarNotes([]);
      return;
    }

    setSimilarLoading(true);
    try {
      const items = await window.electronAPI.link.getSimilarNotes(noteId, 8);
      setSimilarNotes(items);
    } catch (err) {
      // getSimilarNotes returning empty/failing is non-fatal (semantic may be disabled)
      console.debug('[BacklinksPanel] Similar notes unavailable:', err);
      setSimilarNotes([]);
    } finally {
      setSimilarLoading(false);
    }
  }, [noteId]);

  useEffect(() => {
    void loadBacklinks(true);
  }, [loadBacklinks]);

  // Live update: refresh backlinks when notes/tasks elsewhere change, debounced
  // to avoid refetching on every keystroke. Cleanup clears any pending timer so a
  // switch to a different note can't trigger a stale refetch for the old one.
  useEffect(() => {
    let debounceTimeout: NodeJS.Timeout | null = null;
    const debouncedLoadBacklinks = () => {
      if (debounceTimeout) clearTimeout(debounceTimeout);
      debounceTimeout = setTimeout(() => {
        void loadBacklinks();
        debounceTimeout = null;
      }, 500);
    };

    const unsubscribeNote = window.electronAPI.note.onUpdated(() => {
      debouncedLoadBacklinks();
    });
    const unsubscribeTask = window.electronAPI.task.onUpdated(() => {
      debouncedLoadBacklinks();
    });
    const unsubscribeNoteExternal = window.electronAPI.note.onExternalUpdate(() => {
      debouncedLoadBacklinks();
    });

    return () => {
      if (debounceTimeout) clearTimeout(debounceTimeout);
      unsubscribeNote();
      unsubscribeTask();
      unsubscribeNoteExternal();
    };
  }, [loadBacklinks]);

  // Debounce similar-notes query: skip if the note changes again within 300ms.
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadSimilarNotes();
    }, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [loadSimilarNotes]);

  // Right-click on a row: Open / Open in new tab / Open in new window
  const {
    onContextMenu: onLinkContextMenu,
    onKeyDown: onLinkKeyDown,
    menu: linkMenu,
  } = useLinkOpenMenu({
    onOpen: (target) => {
      if (target.kind === 'task') onTaskClick(target.id);
      else onNavigateToNote(target.id);
    },
  });
  // Rows are focusable: Enter/Space activates, ContextMenu key / Shift+F10 opens the menu
  const rowKeyProps = (target: LinkTarget, activate: () => void) => ({
    role: 'button',
    tabIndex: 0,
    'aria-haspopup': 'menu' as const,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        activate();
        return;
      }
      onLinkKeyDown(e, target);
    },
  });
  const rowTarget = (id: string, isTask: boolean): LinkTarget => ({
    kind: isTask ? 'task' : 'note',
    id,
  });

  const handleItemClick = (item: BacklinkListItem) => {
    if (item.task) {
      onTaskClick(item.id);
    } else {
      onNavigateToNote(item.id);
    }
  };

  const folders = getAllFolders();

  const getBreadcrumb = (sdId: string, folderId: string | null): string | null => {
    const sdName = getSdName(sdId);
    return getFolderPathForNote(folderId, sdName, folders);
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  return (
    <Box
      data-testid="backlinks-panel"
      sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}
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
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <LinkIcon sx={{ fontSize: 20, color: 'text.secondary' }} />
          <Typography
            variant="subtitle2"
            sx={{
              fontWeight: 600,
            }}
          >
            Backlinks
          </Typography>
          {backlinks.length > 0 && (
            <Chip label={backlinks.length} size="small" sx={{ height: 20, minWidth: 20 }} />
          )}
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="Close backlinks">
          <CloseIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>

      {/* Scrollable content */}
      <Box sx={{ flex: 1, overflow: 'auto' }}>
        {/* Backlinks list */}
        <Box sx={{ p: 1 }}>
          {backlinks.length === 0 ? (
            <Box sx={{ p: 2, textAlign: 'center' }}>
              <Typography
                variant="body2"
                sx={{
                  color: 'text.secondary',
                }}
              >
                No other notes link to this note.
              </Typography>
            </Box>
          ) : (
            backlinks.map((item) => {
              const breadcrumb = getBreadcrumb(item.sdId, item.folderId);
              return (
                <Box
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  {...rowKeyProps(rowTarget(item.id, !!item.task), () => {
                    handleItemClick(item);
                  })}
                  onContextMenu={(e) => {
                    onLinkContextMenu(e, rowTarget(item.id, !!item.task));
                  }}
                  sx={{
                    p: 1.5,
                    mb: 0.5,
                    borderRadius: 1,
                    cursor: 'pointer',
                    '&:hover': {
                      backgroundColor: 'action.hover',
                    },
                  }}
                >
                  {/* Task slug chip */}
                  {item.task && (
                    <Chip
                      label={item.task.slug}
                      size="small"
                      sx={{
                        height: 18,
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        backgroundColor: item.task.stateColor,
                        color: '#fff',
                        mb: 0.5,
                        mr: 0.5,
                      }}
                    />
                  )}
                  <Typography
                    variant="body2"
                    sx={{
                      fontWeight: 500,
                      display: item.task ? 'inline' : 'block',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.title}
                  </Typography>
                  {breadcrumb && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.disabled',
                        display: 'block',
                        mt: 0.25,
                      }}
                    >
                      {breadcrumb}
                    </Typography>
                  )}
                  {!item.task && item.contentPreview && (
                    <Typography
                      variant="caption"
                      sx={{
                        color: 'text.secondary',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                        mt: 0.25,
                      }}
                    >
                      {item.contentPreview}
                    </Typography>
                  )}
                </Box>
              );
            })
          )}
        </Box>

        {/* Similar Items section — only shown when there are results not already in backlinks */}
        {(() => {
          const backlinkIds = new Set(backlinks.map((b) => b.id));
          // Deduplicate by noteId and title (results are pre-sorted by score desc,
          // so the first occurrence of a noteId/title is the best-scoring one).
          // Also remove: the currently-viewed item, anything already in backlinks.
          const seenIds = new Set<string>();
          if (noteId) seenIds.add(noteId); // exclude the item being viewed
          const seenTitles = new Set<string>();
          const filteredSimilar = similarNotes.filter((s) => {
            if (seenIds.has(s.noteId) || backlinkIds.has(s.noteId)) return false;
            const titleKey = s.title.trim().toLowerCase();
            if (titleKey && seenTitles.has(titleKey)) return false;
            seenIds.add(s.noteId);
            if (titleKey) seenTitles.add(titleKey);
            return true;
          });
          if (!similarLoading && filteredSimilar.length === 0) return null;
          return (
            <>
              <Divider />
              <Box sx={{ p: 1 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.5, py: 1 }}>
                  <SimilarIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
                  <Typography
                    variant="subtitle2"
                    sx={{
                      fontWeight: 600,
                      color: 'text.secondary',
                    }}
                  >
                    Similar Items
                  </Typography>
                </Box>

                {similarLoading ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                    <CircularProgress size={20} />
                  </Box>
                ) : (
                  filteredSimilar.map((item) => {
                    const breadcrumb = getBreadcrumb(item.sdId, item.folderId);
                    return (
                      <Tooltip
                        key={item.noteId}
                        title={
                          item.inboundLinkCount > 0
                            ? `${item.inboundLinkCount} note${item.inboundLinkCount > 1 ? 's' : ''} link here`
                            : undefined
                        }
                        placement="left"
                      >
                        <Box
                          onClick={() =>
                            item.task ? onTaskClick(item.noteId) : onNavigateToNote(item.noteId)
                          }
                          onContextMenu={(e) => {
                            onLinkContextMenu(e, rowTarget(item.noteId, !!item.task));
                          }}
                          {...rowKeyProps(rowTarget(item.noteId, !!item.task), () => {
                            if (item.task) onTaskClick(item.noteId);
                            else onNavigateToNote(item.noteId);
                          })}
                          sx={{
                            p: 1.5,
                            mb: 0.5,
                            borderRadius: 1,
                            cursor: 'pointer',
                            overflow: 'hidden',
                            '&:hover': { backgroundColor: 'action.hover' },
                          }}
                        >
                          {item.task && (
                            <Chip
                              label={item.task.slug}
                              size="small"
                              sx={{
                                height: 18,
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                backgroundColor: item.task.stateColor,
                                color: '#fff',
                                mb: 0.5,
                                mr: 0.5,
                              }}
                            />
                          )}
                          <Typography
                            variant="body2"
                            sx={{
                              fontWeight: 500,
                              display: item.task ? 'inline' : 'block',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              maxWidth: '100%',
                            }}
                          >
                            {item.title || 'Untitled'}
                          </Typography>
                          {breadcrumb && (
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.disabled',
                                display: 'block',
                                mt: 0.25,
                              }}
                            >
                              {breadcrumb}
                            </Typography>
                          )}
                          {item.heading && (
                            <Typography
                              variant="caption"
                              sx={{
                                color: 'text.secondary',
                                display: 'block',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                mt: 0.25,
                              }}
                            >
                              § {item.heading}
                            </Typography>
                          )}
                        </Box>
                      </Tooltip>
                    );
                  })
                )}
              </Box>
            </>
          );
        })()}
      </Box>
      {linkMenu}
    </Box>
  );
};
