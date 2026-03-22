/**
 * Tests for useWindowMode — taskId URL param and window:configure IPC support.
 *
 * Verifies that when a window is opened with a taskId, the hook exposes
 * initialTaskId so App.tsx can pass it to useSelectionState.
 */

import { renderHook, act } from '@testing-library/react';
import { useWindowMode } from '../useWindowMode';

// Capture the window:configure listener so we can fire it in tests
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

function setUrlParam(name: string, value: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set(name, value);
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL(url.toString()),
  });
}

function clearUrlParams(): void {
  Object.defineProperty(window, 'location', {
    writable: true,
    value: new URL('http://localhost/'),
  });
}

describe('useWindowMode — taskId URL param', () => {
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

  it('exposes initialTaskId when taskId URL param is present', () => {
    setUrlParam('taskId', 'task-abc123');

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.initialTaskId).toBe('task-abc123');
  });

  it('returns null initialTaskId when no taskId URL param', () => {
    clearUrlParams();

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.initialTaskId).toBeNull();
  });

  it('sets initialTaskId from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ taskId: 'task-from-ipc' }, jest.fn());
    });

    expect(result.current.initialTaskId).toBe('task-from-ipc');
  });
});
