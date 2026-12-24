/**
 * Hook for managing note IPC event subscriptions.
 * Handles note created, deleted, restored, moved, pinned, and title/modified updates.
 */

import { useEffect, useRef } from 'react';
import type { Note } from '../NotesListPanelUtils';

interface UseNoteEventsOptions {
  /** Current selected folder ID */
  selectedFolderId: string | null;
  /** Callback to fetch notes for a folder */
  fetchNotes: (folderId: string | null) => Promise<void>;
  /** Callback to perform a search */
  performSearch: (query: string) => Promise<void>;
  /** Setter for notes array */
  setNotes: React.Dispatch<React.SetStateAction<Note[]>>;
  /** Setter for selected note IDs (multi-select) */
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Ref to track last selected index for range selection */
  lastSelectedIndexRef: React.MutableRefObject<number>;
  /** Ref to isSearching state */
  isSearchingRef: React.MutableRefObject<boolean>;
  /** Ref to searchQuery state */
  searchQueryRef: React.MutableRefObject<string>;
  /** Ref for search timeout */
  searchTimeoutRef: React.MutableRefObject<NodeJS.Timeout | null>;
}

/**
 * Subscribes to note IPC events and updates state accordingly.
 * Handles:
 * - Note created/deleted/restored/permanently deleted
 * - Note title and modified timestamp updates
 * - Note pinned status changes
 * - Note moved between folders
 */
