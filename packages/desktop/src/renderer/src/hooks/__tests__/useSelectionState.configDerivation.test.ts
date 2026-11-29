/**
 * useSelectionState — config/URL-driven derivation must clear the opposite selection.
 *
 * Regression (gh#104): a pooled window previously showing a task (or note) got
 * reconfigured via window:configure to show a note (or task). The synchronous
 * initial*Id -> selected*Id derivation effect set the new selection but never
 * cleared the stale opposite one, so a window could end up with both
 * selectedNoteId and selectedTaskId non-null — and anything that reads the
 * "wrong" one (e.g. Print) shows stale content instead of the thing actually
 * configured/visible.
 */

import { renderHook } from '@testing-library/react';
import { useSelectionState, type SelectionStateConfig } from '../useSelectionState';

jest.mock('../useWindowMode', () => ({
  IS_PROJECT_WINDOW: false,
  IS_MINIMAL_WINDOW: false,
  IS_POOLED_WINDOW: false,
}));

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    sd: {
      onUpdated: jest.fn().mockReturnValue(() => {}),
      onLockStateChanged: jest.fn().mockReturnValue(() => {}),
      list: jest.fn().mockResolvedValue([]),
    },
    task: {
      get: jest.fn(),
      onDeleted: jest.fn().mockReturnValue(() => {}),
      signalOpened: jest.fn(),
    },
    note: {
      getMetadata: jest.fn(),
      getInfo: jest.fn(),
      onDeleted: jest.fn().mockReturnValue(() => {}),
      onPermanentDeleted: jest.fn().mockReturnValue(() => {}),
      onMigrated: jest.fn().mockReturnValue(() => {}),
      signalOpened: jest.fn(),
    },
    appState: {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
    },
  },
});

const blankConfig: SelectionStateConfig = {
  minimalMode: false,
  projectWindowMode: true, // avoid the unrelated "auto-select saved note" effect firing
  initialNoteId: null,
  initialHeadingId: null,
  initialFolderId: null,
  initialTaskId: null,
};

describe('useSelectionState — config-derived selection is mutually exclusive', () => {
  it('clears selectedTaskId when a new initialNoteId is derived (task -> note reconfigure)', () => {
    const { result, rerender } = renderHook(
      (config: SelectionStateConfig) => useSelectionState(config),
      { initialProps: { ...blankConfig, initialTaskId: 'task-1' } }
    );

    expect(result.current.selectedTaskId).toBe('task-1');
    expect(result.current.selectedNoteId).toBeNull();

    rerender({ ...blankConfig, initialTaskId: 'task-1', initialNoteId: 'note-A' });

    expect(result.current.selectedNoteId).toBe('note-A');
    expect(result.current.selectedTaskId).toBeNull();
  });

  it('clears selectedNoteId when a new initialTaskId is derived (note -> task reconfigure)', () => {
    const { result, rerender } = renderHook(
      (config: SelectionStateConfig) => useSelectionState(config),
      { initialProps: { ...blankConfig, initialNoteId: 'note-A' } }
    );

    expect(result.current.selectedNoteId).toBe('note-A');
    expect(result.current.selectedTaskId).toBeNull();

    rerender({ ...blankConfig, initialNoteId: 'note-A', initialTaskId: 'task-1' });

    expect(result.current.selectedTaskId).toBe('task-1');
    expect(result.current.selectedNoteId).toBeNull();
  });
});
