/**
 * Hook for managing multi-select behavior in intermixed note/task lists.
 * Handles Cmd/Ctrl+Click (toggle), Shift+Click (cross-type range), and normal click.
 *
 * Unlike the separate useNotesListSelection/useTasksListSelection hooks,
 * this hook operates on the combined intermixed list so shift-click range
 * selection works correctly across note/task boundaries.
 *
 * This hook does NOT manage its own selection state — it uses external
 * state setters (from the existing type-specific hooks) to avoid dual state.
 */

import { useRef, useCallback, useEffect } from 'react';

export interface IntermixedEntry {
  type: 'note' | 'task';
  id: string;
}

interface UseIntermixedSelectionOptions {
  /** The combined items list in display order */
  items: IntermixedEntry[];
  /** Setter for note selection state (from useNotesListSelection) */
  setSelectedNoteIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Setter for task selection state (from useTasksListSelection) */
  setSelectedTaskIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  /** Callback when a single note is selected (normal click) */
  onNoteSelect: (noteId: string | null) => void;
  /** Callback when a single task is selected (normal click) */
  onTaskSelect?: ((taskId: string) => void) | undefined;
  /** Selected folder ID — resets anchor when changed */
  selectedFolderId: string | null;
}

interface UseIntermixedSelectionReturn {
  /** Handle click on any item in the intermixed list */
  handleClick: (
    type: 'note' | 'task',
    id: string,
    mixedIndex: number,
    event: React.MouseEvent
  ) => void;
  /** Clear both selections and reset anchor */
  clearSelection: () => void;
}

export function useIntermixedSelection({
  items,
  setSelectedNoteIds,
  setSelectedTaskIds,
  onNoteSelect,
  onTaskSelect,
  selectedFolderId,
}: UseIntermixedSelectionOptions): UseIntermixedSelectionReturn {
  const lastMixedIndexRef = useRef<number>(-1);

  // Reset anchor when folder changes
  useEffect(() => {
    lastMixedIndexRef.current = -1;
  }, [selectedFolderId]);

  const handleClick = useCallback(
    (type: 'note' | 'task', id: string, mixedIndex: number, event: React.MouseEvent) => {
      const isCmdOrCtrl = event.metaKey || event.ctrlKey;
      const isShift = event.shiftKey;

      if (isCmdOrCtrl) {
        // Cmd/Ctrl+Click: Toggle individual item in the appropriate set
        // Importantly, do NOT clear the other type's selection
        if (type === 'note') {
          setSelectedNoteIds((prev) => {
            const newSet = new Set(prev);
            if (newSet.has(id)) {
              newSet.delete(id);
            } else {
              newSet.add(id);
            }
            return newSet;
          });
        } else {
          setSelectedTaskIds((prev) => {
            const newSet = new Set(prev);
            if (newSet.has(id)) {
              newSet.delete(id);
            } else {
              newSet.add(id);
            }
            return newSet;
          });
        }
        lastMixedIndexRef.current = mixedIndex;
      } else if (isShift && lastMixedIndexRef.current !== -1) {
        // Shift+Click: Select range across both types
        const start = Math.min(lastMixedIndexRef.current, mixedIndex);
        const end = Math.max(lastMixedIndexRef.current, mixedIndex);

        const rangeNoteIds: string[] = [];
        const rangeTaskIds: string[] = [];
        for (let i = start; i <= end; i++) {
          const item = items[i];
          if (item) {
            if (item.type === 'note') {
              rangeNoteIds.push(item.id);
            } else {
              rangeTaskIds.push(item.id);
            }
          }
        }

        setSelectedNoteIds((prev) => {
          const newSet = new Set(prev);
          rangeNoteIds.forEach((nid) => newSet.add(nid));
          return newSet;
        });
        setSelectedTaskIds((prev) => {
          const newSet = new Set(prev);
          rangeTaskIds.forEach((tid) => newSet.add(tid));
          return newSet;
        });
      } else {
        // Normal click: Clear multi-select and select single item
        setSelectedNoteIds(new Set());
        setSelectedTaskIds(new Set());
        if (type === 'note') {
          onNoteSelect(id);
        } else {
          onNoteSelect(null);
          onTaskSelect?.(id);
        }
        lastMixedIndexRef.current = mixedIndex;
      }
    },
    [items, setSelectedNoteIds, setSelectedTaskIds, onNoteSelect, onTaskSelect]
  );

  const clearSelection = useCallback(() => {
    setSelectedNoteIds(new Set());
    setSelectedTaskIds(new Set());
    lastMixedIndexRef.current = -1;
  }, [setSelectedNoteIds, setSelectedTaskIds]);

  return {
    handleClick,
    clearSelection,
  };
}