export function useNoteEvents({
  selectedFolderId,
  fetchNotes,
  performSearch,
  setNotes,
  setSelectedNoteIds,
  lastSelectedIndexRef,
  isSearchingRef,
  searchQueryRef,
  searchTimeoutRef,
}: UseNoteEventsOptions): void {
  // Debounce timer for re-sorting notes list when modified timestamps change
  const resortTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Debounce timer for re-running search when note events fire during active search
  const reSearchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // Helper: re-run the active search if searching, otherwise no-op
    const reSearchIfActive = () => {
      const query = searchQueryRef.current.trim();
      if (isSearchingRef.current && query) {
        void performSearch(query);
      }
    };

    // Helper: debounced re-search for frequent events (e.g. title updates)
    const debouncedReSearch = () => {
      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
      }
      reSearchTimeoutRef.current = setTimeout(() => {
        reSearchIfActive();
      }, 500);
    };

    // Helper: debounced re-sort notes by pinned and modified
    const debouncedResort = () => {
      if (resortTimeoutRef.current) {
        clearTimeout(resortTimeoutRef.current);
      }
      resortTimeoutRef.current = setTimeout(() => {
        setNotes((prevNotes) => {
          const sorted = [...prevNotes];
          sorted.sort((a, b) => {
            if (a.pinned !== b.pinned) {
              return a.pinned ? -1 : 1;
            }
            return b.modified - a.modified;
          });
          return sorted;
        });
      }, 500);
    };

    const unsubscribeCreated = window.electronAPI.note.onCreated((data) => {
      if (isSearchingRef.current) {
        reSearchIfActive();
        return;
      }

      // Refresh notes list if:
      // 1. Viewing "All Notes" (single-SD or multi-SD variant)
      // 2. Viewing the specific folder where note was created
      const isViewingAllNotes =
        selectedFolderId === 'all-notes' || selectedFolderId?.startsWith('all-notes:');
      const isInSelectedFolder = data.folderId === selectedFolderId;

      // For multi-SD "all-notes", also check if note is in the correct SD
      const isInCorrectSD =
        !selectedFolderId?.startsWith('all-notes:') || data.sdId === selectedFolderId.split(':')[1];

      if ((isViewingAllNotes && isInCorrectSD) || isInSelectedFolder) {
        void fetchNotes(selectedFolderId);
      }
    });

    const unsubscribeDeleted = window.electronAPI.note.onDeleted((noteId) => {
      if (isSearchingRef.current) {
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
        return;
      }

      if (
        selectedFolderId &&
        (selectedFolderId === 'recently-deleted' ||
          selectedFolderId.startsWith('recently-deleted:'))
      ) {
        void fetchNotes(selectedFolderId);
      } else {
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
      }
    });

    const unsubscribeRestored = window.electronAPI.note.onRestored((noteId) => {
      if (isSearchingRef.current) {
        reSearchIfActive();
        return;
      }

      if (
        selectedFolderId &&
        (selectedFolderId === 'recently-deleted' ||
          selectedFolderId.startsWith('recently-deleted:'))
      ) {
        setNotes((prev) => prev.filter((note) => note.id !== noteId));
      } else {
        if (selectedFolderId !== null) {
          void fetchNotes(selectedFolderId);
        }
      }
    });

    const unsubscribePermanentDeleted = window.electronAPI.note.onPermanentDeleted((noteId) => {
      setNotes((prev) => prev.filter((note) => note.id !== noteId));
    });

    const unsubscribeExternal = window.electronAPI.note.onExternalUpdate((_data) => {
      if (isSearchingRef.current) {
        reSearchIfActive();
        return;
      }

      if (selectedFolderId !== null) {
        void fetchNotes(selectedFolderId);
      }
    });

    const unsubscribeTitleUpdated = window.electronAPI.note.onTitleUpdated((data) => {
      // Guard: only apply when the payload actually carries title/modified fields.
      if (data.title === undefined || data.modified === undefined) return;
      setNotes((prevNotes) => {
        const noteIndex = prevNotes.findIndex((note) => note.id === data.noteId);
        if (noteIndex !== -1) {
          const updatedNotes = [...prevNotes];
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex]!,
            title: data.title,
            modified: data.modified,
            ...(data.contentPreview !== undefined && { contentPreview: data.contentPreview }),
          };
          return updatedNotes;
        }
        return prevNotes;
      });

      if (isSearchingRef.current) {
        debouncedReSearch();
      } else {
        debouncedResort();
      }
    });

    const unsubscribeModifiedUpdated = window.electronAPI.note.onModifiedUpdated((data) => {
      setNotes((prevNotes) => {
        const noteIndex = prevNotes.findIndex((note) => note.id === data.noteId);
        if (noteIndex !== -1) {
          const updatedNotes = [...prevNotes];
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex]!,
            modified: data.modified,
          };
          return updatedNotes;
        }
        return prevNotes;
      });

      debouncedResort();
    });

    const unsubscribePinned = window.electronAPI.note.onPinned((data) => {
      // Defensive guard: only apply when the payload carries a boolean `pinned`.
      if (typeof data.pinned !== 'boolean') return;
      setNotes((prevNotes) => {
        const updated = prevNotes.map((note) =>
          note.id === data.noteId ? { ...note, pinned: data.pinned } : note
        );
        updated.sort((a, b) => {
          if (a.pinned !== b.pinned) {
            return a.pinned ? -1 : 1;
          }
          return b.modified - a.modified;
        });
        return updated;
      });
    });

    const unsubscribeMetadataUpdated = window.electronAPI.note.onMetadataUpdated((noteData) => {
      setNotes((prevNotes) => {
        const noteIndex = prevNotes.findIndex((note) => note.id === noteData.id);
        if (noteIndex !== -1) {
          const updatedNotes = [...prevNotes];
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex]!,
            ...(noteData.folderListPosition !== undefined && {
              folderListPosition: noteData.folderListPosition,
            }),
            ...(noteData.listPosition !== undefined && {
              listPosition: noteData.listPosition,
            }),
            ...(noteData.pinned !== undefined && { pinned: noteData.pinned }),
          };
          return updatedNotes;
        }
        return prevNotes;
      });
    });

    const unsubscribeMoved = window.electronAPI.note.onMoved((data) => {
      // Defensive guard: only apply when the payload carries move fields.
      if (data.newFolderId === undefined) return;
      // Remove the moved note from multi-select if it's selected
      setSelectedNoteIds((prev) => {
        if (prev.has(data.noteId)) {
          const newSet = new Set(prev);
          newSet.delete(data.noteId);
          if (newSet.size === 0) {
            lastSelectedIndexRef.current = -1;
          }
          return newSet;
        }
        return prev;
      });

      if (isSearchingRef.current) {
        reSearchIfActive();
        return;
      }

      // The note arrived in the folder we're showing. It isn't in our list yet (e.g. the move
      // was made from another window), so refetch rather than looking it up in prevNotes.
      if (selectedFolderId === data.newFolderId && selectedFolderId !== data.oldFolderId) {
        void fetchNotes(selectedFolderId);
        return;
      }

      setNotes((prevNotes) => {
        const note = prevNotes.find((n) => n.id === data.noteId);
        if (!note) return prevNotes;

        const newFolderId = data.newFolderId === '' ? null : data.newFolderId;

        if (selectedFolderId === 'all-notes' || selectedFolderId?.startsWith('all-notes:')) {
          return prevNotes.map((n) => (n.id === data.noteId ? { ...n, folderId: newFolderId } : n));
        }

        if (selectedFolderId === data.oldFolderId) {
          return prevNotes.filter((n) => n.id !== data.noteId);
        }

        return prevNotes;
      });
    });

    return () => {
      unsubscribeCreated();
      unsubscribeDeleted();
      unsubscribeRestored();
      unsubscribePermanentDeleted();
      unsubscribeExternal();
      unsubscribeTitleUpdated();
      unsubscribeModifiedUpdated();
      unsubscribePinned();
      unsubscribeMetadataUpdated();
      unsubscribeMoved();

      if (resortTimeoutRef.current) {
        clearTimeout(resortTimeoutRef.current);
        resortTimeoutRef.current = null;
      }
      if (reSearchTimeoutRef.current) {
        clearTimeout(reSearchTimeoutRef.current);
        reSearchTimeoutRef.current = null;
      }
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
        searchTimeoutRef.current = null;
      }
    };
  }, [
    selectedFolderId,
    fetchNotes,
    performSearch,
    setNotes,
    setSelectedNoteIds,
    lastSelectedIndexRef,
    isSearchingRef,
    searchQueryRef,
    searchTimeoutRef,
  ]);
}
