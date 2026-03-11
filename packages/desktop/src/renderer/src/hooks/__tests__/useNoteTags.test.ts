/**
 * Tests for useNoteTags hook
 */

import { renderHook, act } from '@testing-library/react';
import { useNoteTags } from '../useNoteTags';

const mockGetForNotes = jest.fn();
const mockOnUpdated = jest.fn().mockReturnValue(() => {});
const mockOnTitleUpdated = jest.fn().mockReturnValue(() => {});
const mockOnExternalUpdate = jest.fn().mockReturnValue(() => {});

const mockElectronAPI = {
  tag: {
    getForNotes: mockGetForNotes,
  },
  note: {
    onUpdated: mockOnUpdated,
    onTitleUpdated: mockOnTitleUpdated,
    onExternalUpdate: mockOnExternalUpdate,
  },
};

Object.defineProperty(window, 'electronAPI', {
  value: mockElectronAPI,
  writable: true,
});

describe('useNoteTags', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetForNotes.mockResolvedValue({});
    mockOnUpdated.mockReturnValue(() => {});
    mockOnTitleUpdated.mockReturnValue(() => {});
    mockOnExternalUpdate.mockReturnValue(() => {});
  });

  it('returns empty object for empty noteIds', async () => {
    const { result } = renderHook(() => useNoteTags([]));

    await act(async () => {
      await Promise.resolve();
    });

    expect(result.current).toEqual({});
    expect(mockGetForNotes).not.toHaveBeenCalled();
  });

  it('fetches tags for provided noteIds', async () => {
    const tagsMap = {
      'note-1': [{ id: 'tag-1', name: 'work' }],
      'note-2': [],
    };
    mockGetForNotes.mockResolvedValue(tagsMap);

    const { result } = renderHook(() => useNoteTags(['note-1', 'note-2']));

    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetForNotes).toHaveBeenCalledWith(['note-1', 'note-2']);
    expect(result.current).toEqual(tagsMap);
  });

  it('re-fetches when noteIds change', async () => {
    const tagsMap1 = { 'note-1': [{ id: 'tag-1', name: 'work' }] };
    const tagsMap2 = { 'note-2': [{ id: 'tag-2', name: 'personal' }] };
    mockGetForNotes.mockResolvedValueOnce(tagsMap1).mockResolvedValueOnce(tagsMap2);

    const { result, rerender } = renderHook(({ ids }) => useNoteTags(ids), {
      initialProps: { ids: ['note-1'] },
    });

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toEqual(tagsMap1);

    rerender({ ids: ['note-2'] });

    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toEqual(tagsMap2);
    expect(mockGetForNotes).toHaveBeenCalledTimes(2);
  });

  it('subscribes to note update events', () => {
    renderHook(() => useNoteTags(['note-1']));

    expect(mockOnUpdated).toHaveBeenCalled();
    expect(mockOnTitleUpdated).toHaveBeenCalled();
    expect(mockOnExternalUpdate).toHaveBeenCalled();
  });

  it('unsubscribes on unmount', () => {
    const unsubUpdated = jest.fn();
    const unsubTitle = jest.fn();
    const unsubExternal = jest.fn();
    mockOnUpdated.mockReturnValue(unsubUpdated);
    mockOnTitleUpdated.mockReturnValue(unsubTitle);
    mockOnExternalUpdate.mockReturnValue(unsubExternal);

    const { unmount } = renderHook(() => useNoteTags(['note-1']));
    unmount();

    expect(unsubUpdated).toHaveBeenCalled();
    expect(unsubTitle).toHaveBeenCalled();
    expect(unsubExternal).toHaveBeenCalled();
  });
});
