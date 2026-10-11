/**
 * Note Breadcrumb Component
 *
 * Displays the full path to the current note: SD Name / Folder / Path / Note Title
 */

import React, { useEffect, useState, useCallback } from 'react';
import { Box, Skeleton, Typography, IconButton, Tooltip } from '@mui/material';
import { formatNoteIdLinkSyntax } from '@notecove/shared';
import {
  ArrowBack as ArrowBackIcon,
  ArrowForward as ArrowForwardIcon,
  Home as HomeIcon,
  ChevronRight as ChevronRightIcon,
  PushPin as PushPinIcon,
  PushPinOutlined as PushPinOutlinedIcon,
  Toc as TocIcon,
  ContentCopy as ContentCopyIcon,
  Link as LinkIcon,
  DeleteOutlined as DeleteOutlinedIcon,
} from '@mui/icons-material';
import { EmojiText } from '../EmojiText/EmojiText';
import { IS_MINIMAL_WINDOW, IS_POOLED_WINDOW } from '../../hooks/useWindowMode';
import { useOutlineTocSettings } from '../../contexts/OutlineTocSettingsContext';
import { DeleteNoteDialog } from '../NotesListPanel/NotesListPanelDialogs';

interface NoteBreadcrumbProps {
  noteId: string | null;
  noteTitle?: string | null | undefined;
  noteFolderId?: string | null | undefined;
  noteSdId?: string | null | undefined;
  /** Whether the note is in Recently Deleted (the delete button is hidden for such notes) */
  isNoteDeleted?: boolean | undefined;
  /** Whether the back button should be enabled */
  canGoBack?: boolean | undefined;
  /** Whether the forward button should be enabled */
  canGoForward?: boolean | undefined;
  /** Called when the user clicks the back button */
  onGoBack?: (() => void) | undefined;
  /** Called when the user clicks the forward button */
  onGoForward?: (() => void) | undefined;
}

interface FolderInfo {
  id: string;
  name: string;
  parentId: string | null;
}

