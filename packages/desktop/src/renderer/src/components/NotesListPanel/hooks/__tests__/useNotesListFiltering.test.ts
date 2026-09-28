/**
 * useNotesListFiltering hook tests
 */

import { renderHook, act } from '@testing-library/react';
import { useNotesListFiltering } from '../useNotesListFiltering';

const mockAppStateGet = jest.fn();
const mockAppStateSet = jest.fn();

global.window.electronAPI = {
  appState: {
    get: mockAppStateGet,
    set: mockAppStateSet,
  } as Partial<typeof window.electronAPI.appState>,
} as unknown as typeof window.electronAPI;

describe('useNotesListFiltering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAppStateSet.mockResolvedValue(undefined);
  });

  it('does not let a slow initial preferences load clobber a view filter change made while it is in flight', async () => {
    // Simulate a slow appState.get() that resolves after the user has already
    // changed the view filter via the UI.
    let resolveGet: (value: string | null) => void = () => {};
    mockAppStateGet.mockReturnValue(
      new Promise<string | null>((resolve) => {
        resolveGet = resolve;
      })
    );

    const { result } = renderHook(() =>
      useNotesListFiltering({ notes: [], tasks: [], selectedFolderId: 'folder-1' })
    );

    // User changes the view filter before the folder-prefs load has resolved.
    act(() => {
      result.current.setViewFilter('tasks');
    });
    expect(result.current.viewFilter).toBe('tasks');

    // Now the slow, stale load resolves with "no saved prefs" — it must not
    // overwrite the user's just-made selection.
    await act(async () => {
      resolveGet(null);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.viewFilter).toBe('tasks');
  });
});
