/**
 * Hook for managing multi-select behavior in the notes list.
 * Handles Cmd/Ctrl+Click (toggle), Shift+Click (range), and normal click selection.
 */

import { useState, useRef, useCallback, useEffect } from 'react';
import type { Note } from '../NotesListPanelUtils';

interface UseNotesListSelectionOptions {
  /** The full list of notes for range selection */
  notes: Note[];
  /** Callback when a single note is selected (normal click) */
  onNoteSelect: (noteId: string) => void;
  /** Selected folder ID - selection clears when this changes */
  selectedFolderId: string | null;
}

interface UseNotesListSelectionReturn {
  /** Set of selected note IDs for multi-select */
  selectedNoteIds: Set<string>;
  /** Direct setter for selectedNoteIds (used by other handlers) */
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Ref to track last selected index for shift-click range selection */
  lastSelectedIndexRef: React.MutableRefObject<number>;
  /** Handle click on a note item with modifier key support */
  handleNoteClick: (noteId: string, index: number, event: React.MouseEvent) => void;
  /** Clear multi-select and reset lastSelectedIndex */
  clearSelection: () => void;
}

export function useNotesListSelection({
  notes,
  onNoteSelect,
  selectedFolderId,
}: UseNotesListSelectionOptions): UseNotesListSelectionReturn {
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const lastSelectedIndexRef = useRef<number>(-1);

  // Clear multi-select when folder changes
  useEffect(() => {
    setSelectedNoteIds(new Set());
    lastSelectedIndexRef.current = -1;
  }, [selectedFolderId]);

  // Handle multi-select click
  const handleNoteClick = useCallback(
    (noteId: string, index: number, event: React.MouseEvent) => {
      const isCmdOrCtrl = event.metaKey || event.ctrlKey;
      const isShift = event.shiftKey;

      if (isCmdOrCtrl) {
        // Cmd/Ctrl+Click: Toggle individual note selection
        setSelectedNoteIds((prev) => {
          const newSet = new Set(prev);
          if (newSet.has(noteId)) {
            newSet.delete(noteId);
          } else {
            newSet.add(noteId);
          }
          return newSet;
        });
        lastSelectedIndexRef.current = index;
      } else if (isShift && lastSelectedIndexRef.current !== -1) {
        // Shift+Click: Select range
        const start = Math.min(lastSelectedIndexRef.current, index);
        const end = Math.max(lastSelectedIndexRef.current, index);
        const rangeIds = notes.slice(start, end + 1).map((note) => note.id);
        setSelectedNoteIds((prev) => {
          const newSet = new Set(prev);
          rangeIds.forEach((id) => newSet.add(id));
          return newSet;
        });
      } else {
        // Normal click: Clear multi-select and select single note for editing
        setSelectedNoteIds(new Set());
        onNoteSelect(noteId);
        lastSelectedIndexRef.current = index;
      }
    },
    [notes, onNoteSelect]
  );

  // Convenience function to clear selection
  const clearSelection = useCallback(() => {
    setSelectedNoteIds(new Set());
    lastSelectedIndexRef.current = -1;
  }, []);

  return {
    selectedNoteIds,
    setSelectedNoteIds,
    lastSelectedIndexRef,
    handleNoteClick,
    clearSelection,
  };
}
