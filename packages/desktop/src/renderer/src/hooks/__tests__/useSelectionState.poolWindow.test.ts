/**
 * useSelectionState — pooled / re-configured window navigation history.
 *
 * Regression: in a minimal window opened from the pool (e.g. `notecove open`), clicking a
 * link and then the Back arrow landed on an unrelated note. Pool windows load blank and
 * only later receive window:configure; the "restore saved note" effect used to select the
 * main window's last note first and that got seeded into history as the first entry.
 */

import { renderHook, act, waitFor } from '@testing-library/react';
import { useSelectionState, type SelectionStateConfig } from '../useSelectionState';

let mockPooled = true;
jest.mock('../useWindowMode', () => ({
  IS_PROJECT_WINDOW: false,
  IS_MINIMAL_WINDOW: false,
  get IS_POOLED_WINDOW() {
    return mockPooled;
  },
}));

const mockAppStateGet = jest.fn();
const mockNoteGetInfo = jest.fn();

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
      getInfo: mockNoteGetInfo,
      onDeleted: jest.fn().mockReturnValue(() => {}),
      onPermanentDeleted: jest.fn().mockReturnValue(() => {}),
      onMigrated: jest.fn().mockReturnValue(() => {}),
      signalOpened: jest.fn(),
    },
    appState: { get: mockAppStateGet, set: jest.fn().mockResolvedValue(undefined) },
  },
});

const blankConfig: SelectionStateConfig = {
  minimalMode: false,
  projectWindowMode: false,
  initialNoteId: null,
  initialHeadingId: null,
  initialFolderId: null,
  initialTaskId: null,
};

describe('useSelectionState — pooled window history', () => {
  beforeEach(() => {
    mockPooled = true;
    mockAppStateGet.mockReset();
    mockNoteGetInfo.mockReset();
    mockAppStateGet.mockImplementation((key: string) =>
      Promise.resolve(key === 'selectedNoteId' ? 'saved-note' : null)
    );
    mockNoteGetInfo.mockResolvedValue({ id: 'saved-note' });
  });

  it('Back after clicking a task link returns to the configured note, not the saved note', async () => {
    const { result, rerender } = renderHook(
      (config: SelectionStateConfig) => useSelectionState(config),
      {
        initialProps: blankConfig,
      }
    );

    // The async "restore saved note" work wins the race against window:configure.
    await waitFor(() => {
      expect(result.current.selectedNoteId).toBe('saved-note');
    });

    // window:configure delivers the real note
    rerender({ ...blankConfig, minimalMode: true, initialNoteId: 'note-A' });
    expect(result.current.selectedNoteId).toBe('note-A');

    // Click a task link inside the note
    act(() => {
      result.current.handleTaskSelect('task-1');
    });
    expect(result.current.selectedTaskId).toBe('task-1');
    expect(result.current.canGoBack).toBe(true);

    act(() => {
      result.current.goBack();
    });

    expect(result.current.selectedNoteId).toBe('note-A');
    expect(result.current.selectedTaskId).toBeNull();
    expect(result.current.canGoBack).toBe(false);
  });

  it('still restores the saved note in a pooled window that is never given a note (plain new window)', async () => {
    const { result } = renderHook(() => useSelectionState(blankConfig));
    await waitFor(() => {
      expect(result.current.selectedNoteId).toBe('saved-note');
    });
  });
});

describe('useSelectionState — re-configured window discards stale history', () => {
  beforeEach(() => {
    mockPooled = false;
    mockAppStateGet.mockReset();
    mockAppStateGet.mockResolvedValue(null);
  });

  it('resets history when window:configure changes the initial note', async () => {
    const { result, rerender } = renderHook(
      (config: SelectionStateConfig) => useSelectionState(config),
      {
        initialProps: { ...blankConfig, minimalMode: true, initialNoteId: 'note-A' },
      }
    );
    await waitFor(() => {
      expect(result.current.selectedNoteId).toBe('note-A');
    });

    act(() => {
      result.current.handleNavigateToNote('note-B');
    });
    expect(result.current.canGoBack).toBe(true);

    rerender({ ...blankConfig, minimalMode: true, initialNoteId: 'note-C' });

    await waitFor(() => {
      expect(result.current.selectedNoteId).toBe('note-C');
    });
    expect(result.current.canGoBack).toBe(false);
  });
});