export const NoteBreadcrumb: React.FC<NoteBreadcrumbProps> = ({
  noteId,
  noteTitle,
  noteFolderId,
  noteSdId,
  isNoteDeleted = false,
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
}) => {
  const [sdName, setSdName] = useState<string>('');
  const [folderPath, setFolderPath] = useState<{ name: string; id: string }[]>([]);
  const [pinned, setPinned] = useState<boolean>(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const { outlineTocVisible, setOutlineTocVisible } = useOutlineTocSettings();

  // Fetch SD name
  useEffect(() => {
    if (!noteSdId) {
      setSdName('');
      return;
    }

    void (async () => {
      try {
        const allSds = await window.electronAPI.sd.list();
        const sd = allSds.find((s) => s.id === noteSdId);
        setSdName(sd?.name || '');
      } catch (err) {
        console.error('[NoteBreadcrumb] Failed to fetch SD name:', err);
        setSdName('');
      }
    })();
  }, [noteSdId]);

  // Build folder path (and rebuild when a folder is renamed, moved, deleted, etc.)
  useEffect(() => {
    if (!noteFolderId || !noteSdId) {
      setFolderPath([]);
      return;
    }

    let isActive = true;
    // Only the most recent fetch may write state; an older one can resolve last
    let latestRequest = 0;

    const buildPath = async (): Promise<void> => {
      const request = ++latestRequest;
      const isCurrent = (): boolean => isActive && request === latestRequest;
      try {
        // Fetch all folders for this SD
        const folders = await window.electronAPI.folder.list(noteSdId);

        // Build path from folderId up to root
        const path: { name: string; id: string }[] = [];
        let currentId: string | null = noteFolderId;

        while (currentId) {
          const folder = folders.find((f: FolderInfo) => f.id === currentId);
          if (!folder) break;

          path.unshift({ name: folder.name, id: folder.id });
          currentId = folder.parentId;
        }

        if (isCurrent()) setFolderPath(path);
      } catch (err) {
        console.error('[NoteBreadcrumb] Failed to build folder path:', err);
        if (isCurrent()) setFolderPath([]);
      }
    };

    void buildPath();
    const unsubscribe = window.electronAPI.folder.onUpdated(() => {
      void buildPath();
    });

    return () => {
      isActive = false;
      unsubscribe();
    };
  }, [noteFolderId, noteSdId]);

  // Fetch pinned state and subscribe to changes
  useEffect(() => {
    if (!noteId) {
      setPinned(false);
      return;
    }

    let isActive = true;

    void (async () => {
      try {
        const metadata = await window.electronAPI.note.getMetadata(noteId);
        if (isActive) {
          setPinned(metadata.pinned);
        }
      } catch (err) {
        console.error('[NoteBreadcrumb] Failed to fetch pinned state:', err);
      }
    })();

    const cleanupPinned = window.electronAPI.note.onPinned(
      (data: { noteId: string; pinned: boolean }) => {
        if (data.noteId === noteId && isActive) {
          setPinned(data.pinned);
        }
      }
    );

    return () => {
      isActive = false;
      cleanupPinned();
    };
  }, [noteId]);

  const handleCopy = useCallback((text: string, what: string) => {
    navigator.clipboard.writeText(text).catch((err: unknown) => {
      console.error(`[NoteBreadcrumb] Failed to copy ${what}:`, err);
    });
  }, []);

  const handleCopyNoteId = useCallback(() => {
    if (!noteId) return;
    handleCopy(noteId, 'note ID');
  }, [noteId, handleCopy]);

  // Bare [[noteId|title]] form (not the [[N:..]] alias)
  const handleCopyNoteLink = useCallback(() => {
    if (!noteId) return;
    handleCopy(formatNoteIdLinkSyntax(noteId, noteTitle || 'Untitled'), 'note link');
  }, [noteId, noteTitle, handleCopy]);

  const handleTogglePin = useCallback(() => {
    if (!noteId) return;
    window.electronAPI.note.togglePin(noteId).catch((err: unknown) => {
      console.error('[NoteBreadcrumb] Failed to toggle pin:', err);
    });
  }, [noteId]);

  // Selecting the next note (or closing a minimal window) after the delete is handled by
  // useSelectionState's note:deleted listener, so this only issues the delete.
  const handleConfirmDelete = useCallback(() => {
    setDeleteDialogOpen(false);
    if (!noteId) return;
    window.electronAPI.note.delete(noteId).catch((err: unknown) => {
      console.error('[NoteBreadcrumb] Failed to delete note:', err);
    });
  }, [noteId]);

  // Handle View > Outline menu command (Cmd+Shift+O / Ctrl+Shift+O)
  useEffect(() => {
    const cleanup = window.electronAPI.menu.onToggleOutline(() => {
      setOutlineTocVisible(!outlineTocVisible);
    });
    return cleanup;
  }, [outlineTocVisible, setOutlineTocVisible]);

  // Don't render if no note is selected — except in minimal/pooled windows where the
  // breadcrumb bar should always be present. In those contexts noteId can be transiently
  // null (pool window waiting for window:configure, or brief state commit race), so we
  // show a skeleton rather than hiding the bar entirely.
  if (!noteId) {
    if (IS_MINIMAL_WINDOW || IS_POOLED_WINDOW) {
      return (
        <Box
          data-testid="note-breadcrumb"
          sx={{
            display: 'flex',
            alignItems: 'center',
            px: 2,
            py: 1,
            borderBottom: 1,
            borderColor: 'divider',
            backgroundColor: 'background.paper',
            minHeight: 40,
            flexShrink: 0,
            position: 'sticky',
            top: 0,
            zIndex: 2,
          }}
        >
          {/* Back/Forward navigation buttons — always leftmost */}
          <Tooltip title="Go Back">
            <span>
              <IconButton
                size="small"
                onClick={onGoBack}
                disabled={!canGoBack}
                aria-label="Go Back"
                data-testid="nav-back-button"
                sx={{ mr: 0.25 }}
              >
                <ArrowBackIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title="Go Forward">
            <span>
              <IconButton
                size="small"
                onClick={onGoForward}
                disabled={!canGoForward}
                aria-label="Go Forward"
                data-testid="nav-forward-button"
                sx={{ mr: 0.5 }}
              >
                <ArrowForwardIcon sx={{ fontSize: 16 }} />
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={outlineTocVisible ? 'Hide outline' : 'Show outline'}>
            <IconButton
              size="small"
              onClick={() => setOutlineTocVisible(!outlineTocVisible)}
              color={outlineTocVisible ? 'primary' : 'default'}
              aria-label={outlineTocVisible ? 'Hide outline' : 'Show outline'}
              sx={{ mr: 0.5 }}
            >
              <TocIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <Skeleton
            data-testid="breadcrumb-skeleton"
            variant="text"
            width={200}
            height={20}
            sx={{ borderRadius: 1 }}
          />
        </Box>
      );
    }
    return null;
  }

  // Show skeleton while metadata (sdId) is still loading
  const isLoading = noteSdId === undefined;

  return (
    <Box
      data-testid="note-breadcrumb"
      sx={{
        display: 'flex',
        alignItems: 'center',
        px: 2,
        py: 1,
        borderBottom: 1,
        borderColor: 'divider',
        backgroundColor: 'background.paper',
        minHeight: 40,
        flexShrink: 0,
        position: 'sticky',
        top: 0,
        zIndex: 2,
      }}
    >
      {/* Back/Forward navigation buttons — always leftmost */}
      <Tooltip title="Go Back">
        <span>
          <IconButton
            size="small"
            onClick={onGoBack}
            disabled={!canGoBack}
            aria-label="Go Back"
            data-testid="nav-back-button"
            sx={{ mr: 0.25 }}
          >
            <ArrowBackIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="Go Forward">
        <span>
          <IconButton
            size="small"
            onClick={onGoForward}
            disabled={!canGoForward}
            aria-label="Go Forward"
            data-testid="nav-forward-button"
            sx={{ mr: 0.5 }}
          >
            <ArrowForwardIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </span>
      </Tooltip>

      {/* Outline toggle — always on the left so it's near the panel it controls */}
      <Tooltip title={outlineTocVisible ? 'Hide outline' : 'Show outline'}>
        <IconButton
          size="small"
          onClick={() => setOutlineTocVisible(!outlineTocVisible)}
          color={outlineTocVisible ? 'primary' : 'default'}
          aria-label={outlineTocVisible ? 'Hide outline' : 'Show outline'}
          sx={{ mr: 0.5 }}
        >
          <TocIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>

      {isLoading && (
        <Skeleton
          data-testid="breadcrumb-skeleton"
          variant="text"
          width={200}
          height={20}
          sx={{ borderRadius: 1 }}
        />
      )}

      {/* SD Name */}
      {!isLoading && sdName && (
        <>
          <HomeIcon sx={{ fontSize: 16, mr: 0.5, color: 'text.secondary' }} />
          <Typography
            variant="body2"
            sx={{
              color: 'text.secondary',
              fontSize: '0.813rem',
              whiteSpace: 'nowrap',
            }}
          >
            {sdName}
          </Typography>
        </>
      )}

      {/* Folder Path */}
      {!isLoading &&
        folderPath.map((folder) => (
          <React.Fragment key={folder.id}>
            <ChevronRightIcon sx={{ fontSize: 16, mx: 0.5, color: 'text.disabled' }} />
            <Typography
              variant="body2"
              onClick={
                IS_MINIMAL_WINDOW
                  ? undefined
                  : () => {
                      void window.electronAPI.folder.emitSelected(folder.id);
                    }
              }
              sx={{
                color: 'text.secondary',
                fontSize: '0.813rem',
                whiteSpace: 'nowrap',
                ...(IS_MINIMAL_WINDOW
                  ? {}
                  : { cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }),
              }}
            >
              {folder.name}
            </Typography>
          </React.Fragment>
        ))}

      {/* Note Title */}
      {!isLoading && noteTitle && (
        <>
          <ChevronRightIcon sx={{ fontSize: 16, mx: 0.5, color: 'text.disabled' }} />
          <Typography
            variant="body2"
            component="span"
            sx={{
              color: 'text.primary',
              fontSize: '0.813rem',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            <EmojiText text={noteTitle} />
          </Typography>
        </>
      )}

      {/* Spacer */}
      <Box sx={{ flex: 1 }} />

      {/* Copy note ID / link */}
      <Tooltip title="Copy note ID">
        <IconButton size="small" onClick={handleCopyNoteId} aria-label="Copy note ID">
          <ContentCopyIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
      <Tooltip title="Copy note link">
        <IconButton size="small" onClick={handleCopyNoteLink} aria-label="Copy note link">
          <LinkIcon sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>

      {/* Pin toggle */}
      <Tooltip title={pinned ? 'Unpin note' : 'Pin note'}>
        <IconButton
          size="small"
          onClick={handleTogglePin}
          aria-label={pinned ? 'Unpin note' : 'Pin note'}
          color={pinned ? 'primary' : 'default'}
          sx={{ ml: 1 }}
        >
          {pinned ? (
            <PushPinIcon sx={{ fontSize: 16 }} />
          ) : (
            <PushPinOutlinedIcon sx={{ fontSize: 16 }} />
          )}
        </IconButton>
      </Tooltip>

      {/* Delete (hidden for notes already in the trash) */}
      {!isNoteDeleted && (
        <>
          <Tooltip title="Delete note">
            <IconButton
              size="small"
              onClick={() => setDeleteDialogOpen(true)}
              aria-label="Delete note"
              sx={{ ml: 1 }}
            >
              <DeleteOutlinedIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
          <DeleteNoteDialog
            open={deleteDialogOpen}
            noteCount={0}
            onCancel={() => setDeleteDialogOpen(false)}
            onConfirm={handleConfirmDelete}
          />
        </>
      )}
    </Box>
  );
};
