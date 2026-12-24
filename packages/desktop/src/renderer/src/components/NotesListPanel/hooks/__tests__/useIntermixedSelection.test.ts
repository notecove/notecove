import { renderHook, act } from '@testing-library/react';
import { useIntermixedSelection } from '../useIntermixedSelection';
import type { IntermixedEntry } from '../useIntermixedSelection';
import { useState } from 'react';

// Helper to create a mock React.MouseEvent
function mockEvent(
  overrides: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}
): React.MouseEvent {
  return {
    metaKey: overrides.metaKey ?? false,
    ctrlKey: overrides.ctrlKey ?? false,
    shiftKey: overrides.shiftKey ?? false,
  } as React.MouseEvent;
}

/**
 * Wrapper hook that provides external state for useIntermixedSelection,
 * simulating how NotesListPanel provides setters from individual hooks.
 */
function useTestWrapper(options: {
  items: IntermixedEntry[];
  onNoteSelect: (id: string | null) => void;
  onTaskSelect?: (id: string) => void;
  selectedFolderId?: string | null;
}) {
  const [selectedNoteIds, setSelectedNoteIds] = useState<Set<string>>(new Set());
  const [selectedTaskIds, setSelectedTaskIds] = useState<Set<string>>(new Set());

  const { handleClick, clearSelection } = useIntermixedSelection({
    items: options.items,
    setSelectedNoteIds,
    setSelectedTaskIds,
    onNoteSelect: options.onNoteSelect,
    onTaskSelect: options.onTaskSelect,
    selectedFolderId: options.selectedFolderId ?? null,
  });

  return { selectedNoteIds, selectedTaskIds, handleClick, clearSelection };
}

describe('useIntermixedSelection', () => {
  const items: IntermixedEntry[] = [
    { type: 'note', id: 'n1' },
    { type: 'task', id: 't1' },
    { type: 'note', id: 'n2' },
    { type: 'task', id: 't2' },
    { type: 'note', id: 'n3' },
  ];

  const onNoteSelect = jest.fn();
  const onTaskSelect = jest.fn();

  function setup(overrideItems?: IntermixedEntry[]) {
    return renderHook(() =>
      useTestWrapper({
        items: overrideItems ?? items,
        onNoteSelect,
        onTaskSelect,
      })
    );
  }

  beforeEach(() => {
    onNoteSelect.mockClear();
    onTaskSelect.mockClear();
  });

  describe('normal click', () => {
    it('selects a single note and clears multi-selection', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent());
      });
      expect(onNoteSelect).toHaveBeenCalledWith('n1');
      expect(result.current.selectedNoteIds.size).toBe(0);
      expect(result.current.selectedTaskIds.size).toBe(0);
    });

    it('selects a single task and deselects notes', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('task', 't1', 1, mockEvent());
      });
      expect(onTaskSelect).toHaveBeenCalledWith('t1');
      expect(onNoteSelect).toHaveBeenCalledWith(null);
      expect(result.current.selectedNoteIds.size).toBe(0);
      expect(result.current.selectedTaskIds.size).toBe(0);
    });
  });

  describe('cmd/ctrl click', () => {
    it('toggles note selection on cmd-click', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent({ metaKey: true }));
      });
      expect(result.current.selectedNoteIds).toEqual(new Set(['n1']));

      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent({ metaKey: true }));
      });
      expect(result.current.selectedNoteIds).toEqual(new Set());
    });

    it('toggles task selection on ctrl-click', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('task', 't1', 1, mockEvent({ ctrlKey: true }));
      });
      expect(result.current.selectedTaskIds).toEqual(new Set(['t1']));
    });

    it('can select both notes and tasks via cmd-click', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent({ metaKey: true }));
      });
      act(() => {
        result.current.handleClick('task', 't1', 1, mockEvent({ metaKey: true }));
      });
      expect(result.current.selectedNoteIds).toEqual(new Set(['n1']));
      expect(result.current.selectedTaskIds).toEqual(new Set(['t1']));
    });
  });

  describe('shift-click range selection', () => {
    it('selects range of notes only', () => {
      const noteOnlyItems: IntermixedEntry[] = [
        { type: 'note', id: 'n1' },
        { type: 'note', id: 'n2' },
        { type: 'note', id: 'n3' },
      ];
      const { result } = setup(noteOnlyItems);
      // Normal click on first
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent());
      });
      // Shift-click on last
      act(() => {
        result.current.handleClick('note', 'n3', 2, mockEvent({ shiftKey: true }));
      });
      expect(result.current.selectedNoteIds).toEqual(new Set(['n1', 'n2', 'n3']));
      expect(result.current.selectedTaskIds).toEqual(new Set());
    });

    it('selects cross-type range (notes and tasks)', () => {
      const { result } = setup();
      // Normal click on first note (index 0)
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent());
      });
      // Shift-click on second task (index 3)
      act(() => {
        result.current.handleClick('task', 't2', 3, mockEvent({ shiftKey: true }));
      });
      // Should select items at indices 0,1,2,3: n1, t1, n2, t2
      expect(result.current.selectedNoteIds).toEqual(new Set(['n1', 'n2']));
      expect(result.current.selectedTaskIds).toEqual(new Set(['t1', 't2']));
    });

    it('selects cross-type range in reverse direction', () => {
      const { result } = setup();
      // Normal click on last note (index 4)
      act(() => {
        result.current.handleClick('note', 'n3', 4, mockEvent());
      });
      // Shift-click on first task (index 1)
      act(() => {
        result.current.handleClick('task', 't1', 1, mockEvent({ shiftKey: true }));
      });
      // Should select items at indices 1,2,3,4: t1, n2, t2, n3
      expect(result.current.selectedNoteIds).toEqual(new Set(['n2', 'n3']));
      expect(result.current.selectedTaskIds).toEqual(new Set(['t1', 't2']));
    });

    it('does not range-select when no prior click (lastIndex = -1)', () => {
      const { result } = setup();
      // Shift-click without prior normal/cmd click
      act(() => {
        result.current.handleClick('note', 'n3', 4, mockEvent({ shiftKey: true }));
      });
      // Should behave like normal click since no anchor exists
      expect(result.current.selectedNoteIds).toEqual(new Set());
      expect(onNoteSelect).toHaveBeenCalledWith('n3');
    });
  });

  describe('clear selection', () => {
    it('clears both note and task selections', () => {
      const { result } = setup();
      act(() => {
        result.current.handleClick('note', 'n1', 0, mockEvent({ metaKey: true }));
      });
      act(() => {
        result.current.handleClick('task', 't1', 1, mockEvent({ metaKey: true }));
      });
      expect(result.current.selectedNoteIds.size).toBe(1);
      expect(result.current.selectedTaskIds.size).toBe(1);

      act(() => {
        result.current.clearSelection();
      });
      expect(result.current.selectedNoteIds.size).toBe(0);
      expect(result.current.selectedTaskIds.size).toBe(0);
    });
  });
});
