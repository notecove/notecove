/**
 * Tests for useWindowMode — print preview window mode for tasks (gh#104, Phase 3).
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

function setUrlParams(params: Record<string, string>): void {
  const url = new URL('http://localhost/');
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  window.history.pushState(null, '', url.search || '/');
}

function clearUrlParams(): void {
  window.history.pushState(null, '', '/');
}

describe('useWindowMode — print preview URL param for tasks', () => {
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

  it('enables printPreviewMode with printPreviewTaskId when printPreview=true and taskId are set', () => {
    setUrlParams({ printPreview: 'true', taskId: 'task-abc' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.printPreviewMode).toBe(true);
    expect(result.current.printPreviewTaskId).toBe('task-abc');
    expect(result.current.printPreviewNoteId).toBeNull();
  });

  it('does not enable printPreviewMode without noteId or taskId', () => {
    setUrlParams({ printPreview: 'true' });

    const { result } = renderHook(() => useWindowMode());

    expect(result.current.printPreviewMode).toBe(false);
    expect(result.current.printPreviewTaskId).toBeNull();
  });

  it('returns null printPreviewTaskId by default', () => {
    const { result } = renderHook(() => useWindowMode());

    expect(result.current.printPreviewTaskId).toBeNull();
  });

  it('sets printPreviewTaskId from window:configure IPC event', () => {
    const { result } = renderHook(() => useWindowMode());

    act(() => {
      windowConfigureListener?.({ printPreview: true, taskId: 'task-ipc' }, jest.fn());
    });

    expect(result.current.printPreviewMode).toBe(true);
    expect(result.current.printPreviewTaskId).toBe('task-ipc');
    expect(result.current.printPreviewNoteId).toBeNull();
  });

  // Regression test for gh#104: the URL-param-driven branches must clear the
  // opposite id the same way the window:configure branches do, otherwise a
  // pooled window reused across note/task selections can end up with both
  // printPreviewNoteId and printPreviewTaskId set, and Print shows stale content.
  it('clears printPreviewNoteId when both noteId and taskId URL params are present', () => {
    setUrlParams({ printPreview: 'true', noteId: 'note-abc', taskId: 'task-abc' });

    const { result } = renderHook(() => useWindowMode());

    // Mirrors window:configure semantics: the taskId branch runs after the
    // noteId branch and clears the opposite id, so task wins when both are set.
    expect(result.current.printPreviewTaskId).toBe('task-abc');
    expect(result.current.printPreviewNoteId).toBeNull();
  });
});
