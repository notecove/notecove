/**
 * useWindowMode — window:configure must clear the opposite initial*Id.
 *
 * Regression (gh#104): a pool window reconfigured from a task to a note (or vice
 * versa) kept the previous initial*Id around, because the window:configure handler
 * only ever set the new id and never cleared the other one. That stale id then flows
 * into useSelectionState's derivation, which (before this fix) also didn't clear it —
 * together they could leave a window with both a note and a task "selected", and
 * anything that reads the wrong one (e.g. Print) shows stale content.
 */

import { renderHook, act } from '@testing-library/react';
import { useWindowMode } from '../useWindowMode';

let windowConfigureListener: ((config: Record<string, unknown>, ack: () => void) => void) | null =
  null;

const mockOnWindowConfigure = jest.fn().mockImplementation((cb) => {
  windowConfigureListener = cb;
  return () => {
    windowConfigureListener = null;
  };
});

Object.defineProperty(window, 'electronAPI', {
  writable: true,
  value: {
    window: {
      onWindowConfigure: mockOnWindowConfigure,
    },
  },
});

function clearUrlParams(): void {
  window.history.pushState(null, '', '/');
}

describe('useWindowMode — window:configure mutual exclusion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUrlParams();
    windowConfigureListener = null;
    mockOnWindowConfigure.mockImplementation((cb) => {
      windowConfigureListener = cb;
      return () => {
        windowConfigureListener = null;
      };
    });
  });

  it('clears initialTaskId when window:configure delivers a noteId', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ taskId: 'task-1' }, jest.fn());
    });
    expect(result.current.initialTaskId).toBe('task-1');

    act(() => {
      windowConfigureListener?.({ noteId: 'note-A' }, jest.fn());
    });

    expect(result.current.initialNoteId).toBe('note-A');
    expect(result.current.initialTaskId).toBeNull();
  });

  it('clears initialNoteId when window:configure delivers a taskId', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ noteId: 'note-A' }, jest.fn());
    });
    expect(result.current.initialNoteId).toBe('note-A');

    act(() => {
      windowConfigureListener?.({ taskId: 'task-1' }, jest.fn());
    });

    expect(result.current.initialTaskId).toBe('task-1');
    expect(result.current.initialNoteId).toBeNull();
  });
});
