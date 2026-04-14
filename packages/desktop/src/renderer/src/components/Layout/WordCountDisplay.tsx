/**
 * WordCountDisplay Component
 *
 * Displays the word count of the currently selected note in the status bar.
 * In normal (folder) view, also shows the total word count for the current folder.
 * Hidden when no note is selected or when showWordCount setting is false.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Typography } from '@mui/material';
import { useWordCountSettings } from '../../contexts/WordCountSettingsContext';
import { formatNumber, calculateReadingTime } from '../../utils/documentStats';

interface WordCountDisplayProps {
  /** ID of the currently selected note, or null if none */
  noteId: string | null;
  /** SD ID of the currently selected note */
  sdId: string | null;
  /** Folder ID of the current folder context, or null if in trash / all notes */
  folderId: string | null;
  /** True when in project (kanban/board) view — suppress folder word count */
  isProjectView: boolean;
}

const DEBOUNCE_MS = 300;

export const WordCountDisplay: React.FC<WordCountDisplayProps> = ({
  noteId,
  sdId,
  folderId,
  isProjectView,
}) => {
  const {
    showWordCount,
    showFolderWordCount,
    includeSubfolders,
    showReadingTime,
    wpm,
    numberFormat,
  } = useWordCountSettings();
  const [noteWordCount, setNoteWordCount] = useState<number | null>(null);
  const [folderWordCount, setFolderWordCount] = useState<number | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const folderDebounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Fetch note word count on mount and when noteId changes
  useEffect(() => {
    if (!showWordCount || !noteId) {
      setNoteWordCount(null);
      return;
    }

    let cancelled = false;

    const fetchNoteWordCount = async (): Promise<void> => {
      try {
        const info = await window.electronAPI.note.getInfo(noteId);
        if (!cancelled && info) {
          setNoteWordCount(info.wordCount);
        }
      } catch {
        // Ignore errors — word count is best-effort
      }
    };

    void fetchNoteWordCount();

    return () => {
      cancelled = true;
    };
  }, [showWordCount, noteId]);

  // Subscribe to live note updates (debounced).
  // Refreshes note word count when the current note changes.
  // Also refreshes folder word count when ANY note updates — this handles both
  // local typing and remote instance edits syncing in via note:updated broadcast.
  useEffect(() => {
    if (!showWordCount || !noteId) return;

    const handleNoteUpdated = (updatedNoteId: string, _update: Uint8Array): void => {
      // Refresh note word count only for the current note
      if (updatedNoteId === noteId) {
        if (debounceTimer.current !== null) {
          clearTimeout(debounceTimer.current);
        }
        debounceTimer.current = setTimeout(() => {
          void window.electronAPI.note.getInfo(noteId).then((info) => {
            if (info) setNoteWordCount(info.wordCount);
          });
        }, DEBOUNCE_MS);
      }

      // Refresh folder word count for any note update — the changed note might
      // be in our folder (local edit or remote sync from another instance)
      if (showFolderWordCount && sdId && folderId && !isProjectView) {
        if (folderDebounceTimer.current !== null) {
          clearTimeout(folderDebounceTimer.current);
        }
        folderDebounceTimer.current = setTimeout(() => {
          void window.electronAPI.note
            .getFolderWordCount(sdId, folderId, includeSubfolders)
            .then((count) => {
              setFolderWordCount(count);
            });
        }, DEBOUNCE_MS);
      }
    };

    const cleanup = window.electronAPI.note.onUpdated(handleNoteUpdated);

    return () => {
      cleanup();
      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
        debounceTimer.current = null;
      }
      if (folderDebounceTimer.current !== null) {
        clearTimeout(folderDebounceTimer.current);
        folderDebounceTimer.current = null;
      }
    };
  }, [
    showWordCount,
    showFolderWordCount,
    noteId,
    sdId,
    folderId,
    isProjectView,
    includeSubfolders,
  ]);

  // Fetch folder word count when relevant
  useEffect(() => {
    if (!showWordCount || !showFolderWordCount || !noteId || !sdId || !folderId || isProjectView) {
      setFolderWordCount(null);
      return;
    }

    let cancelled = false;

    const fetchFolderWordCount = async (): Promise<void> => {
      try {
        const count = await window.electronAPI.note.getFolderWordCount(
          sdId,
          folderId,
          includeSubfolders
        );
        if (!cancelled) {
          setFolderWordCount(count);
        }
      } catch {
        // Ignore errors — word count is best-effort
      }
    };

    void fetchFolderWordCount();

    return () => {
      cancelled = true;
    };
  }, [
    showWordCount,
    showFolderWordCount,
    noteId,
    sdId,
    folderId,
    isProjectView,
    includeSubfolders,
  ]);

  if (!showWordCount || !noteId || !sdId) return null;

  let noteText = '';
  if (noteWordCount !== null) {
    const formattedCount = formatNumber(noteWordCount, numberFormat);
    const readingTimePart = showReadingTime ? ` · ${calculateReadingTime(noteWordCount, wpm)}` : '';
    noteText = `${formattedCount} words${readingTimePart}`;
  }
  const folderText =
    showFolderWordCount && !isProjectView && folderId && folderWordCount !== null
      ? ` | ${formatNumber(folderWordCount, numberFormat)} in folder`
      : '';

  if (!noteText) return null;

  return (
    <Typography
      variant="caption"
      data-testid="word-count-display"
      sx={{ color: 'text.secondary', whiteSpace: 'nowrap', userSelect: 'none', fontSize: '0.7rem' }}
    >
      {noteText}
      {folderText}
    </Typography>
  );
};
